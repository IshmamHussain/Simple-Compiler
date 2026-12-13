#include "semantic.h"
#include <stdarg.h>

static void sem_error(SemanticAnalyzer *sa, int line, const char *fmt, ...) {
    char msg[512];
    va_list args;
    va_start(args, fmt);
    vsnprintf(msg, sizeof(msg), fmt, args);
    va_end(args);

    sa->error_count++;
    if (sa->diags) diag_add(sa->diags, line, msg);
    if (sa->err_out) fprintf(sa->err_out, "Semantic Error (line %d): %s\n", line, msg);
}

static int is_num(DataType t) { return t == TYPE_INT || t == TYPE_FLOAT; }

static int can_assign(DataType dst, DataType src) {
    if (dst == TYPE_ERROR || src == TYPE_ERROR) return 1;
    if (dst == src) return 1;
    return (dst == TYPE_FLOAT && src == TYPE_INT);
}

static void report_missing_var(SemanticAnalyzer *sa, const char *name, int line, const char *ctx) {
    SymbolEntry *closed = symtab_lookup_any_scope(sa->symtab, name);
    if (closed) {
        sem_error(sa, line, "Scope violation: '%s' used outside scope '%s' (declared line %d)",
                  name, closed->scope_label, closed->line_declared);
    } else {
        sem_error(sa, line, "Undeclared variable '%s' %s", name, ctx);
    }
}

static void set_tac_name(ASTNode *n, const SymbolEntry *e) {
    if (!n || !e || !e->tac_name) return;
    free(n->tac_name);
    n->tac_name = mc_strdup(e->tac_name);
}

static DataType check_expr(SemanticAnalyzer *sa, ASTNode *n);
static void check_stmt(SemanticAnalyzer *sa, ASTNode *n);

