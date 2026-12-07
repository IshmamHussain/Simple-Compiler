#include "common.h"
#include "ast/ast.h"
#include "symbol_table/symbol_table.h"
#include "semantic/semantic.h"
#include "tac/tac.h"
#include "optimizer/optimizer.h"
#include "codegen/codegen.h"

extern FILE *yyin;
extern int yylineno;
extern int yyparse(void);
extern int yylex_destroy(void);
extern void lexer_reset_records(void);

extern int lex_error_count, syntax_error_count, json_mode;
extern TokenList recorded_tokens;
extern DiagList lex_diags, syntax_diags;
extern ASTNode *ast_root;

static void print_diags_json(const DiagList *list) {
    fputc('[', stdout);
    int first = 1;
    for (const DiagRecord *d = list ? list->head : NULL; d; d = d->next) {
        if (!first) fputc(',', stdout);
        fprintf(stdout, "{\"line\":%d,\"message\":", d->line);
        json_print_str(stdout, d->message);
        fputc('}', stdout);
        first = 0;
    }
    fputc(']', stdout);
}

static void print_tokens_json(void) {
    fputc('[', stdout);
    int first = 1;
    for (const TokenRecord *t = recorded_tokens.head; t; t = t->next) {
        if (!first) fputc(',', stdout);
        fprintf(stdout, "{\"index\":%d,\"line\":%d,\"type\":", t->index, t->line);
        json_print_str(stdout, t->type);
        fputs(",\"lexeme\":", stdout);
        json_print_str(stdout, t->lexeme);
        fputc('}', stdout);
        first = 0;
    }
    fputc(']', stdout);
}

static void emit_json(const char *lang, int lines, const ASTNode *root,
                      const SymbolTable *symtab, const DiagList *sem_diags,
                      const TACList *tac, const OptimizationResult *opt,
                      const AsmProgram *asm_prog) {
    int lex_ok = (lex_error_count == 0);
    int syn_ok = lex_ok && (syntax_error_count == 0) && (root != NULL);
    int sem_ok = syn_ok && (sem_diags->count == 0);
    int pct = (opt && opt->before_count > 0)
        ? ((opt->before_count - opt->after_count) * 100) / opt->before_count : 0;

    printf("{\"success\":%s,\"language\":", asm_prog ? "true" : "false");
    json_print_str(stdout, lang);
    fputs(",\"phases\":{", stdout);

    /* Phase 1: Lexical */
    printf("\"lexical\":{\"status\":\"%s\",\"tokenCount\":%d,\"lineCount\":%d,\"errors\":",
           lex_ok ? "passed" : "failed", recorded_tokens.count, lines);
    print_diags_json(&lex_diags);
    fputs(",\"tokens\":", stdout);
    print_tokens_json();

    /* Phase 2: Syntax & AST */
    printf("},\"syntax\":{\"status\":\"%s\",\"errors\":",
           !lex_ok ? "blocked" : (syn_ok ? "passed" : "failed"));
    print_diags_json(&syntax_diags);
    fputs(",\"ast\":", stdout);
    if (syn_ok) ast_print_json(root, stdout); else fputs("null", stdout);

    /* Phase 3: Semantic & Symbol Table */
    printf("},\"semantic\":{\"status\":\"%s\",\"errors\":",
           !syn_ok ? "blocked" : (sem_ok ? "passed" : "failed"));
    print_diags_json(sem_diags);
    fputs(",\"symbolTable\":", stdout);
    if (symtab) symtab_print_json(symtab, stdout); else fputs("[]", stdout);

    /* Phase 4: Intermediate Code (TAC) */
    printf("},\"intermediate\":{\"status\":\"%s\",\"instructionCount\":%d,\"tac\":",
           tac ? "passed" : "blocked", opt ? opt->before_count : 0);
    tac_print_json(tac, stdout);

    /* Phase 5: Code Optimization */
    printf("},\"optimization\":{\"status\":\"%s\",\"beforeCount\":%d,\"afterCount\":%d,\"reductionPct\":%d,\"passes\":[",
           opt ? "passed" : "blocked",
           opt ? opt->before_count : 0, opt ? opt->after_count : 0, pct);
    int first = 1;
    for (const OptPassNote *n = opt ? opt->notes_head : NULL; n; n = n->next) {
        if (!first) fputc(',', stdout);
        json_print_str(stdout, n->description);
        first = 0;
    }
    fputs("],\"tac\":", stdout);
    tac_print_json(opt ? opt->optimized_tac : NULL, stdout);

    /* Phase 6: Target Assembly */
    printf("},\"codegen\":{\"status\":\"%s\",\"target\":\"x86-64 Assembly (NASM)\",\"lineCount\":%d,\"assembly\":",
           asm_prog ? "passed" : "blocked", asm_prog ? asm_prog->count : 0);
    codegen_print_json(asm_prog, stdout);
    fputs("}}}\n", stdout);
}

