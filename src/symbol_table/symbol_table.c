#include "symbol_table.h"

static Scope *create_scope(int id, int depth, const char *label, Scope *parent) {
    Scope *s = (Scope *)calloc(1, sizeof(Scope));
    if (!s) {
        fprintf(stderr, "Fatal: out of memory allocating Scope\n");
        exit(EXIT_FAILURE);
    }
    s->id = id;
    s->depth = depth;
    s->label = mc_strdup(label ? label : "block");
    s->entries = NULL;
    s->parent = parent;
    s->next_all = NULL;
    return s;
}

SymbolTable *symtab_create(void) {
    SymbolTable *st = (SymbolTable *)calloc(1, sizeof(SymbolTable));
    if (!st) {
        fprintf(stderr, "Fatal: out of memory allocating SymbolTable\n");
        exit(EXIT_FAILURE);
    }
    Scope *global = create_scope(0, 0, "global", NULL);
    st->current = global;
    st->all_scopes_head = global;
    st->all_scopes_tail = global;
    st->next_scope_id = 1;
    return st;
}

void symtab_enter_scope(SymbolTable *st, const char *label) {
    int id = st->next_scope_id++;
    int depth = st->current ? st->current->depth + 1 : 0;
    char buf[64];
    snprintf(buf, sizeof(buf), "%s#%d", label ? label : "block", id);
    Scope *s = create_scope(id, depth, buf, st->current);
    st->current = s;
    st->all_scopes_tail->next_all = s;
    st->all_scopes_tail = s;
}

void symtab_exit_scope(SymbolTable *st) {
    if (st->current && st->current->parent) {
        st->current = st->current->parent;
    }
}

SymbolEntry *symtab_lookup_current(const SymbolTable *st, const char *name) {
    if (!st || !st->current || !name) return NULL;
    for (SymbolEntry *e = st->current->entries; e != NULL; e = e->next) {
        if (strcmp(e->name, name) == 0) {
            return e;
        }
    }
    return NULL;
}

SymbolEntry *symtab_lookup(const SymbolTable *st, const char *name) {
    if (!st || !name) return NULL;
    for (Scope *s = st->current; s != NULL; s = s->parent) {
        for (SymbolEntry *e = s->entries; e != NULL; e = e->next) {
            if (strcmp(e->name, name) == 0) {
                return e;
            }
        }
    }
    return NULL;
}

SymbolEntry *symtab_lookup_any_scope(const SymbolTable *st, const char *name) {
    if (!st || !name) return NULL;
    for (Scope *s = st->all_scopes_head; s != NULL; s = s->next_all) {
        for (SymbolEntry *e = s->entries; e != NULL; e = e->next) {
            if (strcmp(e->name, name) == 0) {
                return e;
            }
        }
    }
    return NULL;
}

static int is_reserved_temp_name(const char *s) {
    if (!s || s[0] != 't' || s[1] < '0' || s[1] > '9') return 0;
    for (int i = 1; s[i]; i++) {
        if (s[i] < '0' || s[i] > '9') return 0;
    }
    return 1;
}

static int tac_name_exists(const SymbolTable *st, const char *candidate) {
    if (is_reserved_temp_name(candidate)) return 1;
    for (const Scope *s = st->all_scopes_head; s != NULL; s = s->next_all) {
        for (const SymbolEntry *e = s->entries; e != NULL; e = e->next) {
            if ((e->kind == SYM_VAR || e->kind == SYM_PARAM || e->kind == SYM_ARRAY) &&
                e->tac_name && strcmp(e->tac_name, candidate) == 0) {
                return 1;
            }
        }
    }
    return 0;
}

static char *make_unique_tac_name(const SymbolTable *st, const char *name, SymbolKind kind) {
    if (kind == SYM_FUNC || kind == SYM_CLASS || !tac_name_exists(st, name)) {
        return mc_strdup(name);
    }
    char buf[256];
    for (int suffix = 1; ; suffix++) {
        snprintf(buf, sizeof(buf), "%s_%d", name, suffix);
        if (!tac_name_exists(st, buf)) {
            return mc_strdup(buf);
        }
    }
}

