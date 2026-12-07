import { SymbolItem } from "@/lib/types";
import { TACInstr } from "./tac";

function asmOp(s?: string): string {
  if (!s) return "0";
  if (s === "true") return "1";
  if (s === "false") return "0";
  if (s.startsWith('"') || s.startsWith("'") || /^-?\d+(\.\d+)?$/.test(s)) return s;
  return `[${s}]`;
}

export function generateAssembly(
  tac: TACInstr[],
  symbols: SymbolItem[],
  tempCount: number
): string[] {
  const lines: string[] = [
    "; Target: x86-64 Assembly (NASM syntax)",
    "section .data",
    '    fmt_int  db "%ld", 10, 0',
  ];

  for (const sym of symbols) {
    if (sym.kind === "var" || sym.kind === "array") {
      lines.push(`    ${sym.name.padEnd(12)} dq 0    ; ${sym.type}`);
    }
  }
  for (let i = 1; i <= tempCount; i++) {
    lines.push(`    ${`t${i}`.padEnd(12)} dq 0`);
  }

  lines.push("", "section .text", "    extern printf, scanf", "    global main", "");

  const hasFunc = tac.some((i) => i.kind === "funcBegin");
  if (!hasFunc) {
    lines.push("main:", "    push rbp", "    mov rbp, rsp");
  }

  const argRegs = ["rdi", "rsi", "rdx", "rcx", "r8", "r9"];
  let pidx = 0;

  for (const ins of tac) {
    switch (ins.kind) {
      case "funcBegin":
        lines.push(`${ins.res}:`, "    push rbp", "    mov rbp, rsp");
        pidx = 0;
        break;
      case "funcEnd":
        lines.push("    mov rsp, rbp", "    pop rbp", "    ret", "");
        break;
      case "label":
        lines.push(`.${ins.res}:`);
        break;
      case "goto":
        lines.push(`    jmp .${ins.res}`);
        break;
      case "ifFalse":
        lines.push(`    mov rax, ${asmOp(ins.arg1)}`, "    cmp rax, 0", `    je .${ins.res}`);
        break;
      case "assign":
        lines.push(`    mov rax, ${asmOp(ins.arg1)}`, `    mov [${ins.res}], rax`);
        break;
      case "unary":
        lines.push(`    mov rax, ${asmOp(ins.arg1)}`);
        if (ins.op === "-") lines.push("    neg rax");
        else lines.push("    cmp rax, 0", "    sete al", "    movzx rax, al");
        lines.push(`    mov [${ins.res}], rax`);
        break;
      case "binary": {
        const o1 = asmOp(ins.arg1);
        const o2 = asmOp(ins.arg2);
        lines.push(`    mov rax, ${o1}`);
        if (ins.op === "+") lines.push(`    add rax, ${o2}`);
        else if (ins.op === "-") lines.push(`    sub rax, ${o2}`);
        else if (ins.op === "*") lines.push(`    imul rax, ${o2}`);
        else if (ins.op === "/") lines.push("    cqo", `    mov rbx, ${o2}`, "    idiv rbx");
        else if (ins.op === "%") lines.push("    cqo", `    mov rbx, ${o2}`, "    idiv rbx", "    mov rax, rdx");
        else if (ins.op === "&&") lines.push(`    and rax, ${o2}`);
        else if (ins.op === "||") lines.push(`    or rax, ${o2}`);
        else {
          const map: Record<string, string> = {
            "<": "setl",
            ">": "setg",
            "<=": "setle",
            ">=": "setge",
            "==": "sete",
            "!=": "setne",
          };
          lines.push(`    cmp rax, ${o2}`, `    ${map[ins.op ?? "=="] ?? "sete"} al`, "    movzx rax, al");
        }
        lines.push(`    mov [${ins.res}], rax`);
        break;
      }
      case "param":
        if (pidx < 6) lines.push(`    mov ${argRegs[pidx]}, ${asmOp(ins.arg1)}`);
        else lines.push(`    push ${asmOp(ins.arg1)}`);
        pidx++;
        break;
      case "call":
        lines.push(`    call ${ins.arg1}`);
        if (ins.res) lines.push(`    mov [${ins.res}], rax`);
        pidx = 0;
        break;
      case "return":
        if (ins.arg1) lines.push(`    mov rax, ${asmOp(ins.arg1)}`);
        lines.push("    mov rsp, rbp", "    pop rbp", "    ret");
        break;
      case "print":
        lines.push("    lea rdi, [rel fmt_int]", `    mov rsi, ${asmOp(ins.arg1)}`, "    xor eax, eax", "    call printf");
        break;
      case "read":
        lines.push("    lea rdi, [rel fmt_int]", `    lea rsi, [${ins.arg1}]`, "    xor eax, eax", "    call scanf");
        break;
    }
  }

  if (!hasFunc) {
    lines.push("    xor eax, eax", "    mov rsp, rbp", "    pop rbp", "    ret");
  }

  return lines;
}
