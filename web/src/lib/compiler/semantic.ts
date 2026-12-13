import { DiagnosticItem, SymbolItem } from "@/lib/types";
import { AstNode, DataType } from "./parser";

export interface ScopeEntry {
  name: string;
  tacName: string;
  kind: string;
  type: DataType;
  arraySize?: number;
  isArrayParam?: boolean;
  scope: string;
  depth: number;
  line: number;
  paramTypes?: DataType[];
}

export interface Scope {
  id: number;
  label: string;
  depth: number;
  parent: Scope | null;
  entries: ScopeEntry[];
}

const isNum = (t: DataType) => t === "int" || t === "float";
const canAssign = (dst: DataType, src: DataType) =>
  dst === "<error>" || src === "<error>" || dst === src || (dst === "float" && src === "int");

export function runSemanticAnalysis(root: AstNode): {
  errors: DiagnosticItem[];
  symbolTable: SymbolItem[];
  scopes: Scope[];
} {
  const errors: DiagnosticItem[] = [];
  const allScopes: Scope[] = [];
  let nextScopeId = 1;
  let current: Scope = { id: 0, label: "global", depth: 0, parent: null, entries: [] };
  allScopes.push(current);

  let currentFuncRet: DataType = "void";
  let inFunction = false;

  const enterScope = (label: string) => {
    const s: Scope = {
      id: nextScopeId,
      label: `${label}#${nextScopeId}`,
      depth: current.depth + 1,
      parent: current,
      entries: [],
    };
    nextScopeId++;
    current = s;
    allScopes.push(s);
  };

  const exitScope = () => {
    if (current.parent) current = current.parent;
  };

  const lookupCurrent = (name: string) => current.entries.find((e) => e.name === name);

  const lookup = (name: string): ScopeEntry | undefined => {
    for (let s: Scope | null = current; s; s = s.parent) {
      const found = s.entries.find((e) => e.name === name);
      if (found) return found;
    }
    return undefined;
  };

  const lookupAny = (name: string): ScopeEntry | undefined => {
    for (const s of allScopes) {
      const found = s.entries.find((e) => e.name === name);
      if (found) return found;
    }
    return undefined;
  };

  const usedTacNames = new Set<string>();
  const isReservedTemp = (s: string) => /^t\d+$/.test(s);

  const makeUniqueTacName = (name: string, kind: string): string => {
    if (kind === "func" || kind === "class") return name;
    if (!isReservedTemp(name) && !usedTacNames.has(name)) {
      usedTacNames.add(name);
      return name;
    }
    for (let suffix = 1; ; suffix++) {
      const candidate = `${name}_${suffix}`;
      if (!isReservedTemp(candidate) && !usedTacNames.has(candidate)) {
        usedTacNames.add(candidate);
        return candidate;
      }
    }
  };

  const insert = (entry: Omit<ScopeEntry, "scope" | "depth" | "tacName">): ScopeEntry | null => {
    if (lookupCurrent(entry.name)) return null;
    const created: ScopeEntry = {
      ...entry,
      tacName: makeUniqueTacName(entry.name, entry.kind),
      scope: current.label,
      depth: current.depth,
    };
    current.entries.push(created);
    return created;
  };

  const reportMissing = (name: string, line: number, ctx: string) => {
    const closed = lookupAny(name);
    if (closed) {
      errors.push({
        line,
        message: `Scope violation: '${name}' used outside scope '${closed.scope}' (declared line ${closed.line})`,
      });
    } else {
      errors.push({ line, message: `Undeclared variable '${name}' ${ctx}` });
    }
  };

  const checkExpr = (n: AstNode): DataType => {
    switch (n.kind) {
      case "IntLit":    return (n.type = "int");
      case "FloatLit":  return (n.type = "float");
      case "BoolLit":   return (n.type = "bool");
      case "CharLit":   return (n.type = "char");
      case "StringLit": return (n.type = "String");

      case "VarNode": {
        const name = n.name ?? n.label;
        if (name === "System.in") return (n.type = "object");
        const found = lookup(name);
        if (!found) {
          reportMissing(name, n.line, "used before declaration");
          return (n.type = "<error>");
        }
        n.tacName = found.tacName;
        return (n.type = found.type);
      }

      case "ArrayAccess": {
        const name = n.name ?? "";
        const idxT = checkExpr(n.children[0]);
        if (idxT !== "<error>" && idxT !== "int") {
          errors.push({ line: n.line, message: `Array index for '${name}' must be 'int', got '${idxT}'` });
        }
        const found = lookup(name);
        if (!found) {
          reportMissing(name, n.line, "in array access");
          return (n.type = "<error>");
        }
        n.tacName = found.tacName;
        return (n.type = found.type);
      }

      case "CallNode": {
        const fnName = n.name ?? "";
        const fn = lookup(fnName);
        n.children.forEach((arg, idx) => {
          const at = checkExpr(arg);
          if (fn?.kind === "func" && fn.paramTypes && idx < fn.paramTypes.length) {
            if (!canAssign(fn.paramTypes[idx], at)) {
              errors.push({
                line: n.line,
                message: `Argument ${idx + 1} of '${fn.name}()' expects '${fn.paramTypes[idx]}', got '${at}'`,
              });
            }
          }
        });
        if (!fn || fn.kind !== "func") {
          errors.push({ line: n.line, message: `Call to undeclared function '${fnName}'` });
          return (n.type = "<error>");
        }
        if (fn.paramTypes && n.children.length !== fn.paramTypes.length) {
          errors.push({
            line: n.line,
            message: `Function '${fn.name}()' expects ${fn.paramTypes.length} arg(s), got ${n.children.length}`,
          });
        }
        return (n.type = fn.type);
      }

      case "MethodCall": {
        const [obj, method] = (n.name ?? "").split(".");
        if (!lookup(obj)) {
          errors.push({ line: n.line, message: `Undeclared object '${obj}'` });
          return (n.type = "<error>");
        }
        n.children.forEach(checkExpr);
        if (method === "nextDouble" || method === "nextFloat") return (n.type = "float");
        if (method === "nextBoolean") return (n.type = "bool");
        if (method === "next" || method === "nextLine") return (n.type = "String");
        return (n.type = "int");
      }

      case "NewObj":
        n.children.forEach(checkExpr);
        return (n.type = "object");

      case "UnaryOp": {
        const t = checkExpr(n.children[0]);
        if (t === "<error>") return (n.type = "<error>");
        if (n.op === "&") return (n.type = "int");
        if (n.op === "-") {
          if (!isNum(t)) {
            errors.push({ line: n.line, message: `Unary '-' requires numeric operand, got '${t}'` });
            return (n.type = "<error>");
          }
          return (n.type = t);
        }
        if (t !== "bool") {
          errors.push({ line: n.line, message: `Logical '!' requires 'bool', got '${t}'` });
          return (n.type = "<error>");
        }
        return (n.type = "bool");
      }

      case "BinaryOp": {
        const lt = checkExpr(n.children[0]);
        const rt = checkExpr(n.children[1]);
        const op = n.op ?? "";
        if (lt === "<error>" || rt === "<error>") return (n.type = "<error>");

        if (op === "+" && (lt === "String" || rt === "String")) return (n.type = "String");
        if (["+", "-", "*", "/"].includes(op)) {
          if (!isNum(lt) || !isNum(rt)) {
            errors.push({ line: n.line, message: `Arithmetic '${op}' invalid for '${lt}' and '${rt}'` });
            return (n.type = "<error>");
          }
          return (n.type = lt === "float" || rt === "float" ? "float" : "int");
        }
        if (op === "%") {
          if (lt !== "int" || rt !== "int") {
            errors.push({ line: n.line, message: `Modulo '%' requires 'int' operands, got '${lt}' and '${rt}'` });
            return (n.type = "<error>");
          }
          return (n.type = "int");
        }
        if (["<", ">", "<=", ">="].includes(op)) {
          if (!isNum(lt) || !isNum(rt)) {
            errors.push({ line: n.line, message: `Relational '${op}' requires numeric operands, got '${lt}' and '${rt}'` });
            return (n.type = "<error>");
          }
          return (n.type = "bool");
        }
        if (op === "==" || op === "!=") {
          if (!((isNum(lt) && isNum(rt)) || lt === rt)) {
            errors.push({ line: n.line, message: `Type mismatch comparing '${lt}' and '${rt}'` });
            return (n.type = "<error>");
          }
          return (n.type = "bool");
        }
        if (lt !== "bool" || rt !== "bool") {
          errors.push({ line: n.line, message: `Logical '${op}' requires 'bool' operands, got '${lt}' and '${rt}'` });
          return (n.type = "<error>");
        }
        return (n.type = "bool");
      }

      default:
        return "<error>";
    }
  };

  const checkBranch = (b: AstNode | undefined, label: string) => {
    if (!b) return;
    if (b.kind === "Block") {
      checkStmt(b);
    } else {
      enterScope(label);
      checkStmt(b);
      exitScope();
    }
  };

  const checkStmt = (n: AstNode) => {
    switch (n.kind) {
      case "Program":
        n.children.forEach(checkStmt);
        break;

      case "Block":
        enterScope("block");
        n.children.forEach(checkStmt);
        exitScope();
        break;

      case "ClassDecl":
        if (!insert({ name: n.name ?? "", kind: "class", type: "void", line: n.line })) {
          errors.push({ line: n.line, message: `Redeclaration of class '${n.name}'` });
        }
        enterScope(n.name ?? "class");
        n.children.forEach(checkStmt);
        exitScope();
        break;

      case "FuncDecl": {
        const params = n.children.filter((c) => c.kind === "Param");
        const body = n.children.find((c) => c.kind === "Block");
        const ptypes = params.map((p) => p.type);
        if (
          !insert({
            name: n.name ?? "",
            kind: "func",
            type: n.type,
            line: n.line,
            paramTypes: ptypes,
          })
        ) {
          errors.push({ line: n.line, message: `Redeclaration of function '${n.name}'` });
        }
        const prevRet = currentFuncRet;
        const prevInFn = inFunction;
        currentFuncRet = n.type;
        inFunction = true;
        enterScope(n.name ?? "fn");
        for (const p of params) {
          const pe = insert({
            name: p.name ?? "",
            kind: "param",
            type: p.type,
            isArrayParam: !!p.isArray,
            line: p.line,
          });
          if (!pe) {
            errors.push({ line: p.line, message: `Duplicate parameter '${p.name}'` });
          } else {
            p.tacName = pe.tacName;
          }
        }
        if (body) body.children.forEach(checkStmt);
        exitScope();
        currentFuncRet = prevRet;
        inFunction = prevInFn;
        break;
      }

      case "DeclNode": {
        const ex = lookupCurrent(n.name ?? "");
        if (ex) {
          errors.push({
            line: n.line,
            message: `Redeclaration of '${n.name}' in '${ex.scope}' (first at line ${ex.line})`,
          });
        } else {
          const created = insert({ name: n.name ?? "", kind: "var", type: n.type, line: n.line });
          if (created) n.tacName = created.tacName;
        }
        if (n.children[0]) {
          const initT = checkExpr(n.children[0]);
          if (!canAssign(n.type, initT)) {
            errors.push({
              line: n.line,
              message: `Type mismatch: cannot initialize '${n.type} ${n.name}' with '${initT}'`,
            });
          }
        }
        break;
      }

      case "ArrayDecl": {
        if ((n.arraySize ?? 0) <= 0) {
          errors.push({ line: n.line, message: `Array '${n.name}' size must be positive` });
        }
        const ae = insert({
          name: n.name ?? "",
          kind: "array",
          type: n.type,
          arraySize: n.arraySize,
          line: n.line,
        });
        if (!ae) {
          errors.push({ line: n.line, message: `Redeclaration of array '${n.name}'` });
        } else {
          n.tacName = ae.tacName;
        }
        for (const el of n.children) {
          const et = checkExpr(el);
          if (!canAssign(n.type, et)) {
            errors.push({ line: n.line, message: `Array '${n.name}' initializer expects '${n.type}', got '${et}'` });
          }
        }
        break;
      }

      case "ArrayAssign": {
        const target = lookup(n.name ?? "");
        const idxT = checkExpr(n.children[0]);
        const rhs = checkExpr(n.children[1]);
        if (idxT !== "<error>" && idxT !== "int") {
          errors.push({ line: n.line, message: `Array index for '${n.name}' must be 'int', got '${idxT}'` });
        }
        if (!target) {
          reportMissing(n.name ?? "", n.line, "in array assignment");
        } else {
          n.tacName = target.tacName;
          if (!canAssign(target.type, rhs)) {
            errors.push({
              line: n.line,
              message: `Invalid array assignment: cannot assign '${rhs}' to '${n.name}' (${target.type})`,
            });
          }
        }
        break;
      }

      case "AssignNode": {
        const target = lookup(n.name ?? "");
        const rhs = checkExpr(n.children[0]);
        if (!target) {
          reportMissing(n.name ?? "", n.line, "in assignment");
        } else {
          n.tacName = target.tacName;
          if (!canAssign(target.type, rhs)) {
            errors.push({
              line: n.line,
              message: `Invalid assignment: cannot assign '${rhs}' to '${n.name}' (${target.type})`,
            });
          }
        }
        break;
      }

      case "IncDecNode": {
        const target = lookup(n.name ?? "");
        if (!target) reportMissing(n.name ?? "", n.line, "in ++/--");
        else {
          n.tacName = target.tacName;
          if (!isNum(target.type)) {
            errors.push({ line: n.line, message: "++/-- requires numeric variable" });
          }
        }
        break;
      }

      case "IfNode": {
        const ct = checkExpr(n.children[0]);
        if (ct !== "<error>" && ct !== "bool") {
          errors.push({ line: n.line, message: `Type mismatch: 'if' condition must be 'bool', got '${ct}'` });
        }
        checkBranch(n.children[1], "if_then");
        checkBranch(n.children[2], "if_else");
        break;
      }

      case "WhileNode": {
        const ct = checkExpr(n.children[0]);
        if (ct !== "<error>" && ct !== "bool") {
          errors.push({ line: n.line, message: `Type mismatch: 'while' condition must be 'bool', got '${ct}'` });
        }
        checkBranch(n.children[1], "while");
        break;
      }

      case "ForNode": {
        const slots = (n as AstNode & { forSlots?: [AstNode | null, AstNode | null, AstNode | null, AstNode] })
          .forSlots;
        enterScope("for");
        if (slots) {
          if (slots[0]) checkStmt(slots[0]);
          if (slots[1]) {
            const ct = checkExpr(slots[1]);
            if (ct !== "<error>" && ct !== "bool") {
              errors.push({ line: n.line, message: `Type mismatch: 'for' condition must be 'bool', got '${ct}'` });
            }
          }
          if (slots[2]) checkStmt(slots[2]);
          if (slots[3].kind === "Block") slots[3].children.forEach(checkStmt);
          else checkStmt(slots[3]);
        }
        exitScope();
        break;
      }

      case "ReturnNode":
        if (!inFunction) {
          errors.push({ line: n.line, message: "'return' outside of function" });
        } else if (n.children[0]) {
          const rt = checkExpr(n.children[0]);
          if (currentFuncRet === "void" || !canAssign(currentFuncRet, rt)) {
            errors.push({
              line: n.line,
              message: `Return type mismatch: expected '${currentFuncRet}', got '${rt}'`,
            });
          }
        } else if (currentFuncRet !== "void") {
          errors.push({ line: n.line, message: `Missing return value for '${currentFuncRet}' function` });
        }
        break;

      case "PrintNode":
      case "InputNode":
        n.children.forEach(checkExpr);
        break;

      case "ExprStmt":
        if (n.children[0]) checkExpr(n.children[0]);
        break;
    }
  };

  checkStmt(root);

  const symbolTable: SymbolItem[] = [];
  for (const s of allScopes) {
    for (const e of s.entries) {
      symbolTable.push({
        name: e.name,
        kind: e.kind,
        type: e.type,
        scope: e.scope,
        depth: e.depth,
        line: e.line,
      });
    }
  }

  return { errors, symbolTable, scopes: allScopes };
}