static DataType check_expr(SemanticAnalyzer *sa, ASTNode *n) {
    if (!n) return TYPE_ERROR;

    switch (n->kind) {
        case AST_INT:    return n->type = TYPE_INT;
        case AST_FLOAT:  return n->type = TYPE_FLOAT;
        case AST_BOOL:   return n->type = TYPE_BOOL;
        case AST_CHAR:   return n->type = TYPE_CHAR;
        case AST_STRING: return n->type = TYPE_STRING;

        case AST_VAR: {
            if (strcmp(n->name, "System.in") == 0) return n->type = TYPE_OBJECT;
            SymbolEntry *e = symtab_lookup(sa->symtab, n->name);
            if (!e) {
                report_missing_var(sa, n->name, n->line, "used before declaration");
                return n->type = TYPE_ERROR;
            }
            set_tac_name(n, e);
            return n->type = e->type;
        }

        case AST_ARRAY_ACCESS: {
            SymbolEntry *e = symtab_lookup(sa->symtab, n->name);
            DataType idx_t = check_expr(sa, n->c[0]);
            if (idx_t != TYPE_ERROR && idx_t != TYPE_INT) {
                sem_error(sa, n->line, "Array index for '%s' must be 'int', got '%s'", n->name, type_name(idx_t));
            }
            if (!e) {
                report_missing_var(sa, n->name, n->line, "in array access");
                return n->type = TYPE_ERROR;
            }
            set_tac_name(n, e);
            return n->type = e->type;
        }

        case AST_CALL: {
            SymbolEntry *fn = symtab_lookup(sa->symtab, n->name);
            int idx = 0;
            for (ASTNode *arg = n->c[0]; arg; arg = arg->next, idx++) {
                DataType at = check_expr(sa, arg);
                if (fn && fn->kind == SYM_FUNC && idx < fn->param_count &&
                    !can_assign(fn->param_types[idx], at)) {
                    sem_error(sa, n->line, "Argument %d of '%s()' expects '%s', got '%s'",
                              idx + 1, fn->name, type_name(fn->param_types[idx]), type_name(at));
                }
            }
            if (!fn || fn->kind != SYM_FUNC) {
                sem_error(sa, n->line, "Call to undeclared function '%s'", n->name);
                return n->type = TYPE_ERROR;
            }
            if (idx != fn->param_count) {
                sem_error(sa, n->line, "Function '%s()' expects %d arg(s), got %d",
                          fn->name, fn->param_count, idx);
            }
            return n->type = fn->type;
        }

        case AST_METHOD_CALL: {
            /* Split "obj.method" to verify object exists and infer return type */
            char obj[128] = {0};
            const char *dot = strchr(n->name, '.');
            size_t len = dot ? (size_t)(dot - n->name) : strlen(n->name);
            if (len >= sizeof(obj)) len = sizeof(obj) - 1;
            memcpy(obj, n->name, len);

            if (!symtab_lookup(sa->symtab, obj)) {
                sem_error(sa, n->line, "Undeclared object '%s'", obj);
                return n->type = TYPE_ERROR;
            }
            for (ASTNode *a = n->c[0]; a; a = a->next) check_expr(sa, a);

            const char *m = dot ? dot + 1 : "";
            if (strcmp(m, "nextDouble") == 0 || strcmp(m, "nextFloat") == 0) return n->type = TYPE_FLOAT;
            if (strcmp(m, "nextBoolean") == 0) return n->type = TYPE_BOOL;
            if (strcmp(m, "next") == 0 || strcmp(m, "nextLine") == 0) return n->type = TYPE_STRING;
            return n->type = TYPE_INT;
        }

        case AST_NEW_OBJ:
            for (ASTNode *a = n->c[0]; a; a = a->next) check_expr(sa, a);
            return n->type = TYPE_OBJECT;

        case AST_UNOP: {
            DataType t = check_expr(sa, n->c[0]);
            if (t == TYPE_ERROR) return n->type = TYPE_ERROR;
            if (strcmp(n->name, "&") == 0) return n->type = TYPE_INT;
            if (strcmp(n->name, "-") == 0) {
                if (!is_num(t)) {
                    sem_error(sa, n->line, "Unary '-' requires numeric operand, got '%s'", type_name(t));
                    return n->type = TYPE_ERROR;
                }
                return n->type = t;
            }
            if (t != TYPE_BOOL) {
                sem_error(sa, n->line, "Logical '!' requires 'bool', got '%s'", type_name(t));
                return n->type = TYPE_ERROR;
            }
            return n->type = TYPE_BOOL;
        }

        case AST_BINOP: {
            DataType lt = check_expr(sa, n->c[0]);
            DataType rt = check_expr(sa, n->c[1]);
            const char *op = n->name;
            if (lt == TYPE_ERROR || rt == TYPE_ERROR) return n->type = TYPE_ERROR;

            if (strcmp(op, "+") == 0 && (lt == TYPE_STRING || rt == TYPE_STRING)) {
                return n->type = TYPE_STRING;
            }
            if (strcmp(op, "+") == 0 || strcmp(op, "-") == 0 || strcmp(op, "*") == 0 || strcmp(op, "/") == 0) {
                if (!is_num(lt) || !is_num(rt)) {
                    sem_error(sa, n->line, "Arithmetic '%s' invalid for '%s' and '%s'", op, type_name(lt), type_name(rt));
                    return n->type = TYPE_ERROR;
                }
                return n->type = (lt == TYPE_FLOAT || rt == TYPE_FLOAT) ? TYPE_FLOAT : TYPE_INT;
            }
            if (strcmp(op, "%") == 0) {
                if (lt != TYPE_INT || rt != TYPE_INT) {
                    sem_error(sa, n->line, "Modulo '%%' requires 'int' operands, got '%s' and '%s'", type_name(lt), type_name(rt));
                    return n->type = TYPE_ERROR;
                }
                return n->type = TYPE_INT;
            }
            if (strcmp(op, "<") == 0 || strcmp(op, ">") == 0 || strcmp(op, "<=") == 0 || strcmp(op, ">=") == 0) {
                if (!is_num(lt) || !is_num(rt)) {
                    sem_error(sa, n->line, "Relational '%s' requires numeric operands, got '%s' and '%s'", op, type_name(lt), type_name(rt));
                    return n->type = TYPE_ERROR;
                }
                return n->type = TYPE_BOOL;
            }
            if (strcmp(op, "==") == 0 || strcmp(op, "!=") == 0) {
                if (!((is_num(lt) && is_num(rt)) || lt == rt)) {
                    sem_error(sa, n->line, "Type mismatch comparing '%s' and '%s'", type_name(lt), type_name(rt));
                    return n->type = TYPE_ERROR;
                }
                return n->type = TYPE_BOOL;
            }
            /* Logical && and || */
            if (lt != TYPE_BOOL || rt != TYPE_BOOL) {
                sem_error(sa, n->line, "Logical '%s' requires 'bool' operands, got '%s' and '%s'", op, type_name(lt), type_name(rt));
                return n->type = TYPE_ERROR;
            }
            return n->type = TYPE_BOOL;
        }

        default:
            return TYPE_ERROR;
    }
}

