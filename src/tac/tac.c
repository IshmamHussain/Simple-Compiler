#include "tac.h"

static char *new_temp(TACList *list) {
    char buf[32];
    snprintf(buf, sizeof(buf), "t%d", ++list->temp_counter);
    return mc_strdup(buf);
}

static char *new_label(TACList *list) {
    char buf[32];
    snprintf(buf, sizeof(buf), "L%d", ++list->label_counter);
    return mc_strdup(buf);
}

static void emit(TACList *list, TACKind kind, const char *res,
                 const char *arg1, const char *op, const char *arg2) {
    TACInstr *ins = (TACInstr *)calloc(1, sizeof(TACInstr));
    if (!ins) exit(EXIT_FAILURE);
    ins->kind = kind;
    ins->res  = res  ? mc_strdup(res)  : NULL;
    ins->arg1 = arg1 ? mc_strdup(arg1) : NULL;
    ins->op   = op   ? mc_strdup(op)   : NULL;
    ins->arg2 = arg2 ? mc_strdup(arg2) : NULL;
    if (!list->head) list->head = list->tail = ins;
    else { list->tail->next = ins; list->tail = ins; }
}

static const char *tac_var_name(const ASTNode *n) {
    if (!n) return "";
    return n->tac_name ? n->tac_name : (n->name ? n->name : "");
}

static char *gen_expr(TACList *list, const ASTNode *n);

static char *emit_call(TACList *list, const char *fn_name, const ASTNode *args, int keep_result) {
    char *arg_ops[32];
    int argc = 0;
    for (const ASTNode *a = args; a && argc < 32; a = a->next) {
        arg_ops[argc++] = gen_expr(list, a);
    }
    for (int i = 0; i < argc; i++) {
        emit(list, TAC_PARAM, NULL, arg_ops[i], NULL, NULL);
        free(arg_ops[i]);
    }
    char cnt[16];
    snprintf(cnt, sizeof(cnt), "%d", argc);
    char *t = keep_result ? new_temp(list) : NULL;
    emit(list, TAC_CALL, t, fn_name, NULL, cnt);
    return t;
}

