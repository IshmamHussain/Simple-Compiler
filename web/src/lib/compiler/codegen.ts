import { DataType } from "./parser";
import { Scope } from "./semantic";
import { TACInstr } from "./tac";

interface VarSlot {
  name: string;
  type: DataType;
  isArray: boolean;
  isArrayParam: boolean;
  arraySize: number;
  isGlobal: boolean;
  rbpOffset: number;
}

interface Frame {
  slots: Map<string, VarSlot>;
  stackBytes: number;
  funcRet: DataType;
}

const INT_REGS = ["rdi", "rsi", "rdx", "rcx", "r8", "r9"];

const isIntLit = (s?: string) => !!s && /^-?\d+$/.test(s);
const isFloatLit = (s?: string) => !!s && /^-?\d*\.\d+([eE][+-]?\d+)?$/.test(s);
const isStrLit = (s?: string) => !!s && s.startsWith('"');
const isCharLit = (s?: string) => !!s && s.startsWith("'");
const isBoolLit = (s?: string) => s === "true" || s === "false";

function parseArrayRef(s?: string): { arr: string; idx: string } | null {
  if (!s || isStrLit(s) || isCharLit(s)) return null;
  const lb = s.indexOf("[");
  const rb = s.lastIndexOf("]");
  if (lb <= 0 || rb <= lb + 1) return null;
  return { arr: s.slice(0, lb), idx: s.slice(lb + 1, rb) };
}

function formatNasmString(quoted: string): string {
  const inner = quoted.startsWith('"') && quoted.endsWith('"') ? quoted.slice(1, -1) : quoted;
  const parts: string[] = [];
  let buf = "";
  const flush = () => {
    if (buf.length > 0) {
      parts.push(`"${buf}"`);
      buf = "";
    }
  };
  for (let i = 0; i < inner.length; i++) {
    const c = inner[i];
    if (c === "\n") { flush(); parts.push("10"); continue; }
    if (c === "\t") { flush(); parts.push("9"); continue; }
    if (c === "\r") { flush(); parts.push("13"); continue; }
    if (c === "\\" && i + 1 < inner.length) {
      const nxt = inner[i + 1];
      if (nxt === "n") { flush(); parts.push("10"); i++; continue; }
      if (nxt === "t") { flush(); parts.push("9"); i++; continue; }
      if (nxt === "r") { flush(); parts.push("13"); i++; continue; }
      if (nxt === '"') { flush(); parts.push("34"); i++; continue; }
      if (nxt === "\\") { flush(); parts.push("92"); i++; continue; }
    }
    if (c === '"') { flush(); parts.push("34"); }
    else buf += c;
  }
  flush();
  parts.push("0");
  return parts.join(", ");
}

function scopeIsInside(s: Scope, anc: Scope): boolean {
  for (let cur: Scope | null = s; cur; cur = cur.parent) {
    if (cur === anc) return true;
  }
  return false;
}

function findFuncScope(scopes: Scope[], fnName: string): Scope | undefined {
  return scopes.find((s) => s.label.startsWith(`${fnName}#`));
}

function lookupFuncRet(scopes: Scope[], fnName?: string): DataType {
  if (!fnName) return "int";
  for (const s of scopes) {
    const fn = s.entries.find((e) => e.kind === "func" && e.name === fnName);
    if (fn) return fn.type;
  }
  return "int";
}