static void check_list(SemanticAnalyzer *sa, ASTNode *list) {
    for (ASTNode *cur = list; cur; cur = cur->next) check_stmt(sa, cur);
}

static void check_branch(SemanticAnalyzer *sa, ASTNode *branch, const char *label) {
    if (!branch) return;
    if (branch->kind == AST_BLOCK) {
        check_stmt(sa, branch);
    } else {
        symtab_enter_scope(sa->symtab, label);
        check_stmt(sa, branch);
        symtab_exit_scope(sa->symtab);
    }
}

static void check_stmt(SemanticAnalyzer *sa, ASTNode *n) {
    if (!n) return;

    switch (n->kind) {
        case AST_PROGRAM:
            check_list(sa, n->c[0]);
            break;

        case AST_BLOCK:
            symtab_enter_scope(sa->symtab, "block");
            check_list(sa, n->c[0]);
            symtab_exit_scope(sa->symtab);
            break;

        case AST_CLASS:
            if (symtab_insert_kind(sa->symtab, n->name, SYM_CLASS, TYPE_VOID, n->line) != 0) {
                sem_error(sa, n->line, "Redeclaration of class '%s'", n->name);
            }
            symtab_enter_scope(sa->symtab, n->name);
            check_list(sa, n->c[0]);
            symtab_exit_scope(sa->symtab);
            break;

        case AST_FUNC: {
            DataType ptypes[MAX_FUNC_PARAMS];
            int pcount = 0;
            for (ASTNode *p = n->c[0]; p; p = p->next) {
                if (pcount < MAX_FUNC_PARAMS) ptypes[pcount] = p->type;
                pcount++;
            }
            if (symtab_insert_func(sa->symtab, n->name, n->type, pcount, ptypes, n->line) != 0) {
                sem_error(sa, n->line, "Redeclaration of function '%s'", n->name);
            }
            DataType prev_ret = sa->current_func_ret;
            int prev_in_fn = sa->in_function;
            sa->current_func_ret = n->type;
            sa->in_function = 1;

            symtab_enter_scope(sa->symtab, n->name);
            for (ASTNode *p = n->c[0]; p; p = p->next) {
                if (symtab_insert_kind(sa->symtab, p->name, SYM_PARAM, p->type, p->line) != 0) {
                    sem_error(sa, p->line, "Duplicate parameter '%s'", p->name);
                } else {
                    SymbolEntry *pe = symtab_lookup_current(sa->symtab, p->name);
                    if (pe) {
                        pe->is_array_param = p->int_val;
                        set_tac_name(p, pe);
                    }
                }
            }
            if (n->c[1]) check_list(sa, n->c[1]->c[0]);
            symtab_exit_scope(sa->symtab);

            sa->current_func_ret = prev_ret;
            sa->in_function = prev_in_fn;
            break;
        }

        case AST_DECL: {
            SymbolEntry *ex = symtab_lookup_current(sa->symtab, n->name);
            if (ex) {
                sem_error(sa, n->line, "Redeclaration of '%s' in '%s' (first at line %d)",
                          n->name, ex->scope_label, ex->line_declared);
            } else {
                symtab_insert_kind(sa->symtab, n->name, SYM_VAR, n->type, n->line);
                set_tac_name(n, symtab_lookup_current(sa->symtab, n->name));
            }
            if (n->c[0]) {
                DataType init_t = check_expr(sa, n->c[0]);
                if (!can_assign(n->type, init_t)) {
                    sem_error(sa, n->line, "Type mismatch: cannot initialize '%s %s' with '%s'",
                              type_name(n->type), n->name, type_name(init_t));
                }
            }
            break;
        }

        case AST_ARRAY_DECL:
            if (n->int_val <= 0) sem_error(sa, n->line, "Array '%s' size must be positive", n->name);
            if (symtab_insert_kind(sa->symtab, n->name, SYM_ARRAY, n->type, n->line) != 0) {
                sem_error(sa, n->line, "Redeclaration of array '%s'", n->name);
            } else {
                SymbolEntry *ae = symtab_lookup_current(sa->symtab, n->name);
                if (ae) {
                    ae->array_size = n->int_val;
                    set_tac_name(n, ae);
                }
            }
            for (ASTNode *el = n->c[0]; el; el = el->next) {
                DataType et = check_expr(sa, el);
                if (!can_assign(n->type, et)) {
                    sem_error(sa, n->line, "Array '%s' initializer expects '%s', got '%s'",
                              n->name, type_name(n->type), type_name(et));
                }
            }
            break;

        case AST_ARRAY_ASSIGN: {
            SymbolEntry *e = symtab_lookup(sa->symtab, n->name);
            DataType idx_t = check_expr(sa, n->c[0]);
            DataType rhs = check_expr(sa, n->c[1]);
            if (idx_t != TYPE_ERROR && idx_t != TYPE_INT) {
                sem_error(sa, n->line, "Array index for '%s' must be 'int', got '%s'", n->name, type_name(idx_t));
            }
            if (!e) {
                report_missing_var(sa, n->name, n->line, "in array assignment");
            } else {
                set_tac_name(n, e);
                if (!can_assign(e->type, rhs)) {
                    sem_error(sa, n->line, "Invalid array assignment: cannot assign '%s' to '%s' (%s)",
                              type_name(rhs), n->name, type_name(e->type));
                }
            }
            break;
        }

        case AST_ASSIGN: {
            SymbolEntry *e = symtab_lookup(sa->symtab, n->name);
            DataType rhs = check_expr(sa, n->c[0]);
            if (!e) {
                report_missing_var(sa, n->name, n->line, "in assignment");
            } else {
                set_tac_name(n, e);
                if (!can_assign(e->type, rhs)) {
                    sem_error(sa, n->line, "Invalid assignment: cannot assign '%s' to '%s' (%s)",
                              type_name(rhs), n->name, type_name(e->type));
                }
            }
            break;
        }

        case AST_INC_DEC: {
            SymbolEntry *e = symtab_lookup(sa->symtab, n->name);
            if (!e) report_missing_var(sa, n->name, n->line, "in ++/--");
            else {
                set_tac_name(n, e);
                if (!is_num(e->type)) sem_error(sa, n->line, "++/-- requires numeric variable");
            }
            break;
        }

        case AST_IF: {
            DataType ct = check_expr(sa, n->c[0]);
            if (ct != TYPE_ERROR && ct != TYPE_BOOL) {
                sem_error(sa, n->line, "Type mismatch: 'if' condition must be 'bool', got '%s'", type_name(ct));
            }
            check_branch(sa, n->c[1], "if_then");
            check_branch(sa, n->c[2], "if_else");
            break;
        }

        case AST_WHILE: {
            DataType ct = check_expr(sa, n->c[0]);
            if (ct != TYPE_ERROR && ct != TYPE_BOOL) {
                sem_error(sa, n->line, "Type mismatch: 'while' condition must be 'bool', got '%s'", type_name(ct));
            }
            check_branch(sa, n->c[1], "while");
            break;
        }

        case AST_FOR:
            symtab_enter_scope(sa->symtab, "for");
            check_stmt(sa, n->c[0]);
            if (n->c[1]) {
                DataType ct = check_expr(sa, n->c[1]);
                if (ct != TYPE_ERROR && ct != TYPE_BOOL) {
                    sem_error(sa, n->line, "Type mismatch: 'for' condition must be 'bool', got '%s'", type_name(ct));
                }
            }
            check_stmt(sa, n->c[2]);
            if (n->c[3]) {
                if (n->c[3]->kind == AST_BLOCK) check_list(sa, n->c[3]->c[0]);
                else check_stmt(sa, n->c[3]);
            }
            symtab_exit_scope(sa->symtab);
            break;

        case AST_RETURN:
            if (!sa->in_function) {
                sem_error(sa, n->line, "'return' outside of function");
            } else if (n->c[0]) {
                DataType rt = check_expr(sa, n->c[0]);
                if (sa->current_func_ret == TYPE_VOID || !can_assign(sa->current_func_ret, rt)) {
                    sem_error(sa, n->line, "Return type mismatch: expected '%s', got '%s'",
                              type_name(sa->current_func_ret), type_name(rt));
                }
            } else if (sa->current_func_ret != TYPE_VOID) {
                sem_error(sa, n->line, "Missing return value for '%s' function", type_name(sa->current_func_ret));
            }
            break;

        case AST_PRINT:
        case AST_INPUT:
            for (ASTNode *item = n->c[0]; item; item = item->next) check_expr(sa, item);
            break;

        case AST_EXPR_STMT:
            check_expr(sa, n->c[0]);
            break;

        default:
            break;
    }
}

int semantic_analyze(ASTNode *root, SymbolTable *symtab, FILE *err_out, DiagList *diags) {
    SemanticAnalyzer sa = {symtab, 0, err_out, diags, TYPE_VOID, 0};
    check_stmt(&sa, root);
    return sa.error_count;
}