static char *gen_expr(TACList *list, const ASTNode *n) {
    if (!n) return mc_strdup("0");
    char buf[128];

    switch (n->kind) {
        case AST_INT:   snprintf(buf, sizeof(buf), "%d", n->int_val); return mc_strdup(buf);
        case AST_FLOAT: snprintf(buf, sizeof(buf), "%.15g", n->float_val); return mc_strdup(buf);
        case AST_BOOL:  return mc_strdup(n->int_val ? "true" : "false");
        case AST_CHAR:
            if (n->int_val >= 32 && n->int_val <= 126 && n->int_val != '\'' && n->int_val != '\\') {
                snprintf(buf, sizeof(buf), "'%c'", n->int_val);
            } else {
                snprintf(buf, sizeof(buf), "%d", n->int_val);
            }
            return mc_strdup(buf);
        case AST_VAR:   return mc_strdup(tac_var_name(n));

        case AST_ARRAY_ACCESS: {
            char *idx = gen_expr(list, n->c[0]);
            snprintf(buf, sizeof(buf), "%s[%s]", tac_var_name(n), idx);
            char *t = new_temp(list);
            emit(list, TAC_ASSIGN, t, buf, NULL, NULL);
            free(idx);
            return t;
        }

        case AST_STRING: {
            size_t len = strlen(n->name ? n->name : "") + 3;
            char *s = (char *)malloc(len);
            if (!s) exit(EXIT_FAILURE);
            snprintf(s, len, "\"%s\"", n->name ? n->name : "");
            return s;
        }

        case AST_CALL:
        case AST_METHOD_CALL:
            return emit_call(list, n->name, n->c[0], 1);

        case AST_NEW_OBJ: {
            char *t = new_temp(list);
            emit(list, TAC_ASSIGN, t, n->name, NULL, NULL);
            return t;
        }

        case AST_UNOP: {
            char *opnd = gen_expr(list, n->c[0]);
            char *t = new_temp(list);
            emit(list, TAC_UNARY, t, opnd, n->name, NULL);
            list->tail->type = n->type;
            free(opnd);
            return t;
        }

        case AST_BINOP: {
            if (strcmp(n->name, "&&") == 0) {
                char *t = new_temp(list);
                char *l_false = new_label(list);
                char *l_end   = new_label(list);
                char *l = gen_expr(list, n->c[0]);
                emit(list, TAC_IF_FALSE, l_false, l, NULL, NULL);
                char *r = gen_expr(list, n->c[1]);
                emit(list, TAC_ASSIGN, t, r, NULL, NULL);
                emit(list, TAC_GOTO, l_end, NULL, NULL, NULL);
                emit(list, TAC_LABEL, l_false, NULL, NULL, NULL);
                emit(list, TAC_ASSIGN, t, "false", NULL, NULL);
                emit(list, TAC_LABEL, l_end, NULL, NULL, NULL);
                free(l); free(r); free(l_false); free(l_end);
                return t;
            }
            if (strcmp(n->name, "||") == 0) {
                char *t = new_temp(list);
                char *l_rhs = new_label(list);
                char *l_end = new_label(list);
                char *l = gen_expr(list, n->c[0]);
                emit(list, TAC_IF_FALSE, l_rhs, l, NULL, NULL);
                emit(list, TAC_ASSIGN, t, "true", NULL, NULL);
                emit(list, TAC_GOTO, l_end, NULL, NULL, NULL);
                emit(list, TAC_LABEL, l_rhs, NULL, NULL, NULL);
                char *r = gen_expr(list, n->c[1]);
                emit(list, TAC_ASSIGN, t, r, NULL, NULL);
                emit(list, TAC_LABEL, l_end, NULL, NULL, NULL);
                free(l); free(r); free(l_rhs); free(l_end);
                return t;
            }
            char *l = gen_expr(list, n->c[0]);
            char *r = gen_expr(list, n->c[1]);
            char *t = new_temp(list);
            emit(list, TAC_BINARY, t, l, n->name, r);
            list->tail->type = n->type;
            free(l);
            free(r);
            return t;
        }

        default:
            return mc_strdup("0");
    }
}

static void gen_list(TACList *list, const ASTNode *stmts);