export function generateAssembly(tac: TACInstr[], scopes: Scope[]): string[] {
  const lines: string[] = [];
  const strPool = new Map<string, string>();
  const fltPool = new Map<string, string>();

  const addPool = (pool: Map<string, string>, prefix: string, val: string): string => {
    const ex = pool.get(val);
    if (ex) return ex;
    const lbl = `${prefix}_${pool.size}`;
    pool.set(val, lbl);
    return lbl;
  };

  for (const ins of tac) {
    for (const op of [ins.arg1, ins.arg2]) {
      if (!op) continue;
      if (isStrLit(op)) addPool(strPool, "str", op);
      else if (isFloatLit(op)) addPool(fltPool, "flt", op);
    }
  }

  lines.push(
    "; Target: x86-64 Assembly (NASM, System V AMD64 ABI)",
    "section .data",
    '    fmt_int   db "%ld", 10, 0',
    '    fmt_float db "%g", 10, 0',
    '    fmt_str   db "%s", 10, 0',
    '    fmt_in_i  db "%ld", 0',
    '    fmt_in_f  db "%lf", 0'
  );

  for (const [val, lbl] of strPool) {
    lines.push(`    ${lbl.padEnd(10)} db ${formatNasmString(val)}`);
  }
  for (const [val, lbl] of fltPool) {
    lines.push(`    ${lbl.padEnd(10)} dq ${val}`);
  }

  for (const s of scopes) {
    if (s.depth !== 0) continue;
    for (const e of s.entries) {
      if (e.kind === "var") {
        lines.push(`    ${e.tacName.padEnd(10)} dq 0    ; global ${e.type}`);
      } else if (e.kind === "array") {
        const sz = e.arraySize && e.arraySize > 0 ? e.arraySize : 1;
        lines.push(`    ${e.tacName.padEnd(10)} times ${sz} dq 0    ; global ${e.type}[${sz}]`);
      }
    }
  }

  lines.push("", "section .text", "    extern printf, scanf", "    global main", "");

  const operandType = (f: Frame, op?: string): DataType => {
    if (!op) return "int";
    if (isFloatLit(op)) return "float";
    if (isStrLit(op)) return "String";
    if (isIntLit(op) || isBoolLit(op) || isCharLit(op)) return "int";
    const arr = parseArrayRef(op);
    if (arr) return f.slots.get(arr.arr)?.type ?? "int";
    return f.slots.get(op)?.type ?? "int";
  };

  const addLocal = (
    f: Frame,
    name: string,
    type: DataType,
    isArray = false,
    arraySize = 1,
    isArrayParam = false
  ) => {
    const ex = f.slots.get(name);
    if (ex) {
      if (ex.type === "unknown" && type !== "unknown") ex.type = type;
      return;
    }
    const elems = isArray && !isArrayParam && arraySize > 0 ? arraySize : 1;
    f.stackBytes += elems * 8;
    f.slots.set(name, {
      name,
      type,
      isArray,
      isArrayParam,
      arraySize: elems,
      isGlobal: false,
      rbpOffset: f.stackBytes,
    });
  };

  const addOperandSlot = (f: Frame, op?: string) => {
    if (!op || isIntLit(op) || isFloatLit(op) || isStrLit(op) || isCharLit(op) || isBoolLit(op)) {
      return;
    }
    const arr = parseArrayRef(op);
    if (arr) {
      if (!f.slots.has(arr.arr)) addLocal(f, arr.arr, "int", true, 1);
      addOperandSlot(f, arr.idx);
      return;
    }
    if (!f.slots.has(op)) addLocal(f, op, "unknown");
  };

  const buildFrame = (fnName: string | null, slice: TACInstr[]): Frame => {
    const f: Frame = {
      slots: new Map(),
      stackBytes: 0,
      funcRet: fnName ? lookupFuncRet(scopes, fnName) : "int",
    };

    for (const s of scopes) {
      if (s.depth !== 0) continue;
      for (const e of s.entries) {
        if (e.kind === "var" || e.kind === "array") {
          f.slots.set(e.tacName, {
            name: e.tacName,
            type: e.type,
            isArray: e.kind === "array",
            isArrayParam: false,
            arraySize: e.arraySize ?? 1,
            isGlobal: true,
            rbpOffset: 0,
          });
        }
      }
    }

    const fnScope = fnName ? findFuncScope(scopes, fnName) : undefined;
    for (const s of scopes) {
      if (fnScope) {
        if (!scopeIsInside(s, fnScope)) continue;
      } else if (s.depth === 0) {
        continue;
      }
      for (const e of s.entries) {
        if (e.kind === "param" || e.kind === "var" || e.kind === "array") {
          addLocal(
            f,
            e.tacName,
            e.type,
            e.kind === "array" || !!e.isArrayParam,
            e.arraySize ?? 1,
            !!e.isArrayParam
          );
        }
      }
    }

    for (const ins of slice) {
      if (ins.kind === "label" || ins.kind === "goto" || ins.kind === "funcBegin" || ins.kind === "funcEnd") {
        continue;
      }
      if (ins.kind !== "call") addOperandSlot(f, ins.arg1);
      if (ins.kind !== "call") addOperandSlot(f, ins.arg2);
      if (ins.kind !== "ifFalse" && ins.res) addOperandSlot(f, ins.res);

      if (ins.res) {
        const rs = f.slots.get(ins.res);
        if (rs && rs.type === "unknown") {
          if (ins.type && ins.type !== "unknown" && ins.type !== "<error>") {
            rs.type = ins.type;
          } else if (ins.kind === "assign") {
            rs.type = operandType(f, ins.arg1);
          } else if (ins.kind === "unary") {
            rs.type = ins.op === "!" ? "bool" : operandType(f, ins.arg1);
          } else if (ins.kind === "binary") {
            if (["+", "-", "*", "/"].includes(ins.op ?? "")) {
              rs.type =
                operandType(f, ins.arg1) === "float" || operandType(f, ins.arg2) === "float"
                  ? "float"
                  : "int";
            } else if (ins.op === "%") {
              rs.type = "int";
            } else {
              rs.type = "bool";
            }
          } else if (ins.kind === "call") {
            rs.type = lookupFuncRet(scopes, ins.arg1);
          }
        }
      }
    }

    for (const slot of f.slots.values()) {
      if (slot.type === "unknown") slot.type = "int";
    }
    f.stackBytes = Math.ceil(f.stackBytes / 16) * 16;
    return f;
  };

  const slotMem = (vs: VarSlot) => (vs.isGlobal ? `[rel ${vs.name}]` : `[rbp - ${vs.rbpOffset}]`);

  const loadIntReg = (f: Frame, op: string | undefined, reg: string) => {
    if (!op || op === "false") { lines.push(`    xor ${reg}, ${reg}`); return; }
    if (op === "true") { lines.push(`    mov ${reg}, 1`); return; }
    if (isIntLit(op) || isCharLit(op)) { lines.push(`    mov ${reg}, ${op}`); return; }
    if (isStrLit(op)) {
      lines.push(`    lea ${reg}, [rel ${addPool(strPool, "str", op)}]`);
      return;
    }
    const arr = parseArrayRef(op);
    if (arr) {
      const vs = f.slots.get(arr.arr);
      loadIntReg(f, arr.idx, "r11");
      lines.push(
        vs?.isArrayParam
          ? `    mov r10, [rbp - ${vs.rbpOffset}]`
          : vs && !vs.isGlobal
            ? `    lea r10, [rbp - ${vs.rbpOffset}]`
            : `    lea r10, [rel ${vs?.name ?? arr.arr}]`,
        `    mov ${reg}, [r10 + r11*8]`
      );
      return;
    }
    const vs = f.slots.get(op);
    if (vs && vs.isArray && !vs.isArrayParam) {
      lines.push(`    lea ${reg}, ${slotMem(vs)}`);
    } else {
      lines.push(`    mov ${reg}, ${vs ? slotMem(vs) : `[rel ${op}]`}`);
    }
  };

  const storeIntReg = (f: Frame, dst: string, reg: string) => {
    const arr = parseArrayRef(dst);
    if (arr) {
      const vs = f.slots.get(arr.arr);
      loadIntReg(f, arr.idx, "r11");
      lines.push(
        vs?.isArrayParam
          ? `    mov r10, [rbp - ${vs.rbpOffset}]`
          : vs && !vs.isGlobal
            ? `    lea r10, [rbp - ${vs.rbpOffset}]`
            : `    lea r10, [rel ${vs?.name ?? arr.arr}]`,
        `    mov [r10 + r11*8], ${reg}`
      );
      return;
    }
    const vs = f.slots.get(dst);
    lines.push(`    mov ${vs ? slotMem(vs) : `[rel ${dst}]`}, ${reg}`);
  };

  const loadFloatReg = (f: Frame, op: string | undefined, xmm: string) => {
    if (!op) { lines.push(`    xorpd ${xmm}, ${xmm}`); return; }
    if (isFloatLit(op)) {
      lines.push(`    movsd ${xmm}, [rel ${addPool(fltPool, "flt", op)}]`);
      return;
    }
    const arr = parseArrayRef(op);
    if (arr) {
      const vs = f.slots.get(arr.arr);
      loadIntReg(f, arr.idx, "r11");
      lines.push(
        vs?.isArrayParam
          ? `    mov r10, [rbp - ${vs.rbpOffset}]`
          : vs && !vs.isGlobal
            ? `    lea r10, [rbp - ${vs.rbpOffset}]`
            : `    lea r10, [rel ${vs?.name ?? arr.arr}]`
      );
      if (vs?.type === "float") {
        lines.push(`    movsd ${xmm}, [r10 + r11*8]`);
      } else {
        lines.push("    mov rax, [r10 + r11*8]", `    cvtsi2sd ${xmm}, rax`);
      }
      return;
    }
    if (operandType(f, op) === "float") {
      const vs = f.slots.get(op);
      lines.push(`    movsd ${xmm}, ${vs ? slotMem(vs) : `[rel ${op}]`}`);
    } else {
      loadIntReg(f, op, "rax");
      lines.push(`    cvtsi2sd ${xmm}, rax`);
    }
  };

  const storeFloatReg = (f: Frame, dst: string, xmm: string) => {
    const arr = parseArrayRef(dst);
    if (arr) {
      const vs = f.slots.get(arr.arr);
      loadIntReg(f, arr.idx, "r11");
      lines.push(
        vs?.isArrayParam
          ? `    mov r10, [rbp - ${vs.rbpOffset}]`
          : vs && !vs.isGlobal
            ? `    lea r10, [rbp - ${vs.rbpOffset}]`
            : `    lea r10, [rel ${vs?.name ?? arr.arr}]`,
        `    movsd [r10 + r11*8], ${xmm}`
      );
      return;
    }
    const vs = f.slots.get(dst);
    lines.push(`    movsd ${vs ? slotMem(vs) : `[rel ${dst}]`}, ${xmm}`);
  };

  const emitBody = (f: Frame, slice: TACInstr[]) => {
    const pendingParams: string[] = [];

    for (const ins of slice) {
      switch (ins.kind) {
        case "label":
          lines.push(`.${ins.res}:`);
          break;
        case "goto":
          lines.push(`    jmp .${ins.res}`);
          break;
        case "ifFalse":
          loadIntReg(f, ins.arg1, "rax");
          lines.push("    cmp rax, 0", `    je .${ins.res}`);
          break;
        case "assign":
          if (ins.res && operandType(f, ins.res) === "float") {
            loadFloatReg(f, ins.arg1, "xmm0");
            storeFloatReg(f, ins.res, "xmm0");
          } else if (ins.res) {
            loadIntReg(f, ins.arg1, "rax");
            storeIntReg(f, ins.res, "rax");
          }
          break;
        case "unary":
          if (!ins.res) break;
          if (ins.op === "-" && operandType(f, ins.arg1) === "float") {
            loadFloatReg(f, ins.arg1, "xmm1");
            lines.push("    xorpd xmm0, xmm0", "    subsd xmm0, xmm1");
            storeFloatReg(f, ins.res, "xmm0");
          } else if (ins.op === "&") {
            const vs = ins.arg1 ? f.slots.get(ins.arg1) : undefined;
            lines.push(`    lea rax, ${vs ? slotMem(vs) : `[rel ${ins.arg1}]`}`);
            storeIntReg(f, ins.res, "rax");
          } else {
            loadIntReg(f, ins.arg1, "rax");
            if (ins.op === "-") lines.push("    neg rax");
            else lines.push("    cmp rax, 0", "    sete al", "    movzx rax, al");
            storeIntReg(f, ins.res, "rax");
          }
          break;
        case "binary": {
          if (!ins.res) break;
          const isFloat =
            ins.type === "float" ||
            operandType(f, ins.arg1) === "float" ||
            operandType(f, ins.arg2) === "float";
          if (isFloat) {
            loadFloatReg(f, ins.arg1, "xmm0");
            loadFloatReg(f, ins.arg2, "xmm1");
            if (ins.op === "+") { lines.push("    addsd xmm0, xmm1"); storeFloatReg(f, ins.res, "xmm0"); }
            else if (ins.op === "-") { lines.push("    subsd xmm0, xmm1"); storeFloatReg(f, ins.res, "xmm0"); }
            else if (ins.op === "*") { lines.push("    mulsd xmm0, xmm1"); storeFloatReg(f, ins.res, "xmm0"); }
            else if (ins.op === "/") { lines.push("    divsd xmm0, xmm1"); storeFloatReg(f, ins.res, "xmm0"); }
            else {
              const map: Record<string, string> = { "<": "setb", ">": "seta", "<=": "setbe", ">=": "setae", "==": "sete", "!=": "setne" };
              lines.push("    ucomisd xmm0, xmm1", `    ${map[ins.op ?? "=="] ?? "sete"} al`, "    movzx rax, al");
              storeIntReg(f, ins.res, "rax");
            }
            break;
          }
          loadIntReg(f, ins.arg1, "rax");
          loadIntReg(f, ins.arg2, "r11");
          if (ins.op === "+") lines.push("    add rax, r11");
          else if (ins.op === "-") lines.push("    sub rax, r11");
          else if (ins.op === "*") lines.push("    imul rax, r11");
          else if (ins.op === "/") lines.push("    cqo", "    idiv r11");
          else if (ins.op === "%") lines.push("    cqo", "    idiv r11", "    mov rax, rdx");
          else if (ins.op === "&&") lines.push("    and rax, r11");
          else if (ins.op === "||") lines.push("    or rax, r11");
          else {
            const map: Record<string, string> = { "<": "setl", ">": "setg", "<=": "setle", ">=": "setge", "==": "sete", "!=": "setne" };
            lines.push("    cmp rax, r11", `    ${map[ins.op ?? "=="] ?? "sete"} al`, "    movzx rax, al");
          }
          storeIntReg(f, ins.res, "rax");
          break;
        }
        case "param":
          if (ins.arg1) pendingParams.push(ins.arg1);
          break;
        case "call": {
          const intArgs: string[] = [];
          const fltArgs: string[] = [];
          const stackArgs: string[] = [];
          for (const p of pendingParams) {
            if (operandType(f, p) === "float") {
              if (fltArgs.length < 8) fltArgs.push(p);
              else stackArgs.push(p);
            } else {
              if (intArgs.length < 6) intArgs.push(p);
              else stackArgs.push(p);
            }
          }
          const pad = stackArgs.length % 2 !== 0 ? 8 : 0;
          if (pad) lines.push("    sub rsp, 8    ; align stack to 16 bytes");
          for (let i = stackArgs.length - 1; i >= 0; i--) {
            const p = stackArgs[i];
            if (operandType(f, p) === "float") {
              loadFloatReg(f, p, "xmm0");
              lines.push("    sub rsp, 8", "    movsd [rsp], xmm0");
            } else {
              loadIntReg(f, p, "rax");
              lines.push("    push rax");
            }
          }
          fltArgs.forEach((p, i) => loadFloatReg(f, p, `xmm${i}`));
          intArgs.forEach((p, i) => loadIntReg(f, p, INT_REGS[i]));
          if (ins.arg1 === "printf" || ins.arg1 === "scanf") {
            lines.push(fltArgs.length > 0 ? `    mov eax, ${fltArgs.length}` : "    xor eax, eax");
          }
          lines.push(`    call ${ins.arg1}`);
          const cleanup = stackArgs.length * 8 + pad;
          if (cleanup > 0) lines.push(`    add rsp, ${cleanup}`);
          if (ins.res) {
            if (operandType(f, ins.res) === "float") storeFloatReg(f, ins.res, "xmm0");
            else storeIntReg(f, ins.res, "rax");
          }
          pendingParams.length = 0;
          break;
        }
        case "return":
          if (ins.arg1) {
            if (f.funcRet === "float") loadFloatReg(f, ins.arg1, "xmm0");
            else loadIntReg(f, ins.arg1, "rax");
          }
          lines.push("    mov rsp, rbp", "    pop rbp", "    ret");
          break;
        case "print": {
          const pt = ins.type && ins.type !== "unknown" && ins.type !== "<error>"
            ? ins.type
            : operandType(f, ins.arg1);
          if (pt === "float") {
            lines.push("    lea rdi, [rel fmt_float]");
            loadFloatReg(f, ins.arg1, "xmm0");
            lines.push("    mov eax, 1", "    call printf");
          } else if (pt === "String") {
            lines.push("    lea rdi, [rel fmt_str]");
            loadIntReg(f, ins.arg1, "rsi");
            lines.push("    xor eax, eax", "    call printf");
          } else {
            lines.push("    lea rdi, [rel fmt_int]");
            loadIntReg(f, ins.arg1, "rsi");
            lines.push("    xor eax, eax", "    call printf");
          }
          break;
        }
        case "read": {
          const vs = ins.arg1 ? f.slots.get(ins.arg1) : undefined;
          const mem = vs ? slotMem(vs) : `[rel ${ins.arg1}]`;
          lines.push(
            vs?.type === "float" ? "    lea rdi, [rel fmt_in_f]" : "    lea rdi, [rel fmt_in_i]",
            `    lea rsi, ${mem}`,
            "    xor eax, eax",
            "    call scanf"
          );
          break;
        }
      }
    }
  };

  const hasFunc = tac.some((i) => i.kind === "funcBegin");
  if (!hasFunc) {
    const f = buildFrame(null, tac);
    lines.push("main:", "    push rbp", "    mov rbp, rsp");
    if (f.stackBytes > 0) lines.push(`    sub rsp, ${f.stackBytes}`);
    emitBody(f, tac);
    lines.push("    xor eax, eax", "    mov rsp, rbp", "    pop rbp", "    ret");
  } else {
    const globalInits: TACInstr[] = [];
    let inFn = false;
    for (const ins of tac) {
      if (ins.kind === "funcBegin") { inFn = true; continue; }
      if (ins.kind === "funcEnd") { inFn = false; continue; }
      if (!inFn) globalInits.push(ins);
    }

    for (let i = 0; i < tac.length; i++) {
      if (tac[i].kind !== "funcBegin") continue;
      const fnName = tac[i].res ?? "fn";
      let j = i + 1;
      while (j < tac.length && tac[j].kind !== "funcEnd") j++;
      const slice = tac.slice(i + 1, j);
      const bodyWithGlobals = fnName === "main" && globalInits.length > 0 ? [...globalInits, ...slice] : slice;
      const f = buildFrame(fnName, bodyWithGlobals);

      lines.push(`${fnName}:`, "    push rbp", "    mov rbp, rsp");
      if (f.stackBytes > 0) lines.push(`    sub rsp, ${f.stackBytes}`);

      const fnScope = findFuncScope(scopes, fnName);
      if (fnScope) {
        let ireg = 0, freg = 0, stackOff = 16;
        for (const e of fnScope.entries) {
          if (e.kind !== "param") continue;
          const vs = f.slots.get(e.tacName);
          if (!vs) continue;
          if (e.type === "float") {
            if (freg < 8) {
              lines.push(`    movsd [rbp - ${vs.rbpOffset}], xmm${freg++}    ; param ${e.name}`);
            } else {
              lines.push(`    movsd xmm0, [rbp + ${stackOff}]`, `    movsd [rbp - ${vs.rbpOffset}], xmm0    ; param ${e.name}`);
              stackOff += 8;
            }
          } else {
            if (ireg < 6) {
              lines.push(`    mov [rbp - ${vs.rbpOffset}], ${INT_REGS[ireg++]}    ; param ${e.name}`);
            } else {
              lines.push(`    mov rax, [rbp + ${stackOff}]`, `    mov [rbp - ${vs.rbpOffset}], rax    ; param ${e.name}`);
              stackOff += 8;
            }
          }
        }
      }

      emitBody(f, bodyWithGlobals);
      lines.push("    mov rsp, rbp", "    pop rbp", "    ret", "");
      i = j;
    }
  }

  return lines;
}
