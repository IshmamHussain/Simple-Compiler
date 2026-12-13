#include "optimizer.h"
#include <ctype.h>
#include <stdarg.h>

static void add_note(OptimizationResult *res, const char *fmt, ...) {
    char buf[256];
    va_list args;
    va_start(args, fmt);
    vsnprintf(buf, sizeof(buf), fmt, args);
    va_end(args);

    OptPassNote *n = (OptPassNote *)calloc(1, sizeof(OptPassNote));
    if (!n) return;
    n->description = mc_strdup(buf);
    if (!res->notes_head) res->notes_head = res->notes_tail = n;
    else { res->notes_tail->next = n; res->notes_tail = n; }
}

static int count_instrs(const TACList *list) {
    int c = 0;
    for (const TACInstr *ins = list ? list->head : NULL; ins; ins = ins->next) c++;
    return c;
}

static int is_int(const char *s, long *v) {
    if (!s || !*s || strchr(s, '.')) return 0;
    if (!isdigit((unsigned char)s[0]) && !(s[0] == '-' && isdigit((unsigned char)s[1]))) return 0;
    char *end = NULL;
    long n = strtol(s, &end, 10);
    if (end && *end == '\0') { if (v) *v = n; return 1; }
    return 0;
}

static int is_num_lit(const char *s, double *v) {
    if (!s || !*s) return 0;
    if (!isdigit((unsigned char)s[0]) && !(s[0] == '-' && (isdigit((unsigned char)s[1]) || s[1] == '.')) && s[0] != '.') {
        return 0;
    }
    char *end = NULL;
    double n = strtod(s, &end);
    if (end && *end == '\0') { if (v) *v = n; return 1; }
    return 0;
}

static int operand_uses_name(const char *op, const char *name) {
    if (!op || !name) return 0;
    if (strcmp(op, name) == 0) return 1;
    const char *lb = strchr(op, '[');
    const char *rb = lb ? strrchr(op, ']') : NULL;
    if (lb && rb && rb > lb + 1) {
        size_t len = (size_t)(rb - lb - 1);
        if (strlen(name) == len && strncmp(lb + 1, name, len) == 0) return 1;
    }
    return 0;
}
static int is_temp(const char *s) {
    if (!s || s[0] != 't' || !isdigit((unsigned char)s[1])) return 0;
    for (int i = 1; s[i]; i++) if (!isdigit((unsigned char)s[i])) return 0;
    return 1;
}

static void set_assign(TACInstr *ins, const char *val) {
    ins->kind = TAC_ASSIGN;
    free(ins->arg1); ins->arg1 = mc_strdup(val);
    free(ins->op);   ins->op = NULL;
    free(ins->arg2); ins->arg2 = NULL;
}

