#ifndef OPTIMIZER_H
#define OPTIMIZER_H

#include "../tac/tac.h"

typedef struct OptPassNote {
    char *description;
    struct OptPassNote *next;
} OptPassNote;

typedef struct {
    TACList *optimized_tac;
    OptPassNote *notes_head;
    OptPassNote *notes_tail;
    int before_count;
    int after_count;
} OptimizationResult;

OptimizationResult *optimize_tac(const TACList *raw_tac);
void optimization_result_free(OptimizationResult *res);

#endif /* OPTIMIZER_H */