int symtab_insert_kind(SymbolTable *st, const char *name, SymbolKind kind, DataType type, int line) {
    if (!st || !st->current || !name) return -1;
    if (symtab_lookup_current(st, name) != NULL) {
        return -1;
    }
    SymbolEntry *entry = (SymbolEntry *)calloc(1, sizeof(SymbolEntry));
    if (!entry) {
        fprintf(stderr, "Fatal: out of memory allocating SymbolEntry\n");
        exit(EXIT_FAILURE);
    }
    entry->name = mc_strdup(name);
    entry->tac_name = make_unique_tac_name(st, name, kind);
    entry->kind = kind;
    entry->type = type;
    entry->scope_id = st->current->id;
    entry->scope_depth = st->current->depth;
    entry->scope_label = mc_strdup(st->current->label);
    entry->line_declared = line;
    entry->param_count = 0;
    entry->next = NULL;

    if (!st->current->entries) {
        st->current->entries = entry;
    } else {
        SymbolEntry *tail = st->current->entries;
        while (tail->next) tail = tail->next;
        tail->next = entry;
    }
    return 0;
}

int symtab_insert(SymbolTable *st, const char *name, DataType type, int line) {
    return symtab_insert_kind(st, name, SYM_VAR, type, line);
}

int symtab_insert_func(SymbolTable *st, const char *name, DataType ret_type,
                       int param_count, const DataType *param_types, int line) {
    if (symtab_insert_kind(st, name, SYM_FUNC, ret_type, line) != 0) {
        return -1;
    }
    SymbolEntry *e = symtab_lookup_current(st, name);
    if (e) {
        int n = param_count < MAX_FUNC_PARAMS ? param_count : MAX_FUNC_PARAMS;
        e->param_count = n;
        for (int i = 0; i < n; i++) {
            e->param_types[i] = param_types[i];
        }
    }
    return 0;
}

void symtab_print(const SymbolTable *st, FILE *out) {
    fprintf(out, "+------------------+---------+--------------------+-------+---------------+\n");
    fprintf(out, "| %-16s | %-7s | %-18s | %-5s | %-13s |\n",
            "Name", "Type", "Scope", "Depth", "Line Declared");
    fprintf(out, "+------------------+---------+--------------------+-------+---------------+\n");
    int count = 0;
    for (const Scope *s = st->all_scopes_head; s != NULL; s = s->next_all) {
        for (const SymbolEntry *e = s->entries; e != NULL; e = e->next) {
            fprintf(out, "| %-16s | %-7s | %-18s | %-5d | %-13d |\n",
                    e->name,
                    type_name(e->type),
                    e->scope_label,
                    e->scope_depth,
                    e->line_declared);
            count++;
        }
    }
    if (count == 0) {
        fprintf(out, "| (no symbols declared)                                                   |\n");
    }
    fprintf(out, "+------------------+---------+--------------------+-------+---------------+\n");
}

void symtab_print_json(const SymbolTable *st, FILE *out) {
    fputc('[', out);
    int first = 1;
    for (const Scope *s = st->all_scopes_head; s != NULL; s = s->next_all) {
        for (const SymbolEntry *e = s->entries; e != NULL; e = e->next) {
            if (!first) fputc(',', out);
            fputs("{\"name\":", out);
            json_print_str(out, e->name);
            fputs(",\"kind\":", out);
            json_print_str(out, sym_kind_to_str(e->kind));
            fputs(",\"type\":", out);
            json_print_str(out, type_name(e->type));
            fputs(",\"scope\":", out);
            json_print_str(out, e->scope_label);
            fprintf(out, ",\"depth\":%d,\"line\":%d}", e->scope_depth, e->line_declared);
            first = 0;
        }
    }
    fputc(']', out);
}

void symtab_free(SymbolTable *st) {
    if (!st) return;
    Scope *s = st->all_scopes_head;
    while (s) {
        Scope *next_s = s->next_all;
        SymbolEntry *e = s->entries;
        while (e) {
            SymbolEntry *next_e = e->next;
            free(e->name);
            free(e->tac_name);
            free(e->scope_label);
            free(e);
            e = next_e;
        }
        free(s->label);
        free(s);
        s = next_s;
    }
    free(st);
}