/* Pass 1: Constant Folding & Algebraic Identities (e.g. 2 + 3 -> 5, x * 1 -> x) */
static int fold_constants(TACList *tac, OptimizationResult *res) {
    int changes = 0;
    for (TACInstr *ins = tac->head; ins; ins = ins->next) {
        if (ins->kind == TAC_UNARY) {
            long v;
            if (strcmp(ins->op, "-") == 0 && is_int(ins->arg1, &v)) {
                char buf[32];
                snprintf(buf, sizeof(buf), "%ld", -v);
                add_note(res, "Constant folding: %s = -%s -> %s", ins->res, ins->arg1, buf);
                set_assign(ins, buf);
                changes++;
            }
            continue;
        }
        if (ins->kind != TAC_BINARY) continue;

        double fa, fb;
        if ((ins->type == TYPE_FLOAT || (ins->arg1 && strchr(ins->arg1, '.')) || (ins->arg2 && strchr(ins->arg2, '.'))) &&
            is_num_lit(ins->arg1, &fa) && is_num_lit(ins->arg2, &fb)) {
            char buf[64];
            int ok = 1;
            if (strcmp(ins->op, "+") == 0)       snprintf(buf, sizeof(buf), "%.15g", fa + fb);
            else if (strcmp(ins->op, "-") == 0)  snprintf(buf, sizeof(buf), "%.15g", fa - fb);
            else if (strcmp(ins->op, "*") == 0)  snprintf(buf, sizeof(buf), "%.15g", fa * fb);
            else if (strcmp(ins->op, "/") == 0 && fb != 0.0) snprintf(buf, sizeof(buf), "%.15g", fa / fb);
            else if (strcmp(ins->op, "<") == 0)  snprintf(buf, sizeof(buf), "%s", fa < fb ? "true" : "false");
            else if (strcmp(ins->op, ">") == 0)  snprintf(buf, sizeof(buf), "%s", fa > fb ? "true" : "false");
            else if (strcmp(ins->op, "<=") == 0) snprintf(buf, sizeof(buf), "%s", fa <= fb ? "true" : "false");
            else if (strcmp(ins->op, ">=") == 0) snprintf(buf, sizeof(buf), "%s", fa >= fb ? "true" : "false");
            else if (strcmp(ins->op, "==") == 0) snprintf(buf, sizeof(buf), "%s", fa == fb ? "true" : "false");
            else if (strcmp(ins->op, "!=") == 0) snprintf(buf, sizeof(buf), "%s", fa != fb ? "true" : "false");
            else ok = 0;

            if (ok) {
                add_note(res, "Constant folding: %s = %s %s %s -> %s", ins->res, ins->arg1, ins->op, ins->arg2, buf);
                set_assign(ins, buf);
                changes++;
                continue;
            }
        }

        long a, b;
        if (ins->type != TYPE_FLOAT && is_int(ins->arg1, &a) && is_int(ins->arg2, &b)) {
            char buf[32];
            int ok = 1;
            if (strcmp(ins->op, "+") == 0)       snprintf(buf, sizeof(buf), "%ld", a + b);
            else if (strcmp(ins->op, "-") == 0)  snprintf(buf, sizeof(buf), "%ld", a - b);
            else if (strcmp(ins->op, "*") == 0)  snprintf(buf, sizeof(buf), "%ld", a * b);
            else if (strcmp(ins->op, "/") == 0 && b) snprintf(buf, sizeof(buf), "%ld", a / b);
            else if (strcmp(ins->op, "%") == 0 && b) snprintf(buf, sizeof(buf), "%ld", a % b);
            else if (strcmp(ins->op, "<") == 0)  snprintf(buf, sizeof(buf), "%s", a < b ? "true" : "false");
            else if (strcmp(ins->op, ">") == 0)  snprintf(buf, sizeof(buf), "%s", a > b ? "true" : "false");
            else if (strcmp(ins->op, "<=") == 0) snprintf(buf, sizeof(buf), "%s", a <= b ? "true" : "false");
            else if (strcmp(ins->op, ">=") == 0) snprintf(buf, sizeof(buf), "%s", a >= b ? "true" : "false");
            else if (strcmp(ins->op, "==") == 0) snprintf(buf, sizeof(buf), "%s", a == b ? "true" : "false");
            else if (strcmp(ins->op, "!=") == 0) snprintf(buf, sizeof(buf), "%s", a != b ? "true" : "false");
            else ok = 0;

            if (ok) {
                add_note(res, "Constant folding: %s = %s %s %s -> %s", ins->res, ins->arg1, ins->op, ins->arg2, buf);
                set_assign(ins, buf);
                changes++;
                continue;
            }
        }

        /* Algebraic identities */
        if ((strcmp(ins->op, "+") == 0 && strcmp(ins->arg2, "0") == 0) ||
            (strcmp(ins->op, "-") == 0 && strcmp(ins->arg2, "0") == 0) ||
            (strcmp(ins->op, "*") == 0 && strcmp(ins->arg2, "1") == 0) ||
            (strcmp(ins->op, "/") == 0 && strcmp(ins->arg2, "1") == 0)) {
            add_note(res, "Algebraic simplification: %s = %s %s %s -> %s",
                     ins->res, ins->arg1, ins->op, ins->arg2, ins->arg1);
            set_assign(ins, ins->arg1);
            changes++;
        } else if ((strcmp(ins->op, "+") == 0 && strcmp(ins->arg1, "0") == 0) ||
                   (strcmp(ins->op, "*") == 0 && strcmp(ins->arg1, "1") == 0)) {
            add_note(res, "Algebraic simplification: %s = %s %s %s -> %s",
                     ins->res, ins->arg1, ins->op, ins->arg2, ins->arg2);
            set_assign(ins, ins->arg2);
            changes++;
        } else if (strcmp(ins->op, "*") == 0 &&
                   (strcmp(ins->arg1, "0") == 0 || strcmp(ins->arg2, "0") == 0)) {
            add_note(res, "Algebraic simplification: %s = %s * %s -> 0", ins->res, ins->arg1, ins->arg2);
            set_assign(ins, "0");
            changes++;
        }
    }
    return changes;
}

