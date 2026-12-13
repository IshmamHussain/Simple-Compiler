import { TACInstr } from "./tac";

const isInt = (s?: string) => !!s && /^-?\d+$/.test(s);
const isNum = (s?: string) => !!s && /^-?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(s);
const isTemp = (s?: string) => !!s && /^t\d+$/.test(s);

function operandUsesName(op: string | undefined, name: string): boolean {
  if (!op) return false;
  if (op === name) return true;
  const lb = op.indexOf("[");
  const rb = op.lastIndexOf("]");
  if (lb > 0 && rb > lb + 1 && op.slice(lb + 1, rb) === name) return true;
  return false;
}

export function optimizeTac(raw: TACInstr[]): {
  optimized: TACInstr[];
  passes: string[];
  beforeCount: number;
  afterCount: number;
  reductionPct: number;
} {
  const passes: string[] = [];
  let list: TACInstr[] = raw.map((i) => ({ ...i }));

  const countUses = (name: string) => {
    let uses = 0;
    for (const ins of list) {
      if (ins.kind === "call") continue;
      if (operandUsesName(ins.arg1, name)) uses++;
      if (operandUsesName(ins.arg2, name)) uses++;
      if (ins.res && ins.res.includes("[") && operandUsesName(ins.res, name)) uses++;
    }
    return uses;
  };

  for (let iter = 0; iter < 6; iter++) {
    let changed = 0;

    /* Pass 1: Constant folding & algebraic identities */
    for (const ins of list) {
      if (ins.kind === "unary" && ins.op === "-" && isInt(ins.arg1)) {
        const v = String(-parseInt(ins.arg1!, 10));
        passes.push(`Constant folding: ${ins.res} = -${ins.arg1} -> ${v}`);
        ins.kind = "assign";
        ins.arg1 = v;
        delete ins.op;
        changed++;
      } else if (
        ins.kind === "binary" &&
        (ins.type === "float" || ins.arg1?.includes(".") || ins.arg2?.includes(".")) &&
        isNum(ins.arg1) &&
        isNum(ins.arg2)
      ) {
        const a = parseFloat(ins.arg1!);
        const b = parseFloat(ins.arg2!);
        let val: string | null = null;
        if (ins.op === "+") val = String(a + b);
        else if (ins.op === "-") val = String(a - b);
        else if (ins.op === "*") val = String(a * b);
        else if (ins.op === "/" && b !== 0) val = String(a / b);
        else if (ins.op === "<") val = String(a < b);
        else if (ins.op === ">") val = String(a > b);
        else if (ins.op === "<=") val = String(a <= b);
        else if (ins.op === ">=") val = String(a >= b);
        else if (ins.op === "==") val = String(a === b);
        else if (ins.op === "!=") val = String(a !== b);

        if (val !== null) {
          passes.push(`Constant folding: ${ins.res} = ${ins.arg1} ${ins.op} ${ins.arg2} -> ${val}`);
          ins.kind = "assign";
          ins.arg1 = val;
          delete ins.op;
          delete ins.arg2;
          changed++;
        }
      } else if (ins.kind === "binary" && ins.type !== "float" && isInt(ins.arg1) && isInt(ins.arg2)) {
        const a = parseInt(ins.arg1!, 10);
        const b = parseInt(ins.arg2!, 10);
        let val: string | null = null;
        if (ins.op === "+") val = String(a + b);
        else if (ins.op === "-") val = String(a - b);
        else if (ins.op === "*") val = String(a * b);
        else if (ins.op === "/" && b !== 0) val = String(Math.trunc(a / b));
        else if (ins.op === "%" && b !== 0) val = String(a % b);
        else if (ins.op === "<") val = String(a < b);
        else if (ins.op === ">") val = String(a > b);
        else if (ins.op === "<=") val = String(a <= b);
        else if (ins.op === ">=") val = String(a >= b);
        else if (ins.op === "==") val = String(a === b);
        else if (ins.op === "!=") val = String(a !== b);

        if (val !== null) {
          passes.push(`Constant folding: ${ins.res} = ${ins.arg1} ${ins.op} ${ins.arg2} -> ${val}`);
          ins.kind = "assign";
          ins.arg1 = val;
          delete ins.op;
          delete ins.arg2;
          changed++;
        }
      } else if (ins.kind === "binary") {
        if (
          (ins.op === "+" && ins.arg2 === "0") ||
          (ins.op === "-" && ins.arg2 === "0") ||
          (ins.op === "*" && ins.arg2 === "1") ||
          (ins.op === "/" && ins.arg2 === "1")
        ) {
          passes.push(`Algebraic simplification: ${ins.res} = ${ins.arg1} ${ins.op} ${ins.arg2} -> ${ins.arg1}`);
          ins.kind = "assign";
          delete ins.op;
          delete ins.arg2;
          changed++;
        } else if ((ins.op === "+" && ins.arg1 === "0") || (ins.op === "*" && ins.arg1 === "1")) {
          passes.push(`Algebraic simplification: ${ins.res} = ${ins.arg1} ${ins.op} ${ins.arg2} -> ${ins.arg2}`);
          ins.kind = "assign";
          ins.arg1 = ins.arg2;
          delete ins.op;
          delete ins.arg2;
          changed++;
        } else if (ins.op === "*" && (ins.arg1 === "0" || ins.arg2 === "0")) {
          passes.push(`Algebraic simplification: ${ins.res} = ${ins.arg1} * ${ins.arg2} -> 0`);
          ins.kind = "assign";
          ins.arg1 = "0";
          delete ins.op;
          delete ins.arg2;
          changed++;
        }
      }
    }

    /* Pass 2: Copy propagation */
    for (let i = 0; i < list.length - 1; i++) {
      const ins = list[i];
      const nxt = list[i + 1];
      if (ins.kind === "assign" && isTemp(ins.res) && countUses(ins.res!) === 1 && nxt.kind !== "call") {
        if (nxt.arg1 === ins.res) {
          nxt.arg1 = ins.arg1;
          passes.push(`Copy propagation: replaced '${ins.res}' with ${ins.arg1}`);
          changed++;
        } else if (nxt.arg2 === ins.res) {
          nxt.arg2 = ins.arg1;
          passes.push(`Copy propagation: replaced '${ins.res}' with ${ins.arg1}`);
          changed++;
        }
      }
    }

    /* Pass 3: Dead code elimination */
    let unreachable = false;
    const nextList: TACInstr[] = [];
    for (const ins of list) {
      if (ins.kind === "label" || ins.kind === "funcBegin" || ins.kind === "funcEnd") {
        unreachable = false;
        nextList.push(ins);
        continue;
      }
      const deadTemp =
        (ins.kind === "assign" || ins.kind === "binary" || ins.kind === "unary") &&
        isTemp(ins.res) &&
        countUses(ins.res!) === 0;
      if (unreachable || deadTemp) {
        passes.push(`Dead code elimination: removed '${ins.res ?? "unreachable"}'`);
        changed++;
        continue;
      }
      nextList.push(ins);
      if (ins.kind === "goto" || ins.kind === "return") unreachable = true;
    }
    list = nextList;

    if (changed === 0) break;
  }

  const beforeCount = raw.length;
  const afterCount = list.length;
  const reductionPct = beforeCount > 0 ? Math.trunc(((beforeCount - afterCount) * 100) / beforeCount) : 0;
  return { optimized: list, passes, beforeCount, afterCount, reductionPct };
}
