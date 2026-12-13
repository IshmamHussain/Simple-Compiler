#include "ast.h"

ASTNode *ast_new(ASTKind kind, int line) {
    ASTNode *n = (ASTNode *)calloc(1, sizeof(ASTNode));
    if (!n) exit(EXIT_FAILURE);
    n->kind = kind;
    n->line = line;
    n->type = TYPE_UNKNOWN;
    return n;
}

ASTNode *ast_append(ASTNode *list, ASTNode *item) {
    if (!item) return list;
    if (!list) return item;
    ASTNode *cur = list;
    while (cur->next) cur = cur->next;
    cur->next = item;
    return list;
}

ASTNode *ast_make_decl(DataType t, const char *name, ASTNode *init, int line) {
    ASTNode *n = ast_new(AST_DECL, line);
    n->type = t;
    n->name = mc_strdup(name);
    n->c[0] = init;
    return n;
}

ASTNode *ast_make_assign(const char *name, ASTNode *val, int line) {
    ASTNode *n = ast_new(AST_ASSIGN, line);
    n->name = mc_strdup(name);
    n->c[0] = val;
    return n;
}

ASTNode *ast_make_binop(const char *op, ASTNode *l, ASTNode *r, int line) {
    ASTNode *n = ast_new(AST_BINOP, line);
    n->name = mc_strdup(op);
    n->c[0] = l;
    n->c[1] = r;
    return n;
}

ASTNode *ast_make_unop(const char *op, ASTNode *operand, int line) {
    ASTNode *n = ast_new(AST_UNOP, line);
    n->name = mc_strdup(op);
    n->c[0] = operand;
    return n;
}

ASTNode *ast_make_if(ASTNode *cond, ASTNode *then_b, ASTNode *else_b, int line) {
    ASTNode *n = ast_new(AST_IF, line);
    n->c[0] = cond;
    n->c[1] = then_b;
    n->c[2] = else_b;
    return n;
}

ASTNode *ast_make_while(ASTNode *cond, ASTNode *body, int line) {
    ASTNode *n = ast_new(AST_WHILE, line);
    n->c[0] = cond;
    n->c[1] = body;
    return n;
}

ASTNode *ast_make_for(ASTNode *init, ASTNode *cond, ASTNode *upd, ASTNode *body, int line) {
    ASTNode *n = ast_new(AST_FOR, line);
    n->c[0] = init;
    n->c[1] = cond;
    n->c[2] = upd;
    n->c[3] = body;
    return n;
}

ASTNode *ast_make_func(DataType ret, const char *name, ASTNode *params, ASTNode *body, int line) {
    ASTNode *n = ast_new(AST_FUNC, line);
    n->type = ret;
    n->name = mc_strdup(name);
    n->c[0] = params;
    n->c[1] = body;
    return n;
}