static void gen_stmt(TACList *list, const ASTNode *n) {
    if (!n) return;

    switch (n->kind) {
        case AST_PROGRAM:
        case AST_BLOCK:
        case AST_CLASS:
            gen_list(list, n->c[0]);
            break;

        case AST_FUNC:
            emit(list, TAC_FUNC_BEGIN, n->name, NULL, NULL, NULL);
            gen_stmt(list, n->c[1]);
            emit(list, TAC_FUNC_END, n->name, NULL, NULL, NULL);
            break;

        case AST_DECL:
            if (n->c[0]) {
                char *v = gen_expr(list, n->c[0]);
                emit(list, TAC_ASSIGN, tac_var_name(n), v, NULL, NULL);
                free(v);
            }
            break;

        case AST_ARRAY_DECL: {
            const char *aname = tac_var_name(n);
            int idx = 0;
            for (const ASTNode *el = n->c[0]; el; el = el->next, idx++) {
                char *v = gen_expr(list, el);
                char lhs[128];
                snprintf(lhs, sizeof(lhs), "%s[%d]", aname, idx);
                emit(list, TAC_ASSIGN, lhs, v, NULL, NULL);
                free(v);
            }
            break;
        }

        case AST_ASSIGN: {
            char *v = gen_expr(list, n->c[0]);
            emit(list, TAC_ASSIGN, tac_var_name(n), v, NULL, NULL);
            free(v);
            break;
        }

        case AST_ARRAY_ASSIGN: {
            char *idx = gen_expr(list, n->c[0]);
            char *v = gen_expr(list, n->c[1]);
            char lhs[128];
            snprintf(lhs, sizeof(lhs), "%s[%s]", tac_var_name(n), idx);
            emit(list, TAC_ASSIGN, lhs, v, NULL, NULL);
            free(idx);
            free(v);
            break;
        }

        case AST_INC_DEC: {
            const char *vn = tac_var_name(n);
            char *t = new_temp(list);
            emit(list, TAC_BINARY, t, vn, n->int_val ? "+" : "-", "1");
            emit(list, TAC_ASSIGN, vn, t, NULL, NULL);
            free(t);
            break;
        }

        case AST_PRINT:
            if (n->int_val == 1) {
                emit_call(list, "printf", n->c[0], 0);
            } else {
                for (const ASTNode *e = n->c[0]; e; e = e->next) {
                    char *v = gen_expr(list, e);
                    emit(list, TAC_PRINT, NULL, v, NULL, NULL);
                    list->tail->type = e->type;
                    free(v);
                }
            }
            break;

        case AST_INPUT:
            for (const ASTNode *t = n->c[0]; t; t = t->next) {
                if (t->kind == AST_UNOP && t->c[0] && t->c[0]->kind == AST_VAR) {
                    emit(list, TAC_READ, NULL, tac_var_name(t->c[0]), NULL, NULL);
                } else if (t->kind == AST_VAR) {
                    emit(list, TAC_READ, NULL, tac_var_name(t), NULL, NULL);
                }
            }
            break;

        case AST_RETURN:
            if (n->c[0]) {
                char *v = gen_expr(list, n->c[0]);
                emit(list, TAC_RETURN, NULL, v, NULL, NULL);
                free(v);
            } else {
                emit(list, TAC_RETURN, NULL, NULL, NULL, NULL);
            }
            break;

        case AST_EXPR_STMT:
            if (n->c[0] && (n->c[0]->kind == AST_CALL || n->c[0]->kind == AST_METHOD_CALL)) {
                emit_call(list, n->c[0]->name, n->c[0]->c[0], 0);
            } else {
                free(gen_expr(list, n->c[0]));
            }
            break;

        case AST_IF: {
            char *cond = gen_expr(list, n->c[0]);
            char *lbl_else = new_label(list);
            emit(list, TAC_IF_FALSE, lbl_else, cond, NULL, NULL);
            gen_stmt(list, n->c[1]);
            if (n->c[2]) {
                char *lbl_end = new_label(list);
                emit(list, TAC_GOTO, lbl_end, NULL, NULL, NULL);
                emit(list, TAC_LABEL, lbl_else, NULL, NULL, NULL);
                gen_stmt(list, n->c[2]);
                emit(list, TAC_LABEL, lbl_end, NULL, NULL, NULL);
                free(lbl_end);
            } else {
                emit(list, TAC_LABEL, lbl_else, NULL, NULL, NULL);
            }
            free(cond);
            free(lbl_else);
            break;
        }

        case AST_WHILE: {
            char *l_start = new_label(list);
            char *l_end   = new_label(list);
            emit(list, TAC_LABEL, l_start, NULL, NULL, NULL);
            char *cond = gen_expr(list, n->c[0]);
            emit(list, TAC_IF_FALSE, l_end, cond, NULL, NULL);
            gen_stmt(list, n->c[1]);
            emit(list, TAC_GOTO, l_start, NULL, NULL, NULL);
            emit(list, TAC_LABEL, l_end, NULL, NULL, NULL);
            free(cond);
            free(l_start);
            free(l_end);
            break;
        }

        case AST_FOR: {
            gen_stmt(list, n->c[0]);
            char *l_start = new_label(list);
            char *l_end   = new_label(list);
            emit(list, TAC_LABEL, l_start, NULL, NULL, NULL);
            if (n->c[1]) {
                char *cond = gen_expr(list, n->c[1]);
                emit(list, TAC_IF_FALSE, l_end, cond, NULL, NULL);
                free(cond);
            }
            gen_stmt(list, n->c[3]);
            gen_stmt(list, n->c[2]);
            emit(list, TAC_GOTO, l_start, NULL, NULL, NULL);
            emit(list, TAC_LABEL, l_end, NULL, NULL, NULL);
            free(l_start);
            free(l_end);
            break;
        }

        default:
            break;
    }
}

