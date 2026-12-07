#ifndef COMMON_H
#define COMMON_H

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

/* Supported variable/expression data types */
typedef enum {
    TYPE_UNKNOWN = 0,
    TYPE_INT,
    TYPE_FLOAT,
    TYPE_BOOL,
    TYPE_CHAR,
    TYPE_STRING,
    TYPE_OBJECT,
    TYPE_VOID,
    TYPE_ERROR
} DataType;

static inline const char *type_name(DataType t) {
    switch (t) {
        case TYPE_INT:    return "int";
        case TYPE_FLOAT:  return "float";
        case TYPE_BOOL:   return "bool";
        case TYPE_CHAR:   return "char";
        case TYPE_STRING: return "String";
        case TYPE_OBJECT: return "object";
        case TYPE_VOID:   return "void";
        case TYPE_ERROR:  return "<error>";
        default:          return "unknown";
    }
}

static inline char *mc_strdup(const char *s) {
    if (!s) return NULL;
    size_t len = strlen(s) + 1;
    char *copy = (char *)malloc(len);
    if (!copy) exit(EXIT_FAILURE);
    memcpy(copy, s, len);
    return copy;
}

/* Safely prints a C string inside JSON double-quotes */
static inline void json_print_str(FILE *out, const char *s) {
    fputc('"', out);
    for (const unsigned char *p = (const unsigned char *)(s ? s : ""); *p; p++) {
        if (*p == '"')       fputs("\\\"", out);
        else if (*p == '\\') fputs("\\\\", out);
        else if (*p == '\n') fputs("\\n", out);
        else if (*p == '\r') fputs("\\r", out);
        else if (*p == '\t') fputs("\\t", out);
        else if (*p >= 0x20) fputc(*p, out);
    }
    fputc('"', out);
}

/* Token record for Phase 1 output */
typedef struct TokenRecord {
    int index, line;
    char *type, *lexeme;
    struct TokenRecord *next;
} TokenRecord;

typedef struct {
    TokenRecord *head, *tail;
    int count;
} TokenList;

/* Error message list for Lexical / Syntax / Semantic phases */
typedef struct DiagRecord {
    int line;
    char *message;
    struct DiagRecord *next;
} DiagRecord;

typedef struct {
    DiagRecord *head, *tail;
    int count;
} DiagList;

static inline void diag_add(DiagList *list, int line, const char *msg) {
    DiagRecord *d = (DiagRecord *)calloc(1, sizeof(DiagRecord));
    if (!d) return;
    d->line = line;
    d->message = mc_strdup(msg ? msg : "");
    if (!list->head) list->head = list->tail = d;
    else { list->tail->next = d; list->tail = d; }
    list->count++;
}

static inline void diag_free(DiagList *list) {
    DiagRecord *cur = list->head;
    while (cur) {
        DiagRecord *nxt = cur->next;
        free(cur->message);
        free(cur);
        cur = nxt;
    }
    list->head = list->tail = NULL;
    list->count = 0;
}

#endif /* COMMON_H */
