#ifndef CODEGEN_H
#define CODEGEN_H

#include "../tac/tac.h"
#include "../symbol_table/symbol_table.h"

typedef struct AsmLine {
    char *text;
    struct AsmLine *next;
} AsmLine;

typedef struct {
    AsmLine *head;
    AsmLine *tail;
    int count;
} AsmProgram;

AsmProgram *codegen_x86_64(const TACList *tac, const SymbolTable *symtab);
void        codegen_print(const AsmProgram *prog, FILE *out);
void        codegen_print_json(const AsmProgram *prog, FILE *out);
void        codegen_free(AsmProgram *prog);

#endif /* CODEGEN_H */
