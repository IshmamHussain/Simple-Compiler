#ifndef SYMBOL_TABLE_H
#define SYMBOL_TABLE_H

#include "../common.h"

#define MAX_FUNC_PARAMS 16

typedef enum {
    SYM_VAR = 0,
    SYM_PARAM,
    SYM_ARRAY,
    SYM_FUNC,
    SYM_CLASS
} SymbolKind;

static inline const char *sym_kind_to_str(SymbolKind k) {
    switch (k) {
        case SYM_VAR:   return "var";
        case SYM_PARAM: return "param";
        case SYM_ARRAY: return "array";
        case SYM_FUNC:  return "func";
        case SYM_CLASS: return "class";
        default:        return "unknown";
    }
}

/* Represents one declared identifier in a specific scope */
typedef struct SymbolEntry {
    char *name;
    char *tac_name;       /* Disambiguated name for TAC/codegen when shadowed */
    SymbolKind kind;
    DataType type;
    int array_size;       /* Element count for SYM_ARRAY */
    int is_array_param;   /* 1 if SYM_PARAM is an array pointer (e.g. int a[]) */
    int scope_id;
    int scope_depth;
    char *scope_label;
    int line_declared;
    int param_count;
    DataType param_types[MAX_FUNC_PARAMS];
    struct SymbolEntry *next;
} SymbolEntry;

/* Represents a lexical scope (global, class, function, or nested block) */
typedef struct Scope {
    int id;
    int depth;
    char *label;
    SymbolEntry *entries;
    struct Scope *parent;
    struct Scope *next_all;
} Scope;

typedef struct SymbolTable {
    Scope *current;
    Scope *all_scopes_head;
    Scope *all_scopes_tail;
    int next_scope_id;
} SymbolTable;

SymbolTable *symtab_create(void);
void         symtab_enter_scope(SymbolTable *st, const char *label);
void         symtab_exit_scope(SymbolTable *st);

/* Insert variable/array/param/class into current scope; returns 0 or -1 if duplicate */
int          symtab_insert_kind(SymbolTable *st, const char *name, SymbolKind kind, DataType type, int line);
int          symtab_insert(SymbolTable *st, const char *name, DataType type, int line);
int          symtab_insert_func(SymbolTable *st, const char *name, DataType ret_type,
                                int param_count, const DataType *param_types, int line);

SymbolEntry *symtab_lookup(const SymbolTable *st, const char *name);
SymbolEntry *symtab_lookup_current(const SymbolTable *st, const char *name);
SymbolEntry *symtab_lookup_any_scope(const SymbolTable *st, const char *name);

void         symtab_print(const SymbolTable *st, FILE *out);
void         symtab_print_json(const SymbolTable *st, FILE *out);
void         symtab_free(SymbolTable *st);

#endif /* SYMBOL_TABLE_H */