/* Format node kind and label once for both CLI and JSON printing */
static void format_node(const ASTNode *n, const char **kind_out, char *label, size_t sz) {
    switch (n->kind) {
        case AST_PROGRAM:    *kind_out = "Program";    snprintf(label, sz, "Program"); break;
        case AST_BLOCK:      *kind_out = "Block";      snprintf(label, sz, "Block"); break;
        case AST_CLASS:      *kind_out = "ClassDecl";  snprintf(label, sz, "class %s", n->name); break;
        case AST_FUNC:       *kind_out = "FuncDecl";   snprintf(label, sz, "%s %s()", type_name(n->type), n->name); break;
        case AST_PARAM:      *kind_out = "Param";      snprintf(label, sz, "%s%s %s", type_name(n->type), n->int_val ? "[]" : "", n->name); break;
        case AST_USING:      *kind_out = "Using";      snprintf(label, sz, "using %s", n->name); break;
        case AST_IMPORT:     *kind_out = "Import";     snprintf(label, sz, "import %s", n->name); break;
        case AST_DECL:       *kind_out = "DeclNode";   snprintf(label, sz, "%s %s", type_name(n->type), n->name); break;
        case AST_ARRAY_DECL: *kind_out = "ArrayDecl";  snprintf(label, sz, "%s %s[%d]", type_name(n->type), n->name, n->int_val); break;
        case AST_ASSIGN:     *kind_out = "AssignNode"; snprintf(label, sz, "%s =", n->name); break;
        case AST_ARRAY_ASSIGN:*kind_out = "ArrayAssign";snprintf(label, sz, "%s[] =", n->name); break;
        case AST_INC_DEC:    *kind_out = "IncDecNode"; snprintf(label, sz, "%s%s", n->name, n->int_val ? "++" : "--"); break;
        case AST_IF:         *kind_out = "IfNode";     snprintf(label, sz, "if"); break;
        case AST_WHILE:      *kind_out = "WhileNode";  snprintf(label, sz, "while"); break;
        case AST_FOR:        *kind_out = "ForNode";    snprintf(label, sz, "for"); break;
        case AST_RETURN:     *kind_out = "ReturnNode"; snprintf(label, sz, "return"); break;
        case AST_PRINT:      *kind_out = "PrintNode";  snprintf(label, sz, "print"); break;
        case AST_INPUT:      *kind_out = "InputNode";  snprintf(label, sz, "input"); break;
        case AST_EXPR_STMT:  *kind_out = "ExprStmt";   snprintf(label, sz, "expr"); break;
        case AST_CALL:       *kind_out = "CallNode";   snprintf(label, sz, "%s()", n->name); break;
        case AST_METHOD_CALL:*kind_out = "MethodCall"; snprintf(label, sz, "%s()", n->name); break;
        case AST_NEW_OBJ:    *kind_out = "NewObj";     snprintf(label, sz, "new %s()", n->name); break;
        case AST_BINOP:      *kind_out = "BinaryOp";   snprintf(label, sz, "%s", n->name); break;
        case AST_UNOP:       *kind_out = "UnaryOp";    snprintf(label, sz, "%s", n->name); break;
        case AST_INT:        *kind_out = "IntLit";     snprintf(label, sz, "%d", n->int_val); break;
        case AST_FLOAT:      *kind_out = "FloatLit";   snprintf(label, sz, "%g", n->float_val); break;
        case AST_BOOL:       *kind_out = "BoolLit";    snprintf(label, sz, "%s", n->int_val ? "true" : "false"); break;
        case AST_CHAR:       *kind_out = "CharLit";    snprintf(label, sz, "'%c'", n->int_val); break;
        case AST_STRING:       *kind_out = "StringLit";   snprintf(label, sz, "\"%.120s\"", n->name ? n->name : ""); break;
        case AST_ARRAY_ACCESS: *kind_out = "ArrayAccess"; snprintf(label, sz, "%s[]", n->name); break;
        case AST_VAR:          *kind_out = "VarNode";     snprintf(label, sz, "%s", n->name); break;
    }
}

void ast_print(const ASTNode *node, int indent, FILE *out) {
    char label[256];
    const char *kind;
    for (const ASTNode *cur = node; cur != NULL; cur = cur->next) {
        format_node(cur, &kind, label, sizeof(label));
        for (int i = 0; i < indent; i++) fprintf(out, "  ");
        fprintf(out, "%s: %s [type=%s] (line %d)\n",
                kind, label, type_name(cur->type), cur->line);
        for (int i = 0; i < 4; i++) {
            if (cur->c[i]) ast_print(cur->c[i], indent + 1, out);
        }
    }
}

void ast_print_json(const ASTNode *node, FILE *out) {
    if (!node) { fputs("null", out); return; }
    char label[256];
    const char *kind;
    format_node(node, &kind, label, sizeof(label));

    fputs("{\"kind\":", out);   json_print_str(out, kind);
    fputs(",\"label\":", out);  json_print_str(out, label);
    fprintf(out, ",\"line\":%d,\"type\":", node->line);
    json_print_str(out, type_name(node->type));
    fputs(",\"children\":[", out);

    int first = 1;
    for (int i = 0; i < 4; i++) {
        for (const ASTNode *ch = node->c[i]; ch != NULL; ch = ch->next) {
            if (!first) fputc(',', out);
            ast_print_json(ch, out);
            first = 0;
        }
    }
    fputs("]}", out);
}

void ast_free(ASTNode *node) {
    while (node) {
        ASTNode *next = node->next;
        for (int i = 0; i < 4; i++) ast_free(node->c[i]);
        free(node->name);
        free(node->tac_name);
        free(node);
        node = next;
    }
}
