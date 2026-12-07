#include "codegen.h"
#include <stdarg.h>

static void emit(AsmProgram *prog, const char *fmt, ...) {
    char buf[512];
    va_list args;
    va_start(args, fmt);
    vsnprintf(buf, sizeof(buf), fmt, args);
    va_end(args);

    AsmLine *l = (AsmLine *)calloc(1, sizeof(AsmLine));
    if (!l) exit(EXIT_FAILURE);
    l->text = mc_strdup(buf);
    if (!prog->head) prog->head = prog->tail = l;
    else { prog->tail->next = l; prog->tail = l; }
    prog->count++;
}

static const char *asm_op(const char *s, char *buf, size_t sz) {
    if (!s) return "0";
    if (strcmp(s, "true") == 0) return "1";
    if (strcmp(s, "false") == 0) return "0";
    if (s[0] == '"' || s[0] == '\'' || (s[0] >= '0' && s[0] <= '9') ||
        (s[0] == '-' && s[1] >= '0' && s[1] <= '9')) {
        return s;
    }
    snprintf(buf, sz, "[%s]", s);
    return buf;
}

AsmProgram *codegen_x86_64(const TACList *tac, const SymbolTable *symtab) {
    AsmProgram *prog = (AsmProgram *)calloc(1, sizeof(AsmProgram));
    if (!prog) exit(EXIT_FAILURE);

    emit(prog, "; Target: x86-64 Assembly (NASM syntax)");
    emit(prog, "section .data");
    emit(prog, "    fmt_int  db \"%%ld\", 10, 0");

    for (const Scope *s = symtab ? symtab->all_scopes_head : NULL; s; s = s->next_all) {
        for (const SymbolEntry *e = s->entries; e; e = e->next) {
            if (e->kind == SYM_VAR || e->kind == SYM_ARRAY) {
                emit(prog, "    %-12s dq 0    ; %s", e->name, type_name(e->type));
            }
        }
    }
    for (int i = 1; tac && i <= tac->temp_counter; i++) {
        emit(prog, "    t%-11d dq 0", i);
    }

    emit(prog, "");
    emit(prog, "section .text");
    emit(prog, "    extern printf, scanf");
    emit(prog, "    global main");
    emit(prog, "");

    int has_func = 0;
    for (const TACInstr *ins = tac ? tac->head : NULL; ins; ins = ins->next) {
        if (ins->kind == TAC_FUNC_BEGIN) { has_func = 1; break; }
    }
    if (!has_func) {
        emit(prog, "main:");
        emit(prog, "    push rbp");
        emit(prog, "    mov rbp, rsp");
    }

    const char *arg_regs[6] = {"rdi", "rsi", "rdx", "rcx", "r8", "r9"};
    int pidx = 0;
    char b1[128], b2[128];

    for (const TACInstr *ins = tac ? tac->head : NULL; ins; ins = ins->next) {
        switch (ins->kind) {
            case TAC_FUNC_BEGIN:
                emit(prog, "%s:\n    push rbp\n    mov rbp, rsp", ins->res);
                pidx = 0;
                break;
            case TAC_FUNC_END:
                emit(prog, "    mov rsp, rbp\n    pop rbp\n    ret\n");
                break;
            case TAC_LABEL:
                emit(prog, ".%s:", ins->res);
                break;
            case TAC_GOTO:
                emit(prog, "    jmp .%s", ins->res);
                break;
            case TAC_IF_FALSE:
                emit(prog, "    mov rax, %s", asm_op(ins->arg1, b1, sizeof(b1)));
                emit(prog, "    cmp rax, 0");
                emit(prog, "    je .%s", ins->res);
                break;
            case TAC_ASSIGN:
                emit(prog, "    mov rax, %s", asm_op(ins->arg1, b1, sizeof(b1)));
                emit(prog, "    mov [%s], rax", ins->res);
                break;
            case TAC_UNARY:
                emit(prog, "    mov rax, %s", asm_op(ins->arg1, b1, sizeof(b1)));
                if (strcmp(ins->op, "-") == 0) emit(prog, "    neg rax");
                else { emit(prog, "    cmp rax, 0"); emit(prog, "    sete al"); emit(prog, "    movzx rax, al"); }
                emit(prog, "    mov [%s], rax", ins->res);
                break;
            case TAC_BINARY: {
                const char *o1 = asm_op(ins->arg1, b1, sizeof(b1));
                const char *o2 = asm_op(ins->arg2, b2, sizeof(b2));
                emit(prog, "    mov rax, %s", o1);
                if (strcmp(ins->op, "+") == 0)      emit(prog, "    add rax, %s", o2);
                else if (strcmp(ins->op, "-") == 0) emit(prog, "    sub rax, %s", o2);
                else if (strcmp(ins->op, "*") == 0) emit(prog, "    imul rax, %s", o2);
                else if (strcmp(ins->op, "/") == 0) { emit(prog, "    cqo"); emit(prog, "    mov rbx, %s", o2); emit(prog, "    idiv rbx"); }
                else if (strcmp(ins->op, "%") == 0) { emit(prog, "    cqo"); emit(prog, "    mov rbx, %s", o2); emit(prog, "    idiv rbx"); emit(prog, "    mov rax, rdx"); }
                else if (strcmp(ins->op, "&&") == 0) emit(prog, "    and rax, %s", o2);
                else if (strcmp(ins->op, "||") == 0) emit(prog, "    or rax, %s", o2);
                else {
                    emit(prog, "    cmp rax, %s", o2);
                    const char *setcc = "sete";
                    if (strcmp(ins->op, "<") == 0)       setcc = "setl";
                    else if (strcmp(ins->op, ">") == 0)  setcc = "setg";
                    else if (strcmp(ins->op, "<=") == 0) setcc = "setle";
                    else if (strcmp(ins->op, ">=") == 0) setcc = "setge";
                    else if (strcmp(ins->op, "!=") == 0) setcc = "setne";
                    emit(prog, "    %s al", setcc);
                    emit(prog, "    movzx rax, al");
                }
                emit(prog, "    mov [%s], rax", ins->res);
                break;
            }
            case TAC_PARAM:
                if (pidx < 6) emit(prog, "    mov %s, %s", arg_regs[pidx], asm_op(ins->arg1, b1, sizeof(b1)));
                else          emit(prog, "    push %s", asm_op(ins->arg1, b1, sizeof(b1)));
                pidx++;
                break;
            case TAC_CALL:
                emit(prog, "    call %s", ins->arg1);
                if (ins->res) emit(prog, "    mov [%s], rax", ins->res);
                pidx = 0;
                break;
            case TAC_RETURN:
                if (ins->arg1) emit(prog, "    mov rax, %s", asm_op(ins->arg1, b1, sizeof(b1)));
                emit(prog, "    mov rsp, rbp\n    pop rbp\n    ret");
                break;
            case TAC_PRINT:
                emit(prog, "    lea rdi, [rel fmt_int]");
                emit(prog, "    mov rsi, %s", asm_op(ins->arg1, b1, sizeof(b1)));
                emit(prog, "    xor eax, eax\n    call printf");
                break;
            case TAC_READ:
                emit(prog, "    lea rdi, [rel fmt_int]");
                emit(prog, "    lea rsi, [%s]", ins->arg1);
                emit(prog, "    xor eax, eax\n    call scanf");
                break;
        }
    }

    if (!has_func) {
        emit(prog, "    xor eax, eax\n    mov rsp, rbp\n    pop rbp\n    ret");
    }
    return prog;
}

void codegen_print(const AsmProgram *prog, FILE *out) {
    for (const AsmLine *l = prog ? prog->head : NULL; l; l = l->next) {
        fprintf(out, "%s\n", l->text);
    }
}

void codegen_print_json(const AsmProgram *prog, FILE *out) {
    fputc('[', out);
    int first = 1;
    for (const AsmLine *l = prog ? prog->head : NULL; l; l = l->next) {
        if (!first) fputc(',', out);
        json_print_str(out, l->text);
        first = 0;
    }
    fputc(']', out);
}

void codegen_free(AsmProgram *prog) {
    if (!prog) return;
    AsmLine *l = prog->head;
    while (l) {
        AsmLine *nxt = l->next;
        free(l->text);
        free(l);
        l = nxt;
    }
    free(prog);
}