static int count_uses(const TACList *tac, const char *name) {
    int uses = 0;
    for (const TACInstr *ins = tac->head; ins; ins = ins->next) {
        if (ins->kind == TAC_CALL) continue;
        if (operand_uses_name(ins->arg1, name)) uses++;
        if (operand_uses_name(ins->arg2, name)) uses++;
        if (ins->res && strchr(ins->res, '[') && operand_uses_name(ins->res, name)) uses++;
    }
    return uses;
}

/* Pass 2: Copy Propagation for single-use temporaries (t1 = 5; x = t1 -> x = 5) */
static int propagate_copies(TACList *tac, OptimizationResult *res) {
    int changes = 0;
    for (TACInstr *ins = tac->head; ins && ins->next; ins = ins->next) {
        if (ins->kind == TAC_ASSIGN && is_temp(ins->res) && count_uses(tac, ins->res) == 1) {
            TACInstr *nxt = ins->next;
            if (nxt->kind == TAC_CALL) continue;
            if (nxt->arg1 && strcmp(nxt->arg1, ins->res) == 0) {
                free(nxt->arg1); nxt->arg1 = mc_strdup(ins->arg1);
                add_note(res, "Copy propagation: replaced '%s' with %s", ins->res, ins->arg1);
                changes++;
            } else if (nxt->arg2 && strcmp(nxt->arg2, ins->res) == 0) {
                free(nxt->arg2); nxt->arg2 = mc_strdup(ins->arg1);
                add_note(res, "Copy propagation: replaced '%s' with %s", ins->res, ins->arg1);
                changes++;
            }
        }
    }
    return changes;
}

/* Pass 3: Dead Code Elimination (unused temporaries & unreachable code after goto/return) */
static int eliminate_dead_code(TACList *tac, OptimizationResult *res) {
    int removed = 0;
    TACInstr *prev = NULL, *cur = tac->head;
    int unreachable = 0;

    while (cur) {
        if (cur->kind == TAC_LABEL || cur->kind == TAC_FUNC_BEGIN || cur->kind == TAC_FUNC_END) {
            unreachable = 0;
            prev = cur; cur = cur->next;
            continue;
        }
        int dead = unreachable;
        if (!dead && (cur->kind == TAC_ASSIGN || cur->kind == TAC_BINARY || cur->kind == TAC_UNARY)) {
            if (is_temp(cur->res) && count_uses(tac, cur->res) == 0) dead = 1;
        }
        if (dead) {
            add_note(res, "Dead code elimination: removed '%s'", cur->res ? cur->res : "unreachable");
            TACInstr *victim = cur;
            if (prev) prev->next = cur->next; else tac->head = cur->next;
            if (cur == tac->tail) tac->tail = prev;
            cur = cur->next;
            free(victim->res); free(victim->arg1); free(victim->op); free(victim->arg2);
            free(victim);
            removed++;
            continue;
        }
        if (cur->kind == TAC_GOTO || cur->kind == TAC_RETURN) unreachable = 1;
        prev = cur; cur = cur->next;
    }
    return removed;
}

OptimizationResult *optimize_tac(const TACList *raw_tac) {
    OptimizationResult *res = (OptimizationResult *)calloc(1, sizeof(OptimizationResult));
    if (!res) exit(EXIT_FAILURE);
    res->before_count = count_instrs(raw_tac);
    res->optimized_tac = tac_clone(raw_tac);

    for (int i = 0; i < 6; i++) {
        int changed = fold_constants(res->optimized_tac, res)
                    + propagate_copies(res->optimized_tac, res)
                    + eliminate_dead_code(res->optimized_tac, res);
        if (!changed) break;
    }
    res->after_count = count_instrs(res->optimized_tac);
    return res;
}

void optimization_result_free(OptimizationResult *res) {
    if (!res) return;
    tac_free(res->optimized_tac);
    OptPassNote *n = res->notes_head;
    while (n) {
        OptPassNote *nxt = n->next;
        free(n->description);
        free(n);
        n = nxt;
    }
    free(res);
}
