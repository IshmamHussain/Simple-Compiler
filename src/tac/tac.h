#ifndef TAC_H
#define TAC_H

#include "../ast/ast.h"

/* Three Address Code instruction kinds */
typedef enum {
    TAC_ASSIGN,     /* res = arg1 */
    TAC_BINARY,     /* res = arg1 op arg2 */
    TAC_UNARY,      /* res = op arg1 */
    TAC_LABEL,      /* res: */
    TAC_GOTO,       /* goto res */
    TAC_IF_FALSE,   /* ifFalse arg1 goto res */
    TAC_PRINT,      /* print arg1 */
    TAC_READ,       /* read arg1 */
    TAC_PARAM,      /* param arg1 */
    TAC_CALL,       /* res = call arg1, arg2 (arg2 = nargs string; res may be NULL for void) */
    TAC_RETURN,     /* return [arg1] */
    TAC_FUNC_BEGIN, /* func_begin res */
    TAC_FUNC_END    /* func_end res */
} TACKind;

typedef struct TACInstr {
    TACKind kind;
    DataType type;
    char *res;
    char *arg1;
    char *arg2;
    char *op;
    struct TACInstr *next;
} TACInstr;

typedef struct {
    TACInstr *head;
    TACInstr *tail;
    int temp_counter;
    int label_counter;
} TACList;

TACList *tac_generate(const ASTNode *root);
TACList *tac_clone(const TACList *src);
void     tac_format_instr(const TACInstr *ins, char *buf, size_t size);
void     tac_print(const TACList *list, FILE *out);
void     tac_print_json(const TACList *list, FILE *out);
void     tac_free(TACList *list);

#endif /* TAC_H */