int main(int argc, char **argv) {
    const char *path = NULL, *lang = "c";
    int show_opt = 0, show_asm = 0;

    for (int i = 1; i < argc; i++) {
        if (strcmp(argv[i], "--json") == 0) json_mode = 1;
        else if (strcmp(argv[i], "--lang") == 0 && i + 1 < argc) lang = argv[++i];
        else if (strcmp(argv[i], "--opt") == 0) show_opt = 1;
        else if (strcmp(argv[i], "--asm") == 0) show_asm = 1;
        else if (strcmp(argv[i], "--all") == 0) { show_opt = 1; show_asm = 1; }
        else path = argv[i];
    }

    if (!path) {
        fprintf(stderr, "Usage: %s [--json] [--lang c|cpp|java] [--all] <file>\n", argv[0]);
        return EXIT_FAILURE;
    }

    yyin = fopen(path, "r");
    if (!yyin) {
        fprintf(stderr, "Error: cannot open '%s'\n", path);
        return EXIT_FAILURE;
    }

    /* Phase 1 & 2: Lexical + Syntax Analysis -> AST */
    yyparse();
    int total_lines = yylineno;
    fclose(yyin);
    yylex_destroy();

    if (lex_error_count > 0 || syntax_error_count > 0) {
        if (json_mode) {
            DiagList empty = {NULL, NULL, 0};
            emit_json(lang, total_lines, NULL, NULL, &empty, NULL, NULL, NULL);
        } else {
            fprintf(stderr, "\nFailed: %d lexical error(s), %d syntax error(s).\n",
                    lex_error_count, syntax_error_count);
        }
        ast_free(ast_root); lexer_reset_records(); diag_free(&syntax_diags);
        return json_mode ? EXIT_SUCCESS : EXIT_FAILURE;
    }

    /* Phase 3: Semantic Analysis & Symbol Table */
    SymbolTable *symtab = symtab_create();
    DiagList sem_diags = {NULL, NULL, 0};
    int sem_err = semantic_analyze(ast_root, symtab, json_mode ? NULL : stderr, &sem_diags);

    if (!json_mode) {
        printf("=== ABSTRACT SYNTAX TREE ===\n");
        ast_print(ast_root, 0, stdout);
        printf("\n=== SYMBOL TABLE ===\n");
        symtab_print(symtab, stdout);
    }

    if (sem_err > 0) {
        if (json_mode) emit_json(lang, total_lines, ast_root, symtab, &sem_diags, NULL, NULL, NULL);
        else fprintf(stderr, "\nFailed: %d semantic error(s).\n", sem_err);
        diag_free(&sem_diags); symtab_free(symtab); ast_free(ast_root);
        lexer_reset_records(); diag_free(&syntax_diags);
        return json_mode ? EXIT_SUCCESS : EXIT_FAILURE;
    }

    /* Phase 4, 5, 6: TAC -> Optimization -> x86-64 Assembly */
    TACList *tac = tac_generate(ast_root);
    OptimizationResult *opt = optimize_tac(tac);
    AsmProgram *asm_prog = codegen_x86_64(opt->optimized_tac, symtab);

    if (json_mode) {
        emit_json(lang, total_lines, ast_root, symtab, &sem_diags, tac, opt, asm_prog);
    } else {
        printf("\n=== THREE ADDRESS CODE (TAC) ===\n");
        tac_print(tac, stdout);
        if (show_opt) {
            printf("\n=== OPTIMIZED TAC (%d -> %d) ===\n", opt->before_count, opt->after_count);
            tac_print(opt->optimized_tac, stdout);
        }
        if (show_asm) {
            printf("\n=== x86-64 ASSEMBLY ===\n");
            codegen_print(asm_prog, stdout);
        }
        printf("\nCompilation succeeded.\n");
    }

    codegen_free(asm_prog); optimization_result_free(opt); tac_free(tac);
    diag_free(&sem_diags); symtab_free(symtab); ast_free(ast_root);
    lexer_reset_records(); diag_free(&syntax_diags);
    return EXIT_SUCCESS;
}
