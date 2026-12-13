import { AstNode, DataType } from "./parser";

export type TACKind =
  | "assign"
  | "binary"
  | "unary"
  | "label"
  | "goto"
  | "ifFalse"
  | "print"
  | "read"
  | "param"
  | "call"
  | "return"
  | "funcBegin"
  | "funcEnd";

export interface TACInstr {
  kind: TACKind;
  type?: DataType;
  res?: string;
  arg1?: string;
  op?: string;
  arg2?: string;
}

export function generateTac(root: AstNode): {
  instrs: TACInstr[];
  tempCount: number;
} {
  const instrs: TACInstr[] = [];
  let tempCounter = 0;
  let labelCounter = 0;

  const newTemp = () => `t${++tempCounter}`;
  const newLabel = () => `L${++labelCounter}`;
  const tacVarName = (n: AstNode) => n.tacName ?? n.name ?? n.label ?? "";

  const genExpr = (n: AstNode): string => {
    switch (n.kind) {
      case "IntLit":
        return String(n.intVal ?? 0);
      case "FloatLit":
        return String(n.floatVal ?? 0);
      case "BoolLit":
        return n.intVal ? "true" : "false";
      case "CharLit": {
        const code = n.intVal ?? 0;
        if (code >= 32 && code <= 126 && code !== 39 && code !== 92) {
          return `'${String.fromCharCode(code)}'`;
        }
        return String(code);
      }
      case "StringLit":
        return n.label.startsWith('"') ? n.label : `"${n.strVal ?? ""}"`;
      case "VarNode":
        return tacVarName(n);
      case "ArrayAccess": {
        const idx = genExpr(n.children[0]);
        const t = newTemp();
        instrs.push({ kind: "assign", res: t, arg1: `${tacVarName(n)}[${idx}]` });
        return t;
      }
      case "CallNode":
      case "MethodCall": {
        const argVals = n.children.map(genExpr);
        for (const a of argVals) instrs.push({ kind: "param", arg1: a });
        const t = newTemp();
        instrs.push({
          kind: "call",
          res: t,
          arg1: n.name ?? "",
          arg2: String(argVals.length),
        });
        return t;
      }
      case "NewObj": {
        const t = newTemp();
        instrs.push({ kind: "assign", res: t, arg1: n.name ?? "Object" });
        return t;
      }
      case "UnaryOp": {
        const opnd = genExpr(n.children[0]);
        const t = newTemp();
        instrs.push({ kind: "unary", type: n.type, res: t, arg1: opnd, op: n.op ?? "-" });
        return t;
      }
      case "BinaryOp": {
        if (n.op === "&&") {
          const t = newTemp();
          const lFalse = newLabel();
          const lEnd = newLabel();
          const l = genExpr(n.children[0]);
          instrs.push({ kind: "ifFalse", res: lFalse, arg1: l });
          const r = genExpr(n.children[1]);
          instrs.push({ kind: "assign", res: t, arg1: r });
          instrs.push({ kind: "goto", res: lEnd });
          instrs.push({ kind: "label", res: lFalse });
          instrs.push({ kind: "assign", res: t, arg1: "false" });
          instrs.push({ kind: "label", res: lEnd });
          return t;
        }
        if (n.op === "||") {
          const t = newTemp();
          const lRhs = newLabel();
          const lEnd = newLabel();
          const l = genExpr(n.children[0]);
          instrs.push({ kind: "ifFalse", res: lRhs, arg1: l });
          instrs.push({ kind: "assign", res: t, arg1: "true" });
          instrs.push({ kind: "goto", res: lEnd });
          instrs.push({ kind: "label", res: lRhs });
          const r = genExpr(n.children[1]);
          instrs.push({ kind: "assign", res: t, arg1: r });
          instrs.push({ kind: "label", res: lEnd });
          return t;
        }
        const l = genExpr(n.children[0]);
        const r = genExpr(n.children[1]);
        const t = newTemp();
        instrs.push({ kind: "binary", type: n.type, res: t, arg1: l, op: n.op ?? "+", arg2: r });
        return t;
      }
      default:
        return "0";
    }
  };

  const genStmt = (n: AstNode) => {
    switch (n.kind) {
      case "Program":
      case "Block":
      case "ClassDecl":
        n.children.forEach(genStmt);
        break;
      case "FuncDecl": {
        const body = n.children.find((c) => c.kind === "Block");
        instrs.push({ kind: "funcBegin", res: n.name ?? "fn" });
        if (body) genStmt(body);
        instrs.push({ kind: "funcEnd", res: n.name ?? "fn" });
        break;
      }
      case "DeclNode":
        if (n.children[0]) {
          instrs.push({ kind: "assign", res: tacVarName(n), arg1: genExpr(n.children[0]) });
        }
        break;
      case "ArrayDecl": {
        const aname = tacVarName(n);
        n.children.forEach((el, idx) => {
          instrs.push({ kind: "assign", res: `${aname}[${idx}]`, arg1: genExpr(el) });
        });
        break;
      }
      case "AssignNode":
        instrs.push({ kind: "assign", res: tacVarName(n), arg1: genExpr(n.children[0]) });
        break;
      case "ArrayAssign": {
        const idx = genExpr(n.children[0]);
        const val = genExpr(n.children[1]);
        instrs.push({ kind: "assign", res: `${tacVarName(n)}[${idx}]`, arg1: val });
        break;
      }
      case "IncDecNode": {
        const vn = tacVarName(n);
        const t = newTemp();
        instrs.push({
          kind: "binary",
          res: t,
          arg1: vn,
          op: n.isInc ? "+" : "-",
          arg2: "1",
        });
        instrs.push({ kind: "assign", res: vn, arg1: t });
        break;
      }
      case "PrintNode":
        if (n.printStyle === "printf") {
          const argVals = n.children.map(genExpr);
          for (const a of argVals) instrs.push({ kind: "param", arg1: a });
          instrs.push({ kind: "call", arg1: "printf", arg2: String(argVals.length) });
        } else {
          n.children.forEach((e) => instrs.push({ kind: "print", type: e.type, arg1: genExpr(e) }));
        }
        break;
      case "InputNode":
        n.children.forEach((t) => {
          if (t.kind === "UnaryOp" && t.children[0]?.kind === "VarNode") {
            instrs.push({ kind: "read", arg1: tacVarName(t.children[0]) });
          } else if (t.kind === "VarNode") {
            instrs.push({ kind: "read", arg1: tacVarName(t) });
          }
        });
        break;
      case "ReturnNode":
        instrs.push({
          kind: "return",
          arg1: n.children[0] ? genExpr(n.children[0]) : undefined,
        });
        break;
      case "ExprStmt":
        if (n.children[0]) {
          const inner = n.children[0];
          if (inner.kind === "CallNode" || inner.kind === "MethodCall") {
            const argVals = inner.children.map(genExpr);
            for (const a of argVals) instrs.push({ kind: "param", arg1: a });
            instrs.push({ kind: "call", arg1: inner.name ?? "", arg2: String(argVals.length) });
          } else {
            genExpr(inner);
          }
        }
        break;
      case "IfNode": {
        const cond = genExpr(n.children[0]);
        const lblElse = newLabel();
        instrs.push({ kind: "ifFalse", res: lblElse, arg1: cond });
        genStmt(n.children[1]);
        if (n.children[2]) {
          const lblEnd = newLabel();
          instrs.push({ kind: "goto", res: lblEnd });
          instrs.push({ kind: "label", res: lblElse });
          genStmt(n.children[2]);
          instrs.push({ kind: "label", res: lblEnd });
        } else {
          instrs.push({ kind: "label", res: lblElse });
        }
        break;
      }
      case "WhileNode": {
        const lStart = newLabel();
        const lEnd = newLabel();
        instrs.push({ kind: "label", res: lStart });
        const cond = genExpr(n.children[0]);
        instrs.push({ kind: "ifFalse", res: lEnd, arg1: cond });
        genStmt(n.children[1]);
        instrs.push({ kind: "goto", res: lStart });
        instrs.push({ kind: "label", res: lEnd });
        break;
      }
      case "ForNode": {
        const slots = (n as AstNode & { forSlots?: [AstNode | null, AstNode | null, AstNode | null, AstNode] })
          .forSlots;
        if (slots) {
          if (slots[0]) genStmt(slots[0]);
          const lStart = newLabel();
          const lEnd = newLabel();
          instrs.push({ kind: "label", res: lStart });
          if (slots[1]) {
            const cond = genExpr(slots[1]);
            instrs.push({ kind: "ifFalse", res: lEnd, arg1: cond });
          }
          genStmt(slots[3]);
          if (slots[2]) genStmt(slots[2]);
          instrs.push({ kind: "goto", res: lStart });
          instrs.push({ kind: "label", res: lEnd });
        }
        break;
      }
    }
  };

  genStmt(root);
  return { instrs, tempCount: tempCounter };
}

export function formatTacInstr(ins: TACInstr): string {
  switch (ins.kind) {
    case "assign":    return `  ${ins.res} = ${ins.arg1}`;
    case "binary":    return `  ${ins.res} = ${ins.arg1} ${ins.op} ${ins.arg2}`;
    case "unary":     return `  ${ins.res} = ${ins.op}${ins.arg1}`;
    case "label":     return `${ins.res}:`;
    case "goto":      return `  goto ${ins.res}`;
    case "ifFalse":   return `  ifFalse ${ins.arg1} goto ${ins.res}`;
    case "print":     return `  print ${ins.arg1}`;
    case "read":      return `  read ${ins.arg1}`;
    case "param":     return `  param ${ins.arg1}`;
    case "call":      return ins.res ? `  ${ins.res} = call ${ins.arg1}, ${ins.arg2}` : `  call ${ins.arg1}, ${ins.arg2}`;
    case "return":    return ins.arg1 ? `  return ${ins.arg1}` : `  return`;
    case "funcBegin": return `func begin ${ins.res}:`;
    case "funcEnd":   return `func end ${ins.res}`;
  }
}
