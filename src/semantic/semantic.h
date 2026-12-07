#ifndef SEMANTIC_H
#define SEMANTIC_H

#include "../ast/ast.h"
#include "../symbol_table/symbol_table.h"

typedef struct {
    SymbolTable *symtab;
    int error_count;
    FILE *err_out;
    DiagList *diags;
    DataType current_func_ret;
    int in_function;
} SemanticAnalyzer;

/* Initialize and run semantic analysis over the AST. Returns error count (0 = valid). */
int semantic_analyze(ASTNode *root, SymbolTable *symtab, FILE *err_out, DiagList *diags);

#endif /* SEMANTIC_H */
