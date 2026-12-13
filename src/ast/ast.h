#ifndef AST_H
#define AST_H

#include "../common.h"

/* Every construct in our C / C++ / Java / MiniC grammar */
typedef enum {
    AST_PROGRAM,
    AST_BLOCK,
    AST_CLASS,
    AST_FUNC,
    AST_PARAM,
    AST_USING,
    AST_IMPORT,
    AST_DECL,
    AST_ARRAY_DECL,
    AST_ASSIGN,
    AST_ARRAY_ASSIGN,
    AST_INC_DEC,
    AST_IF,
    AST_WHILE,
    AST_FOR,
    AST_RETURN,
    AST_PRINT,
    AST_INPUT,
    AST_EXPR_STMT,
    AST_CALL,
    AST_METHOD_CALL,
    AST_NEW_OBJ,
    AST_BINOP,
    AST_UNOP,
    AST_INT,
    AST_FLOAT,
    AST_BOOL,
    AST_CHAR,
    AST_STRING,
    AST_ARRAY_ACCESS,
    AST_VAR
} ASTKind;

/* Uniform AST node: up to 4 children c[0..3] + linked sibling next */
typedef struct ASTNode {
    ASTKind kind;
    int line;
    DataType type;        /* Declared type or inferred expression type */
    char *name;           /* Variable/function name, operator, or string */
    char *tac_name;       /* Unique name for TAC/codegen (NULL = use name) */
    int int_val;          /* Int/bool/char value, array size, or flags */
    double float_val;     /* Float value */
    struct ASTNode *c[4]; /* Child subtrees (e.g. for: init, cond, upd, body) */
    struct ASTNode *next; /* Next statement / argument / parameter */
} ASTNode;

ASTNode *ast_new(ASTKind kind, int line);
ASTNode *ast_append(ASTNode *list, ASTNode *item);

/* Simple readable helpers used by parser.y */
ASTNode *ast_make_decl(DataType t, const char *name, ASTNode *init, int line);
ASTNode *ast_make_assign(const char *name, ASTNode *val, int line);
ASTNode *ast_make_binop(const char *op, ASTNode *l, ASTNode *r, int line);
ASTNode *ast_make_unop(const char *op, ASTNode *operand, int line);
ASTNode *ast_make_if(ASTNode *cond, ASTNode *then_b, ASTNode *else_b, int line);
ASTNode *ast_make_while(ASTNode *cond, ASTNode *body, int line);
ASTNode *ast_make_for(ASTNode *init, ASTNode *cond, ASTNode *upd, ASTNode *body, int line);
ASTNode *ast_make_func(DataType ret, const char *name, ASTNode *params, ASTNode *body, int line);

void ast_print(const ASTNode *node, int indent, FILE *out);
void ast_print_json(const ASTNode *node, FILE *out);
void ast_free(ASTNode *node);

#endif /* AST_H */