static void gen_list(TACList *list, const ASTNode *stmts) {
    for (const ASTNode *s = stmts; s; s = s->next) gen_stmt(list, s);
}

TACList *tac_generate(const ASTNode *root) {
    TACList *list = (TACList *)calloc(1, sizeof(TACList));
    if (!list) exit(EXIT_FAILURE);
    gen_stmt(list, root);
    return list;
}

TACList *tac_clone(const TACList *src) {
    TACList *copy = (TACList *)calloc(1, sizeof(TACList));
    if (!copy) exit(EXIT_FAILURE);
    if (!src) return copy;
    copy->temp_counter = src->temp_counter;
    copy->label_counter = src->label_counter;
    for (const TACInstr *ins = src->head; ins; ins = ins->next) {
        emit(copy, ins->kind, ins->res, ins->arg1, ins->op, ins->arg2);
        copy->tail->type = ins->type;
    }
    return copy;
}

void tac_format_instr(const TACInstr *ins, char *buf, size_t size) {
    switch (ins->kind) {
        case TAC_ASSIGN:     snprintf(buf, size, "  %s = %s", ins->res, ins->arg1); break;
        case TAC_BINARY:     snprintf(buf, size, "  %s = %s %s %s", ins->res, ins->arg1, ins->op, ins->arg2); break;
        case TAC_UNARY:      snprintf(buf, size, "  %s = %s%s", ins->res, ins->op, ins->arg1); break;
        case TAC_LABEL:      snprintf(buf, size, "%s:", ins->res); break;
        case TAC_GOTO:       snprintf(buf, size, "  goto %s", ins->res); break;
        case TAC_IF_FALSE:   snprintf(buf, size, "  ifFalse %s goto %s", ins->arg1, ins->res); break;
        case TAC_PRINT:      snprintf(buf, size, "  print %s", ins->arg1); break;
        case TAC_READ:       snprintf(buf, size, "  read %s", ins->arg1); break;
        case TAC_PARAM:      snprintf(buf, size, "  param %s", ins->arg1); break;
        case TAC_CALL:
            if (ins->res) snprintf(buf, size, "  %s = call %s, %s", ins->res, ins->arg1, ins->arg2);
            else          snprintf(buf, size, "  call %s, %s", ins->arg1, ins->arg2);
            break;
        case TAC_RETURN:
            if (ins->arg1) snprintf(buf, size, "  return %s", ins->arg1);
            else           snprintf(buf, size, "  return");
            break;
        case TAC_FUNC_BEGIN: snprintf(buf, size, "func begin %s:", ins->res); break;
        case TAC_FUNC_END:   snprintf(buf, size, "func end %s", ins->res); break;
    }
}

void tac_print(const TACList *list, FILE *out) {
    if (!list || !list->head) { fprintf(out, "(no TAC instructions)\n"); return; }
    char line[512];
    for (const TACInstr *ins = list->head; ins; ins = ins->next) {
        tac_format_instr(ins, line, sizeof(line));
        fprintf(out, "%s\n", line);
    }
}

void tac_print_json(const TACList *list, FILE *out) {
    fputc('[', out);
    char line[512];
    int first = 1;
    for (const TACInstr *ins = list ? list->head : NULL; ins; ins = ins->next) {
        tac_format_instr(ins, line, sizeof(line));
        if (!first) fputc(',', out);
        json_print_str(out, line);
        first = 0;
    }
    fputc(']', out);
}

void tac_free(TACList *list) {
    if (!list) return;
    TACInstr *cur = list->head;
    while (cur) {
        TACInstr *nxt = cur->next;
        free(cur->res); free(cur->arg1); free(cur->op); free(cur->arg2);
        free(cur);
        cur = nxt;
    }
    free(list);
}
