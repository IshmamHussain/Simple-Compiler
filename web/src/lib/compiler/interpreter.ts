import { ExecutionResult, SourceLanguage } from "@/lib/types";
import { AstNode } from "./parser";

type RuntimeVal = number | boolean | string | RuntimeVal[];

class ReturnSignal {
  constructor(public value: RuntimeVal | undefined) {}
}

class Env {
  private vars = new Map<string, RuntimeVal>();
  constructor(public parent: Env | null = null) {}

  define(name: string, val: RuntimeVal) {
    this.vars.set(name, val);
  }
  get(name: string): RuntimeVal {
    if (this.vars.has(name)) return this.vars.get(name)!;
    if (this.parent) return this.parent.get(name);
    return 0;
  }
  set(name: string, val: RuntimeVal) {
    if (this.vars.has(name)) {
      this.vars.set(name, val);
      return;
    }
    if (this.parent) {
      this.parent.set(name, val);
      return;
    }
    this.vars.set(name, val);
  }
}

export function interpretAst(
  root: AstNode,
  stdinText: string,
  language: SourceLanguage
): ExecutionResult {
  if (language === "minicc") {
    return {
      status: "skipped",
      stdout: "",
      stderr: "MiniC stops at TAC / x86-64 code generation.",
      exitCode: null,
    };
  }

  const start = performance.now();
  const tokens = stdinText.trim() ? stdinText.trim().split(/\s+/) : [];
  let tokenIdx = 0;
  let stdout = "";
  let steps = 0;
  const MAX_STEPS = 100_000;

  const functions = new Map<string, AstNode>();
  const globalEnv = new Env();

  const tick = () => {
    if (++steps > MAX_STEPS) {
      throw new Error("Execution timed out (loop limit exceeded).");
    }
  };

  const readToken = (): string => (tokenIdx < tokens.length ? tokens[tokenIdx++] : "0");

  const defaultForType = (t: string): RuntimeVal => {
    if (t === "bool") return false;
    if (t === "String") return "";
    return 0;
  };

  const collectDecls = (node: AstNode) => {
    if (node.kind === "FuncDecl" && node.name) {
      functions.set(node.name, node);
      return;
    }
    if (node.kind === "ClassDecl" || node.kind === "Program") {
      node.children.forEach(collectDecls);
    }
  };
  collectDecls(root);

  const evalExpr = (n: AstNode, env: Env): RuntimeVal => {
    tick();
    switch (n.kind) {
      case "IntLit":
        return n.intVal ?? 0;
      case "FloatLit":
        return n.floatVal ?? 0;
      case "BoolLit":
        return Boolean(n.intVal);
      case "CharLit":
        return String.fromCharCode(n.intVal ?? 0);
      case "StringLit":
        return n.strVal ?? "";
      case "VarNode":
        return env.get(n.name ?? "");
      case "ArrayAccess": {
        const arr = env.get(n.name ?? "");
        const idx = Math.trunc(Number(evalExpr(n.children[0], env)));
        if (!Array.isArray(arr)) return 0;
        if (idx < 0 || idx >= arr.length) {
          throw new Error(`Runtime error: array index ${idx} out of bounds for '${n.name}'`);
        }
        return arr[idx];
      }
      case "NewObj":
        return n.name ?? "Object";
      case "MethodCall": {
        const [, method] = (n.name ?? "").split(".");
        const raw = readToken();
        if (method === "nextInt") return parseInt(raw, 10) || 0;
        if (method === "nextDouble" || method === "nextFloat") return parseFloat(raw) || 0;
        if (method === "nextBoolean") return raw === "true" || raw === "1";
        return raw;
      }
      case "CallNode": {
        const fn = functions.get(n.name ?? "");
        if (!fn) return 0;
        return invokeFunc(fn, n.children.map((c) => evalExpr(c, env)));
      }
      case "UnaryOp": {
        if (n.op === "&") return 0;
        const v = evalExpr(n.children[0], env);
        if (n.op === "-") return -Number(v);
        if (n.op === "!") return !Boolean(v);
        return v;
      }
      case "BinaryOp": {
        if (n.op === "&&") return Boolean(evalExpr(n.children[0], env)) && Boolean(evalExpr(n.children[1], env));
        if (n.op === "||") return Boolean(evalExpr(n.children[0], env)) || Boolean(evalExpr(n.children[1], env));
        const l = evalExpr(n.children[0], env);
        const r = evalExpr(n.children[1], env);
        switch (n.op) {
          case "+":
            return typeof l === "string" || typeof r === "string" ? String(l) + String(r) : Number(l) + Number(r);
          case "-":
            return Number(l) - Number(r);
          case "*":
            return Number(l) * Number(r);
          case "/": {
            if (Number(r) === 0) throw new Error("Runtime error: division by zero");
            const intDiv =
              n.children[0].type !== "float" &&
              n.children[1].type !== "float" &&
              Number.isInteger(l) &&
              Number.isInteger(r);
            return intDiv ? Math.trunc(Number(l) / Number(r)) : Number(l) / Number(r);
          }
          case "%":
            if (Number(r) === 0) throw new Error("Runtime error: modulo by zero");
            return Number(l) % Number(r);
          case "<":
            return Number(l) < Number(r);
          case ">":
            return Number(l) > Number(r);
          case "<=":
            return Number(l) <= Number(r);
          case ">=":
            return Number(l) >= Number(r);
          case "==":
            return l === r;
          case "!=":
            return l !== r;
          default:
            return 0;
        }
      }
      default:
        return 0;
    }
  };

  const formatPrintf = (args: RuntimeVal[]): string => {
    if (args.length === 0) return "";
    const fmt = String(args[0]);
    let idx = 1;
    return fmt.replace(
      /%(%|([-+ 0]*)(\d+)?(?:\.(\d+))?(?:hh|h|ll|l|z)?([diufFeEgGxXosc]))/g,
      (full, body, flags = "", widthStr, precStr, spec) => {
        if (body === "%") return "%";
        const val = idx < args.length ? args[idx++] : 0;
        const prec = precStr !== undefined ? parseInt(precStr, 10) : undefined;
        const width = widthStr !== undefined ? parseInt(widthStr, 10) : 0;
        const leftAlign = flags.includes("-");
        const zeroPad = flags.includes("0") && !leftAlign;

        let out = "";
        switch (spec) {
          case "d":
          case "i":
          case "u":
            out = String(Math.trunc(Number(val)));
            break;
          case "f":
          case "F":
            out = Number(val).toFixed(prec ?? 6);
            break;
          case "e":
          case "E": {
            const s = Number(val).toExponential(prec ?? 6);
            out = spec === "E" ? s.toUpperCase() : s;
            break;
          }
          case "g":
          case "G": {
            const num = Number(val);
            const s = prec !== undefined ? num.toPrecision(Math.max(1, prec)) : String(num);
            out = spec === "G" ? s.toUpperCase() : s;
            break;
          }
          case "x":
          case "X": {
            const s = (Math.trunc(Number(val)) >>> 0).toString(16);
            out = spec === "X" ? s.toUpperCase() : s;
            break;
          }
          case "o":
            out = (Math.trunc(Number(val)) >>> 0).toString(8);
            break;
          case "s":
            out = prec !== undefined ? String(val).slice(0, prec) : String(val);
            break;
          case "c":
            out = typeof val === "number" ? String.fromCharCode(val) : String(val).charAt(0);
            break;
          default:
            return full;
        }

        if (width > out.length) {
          const padLen = width - out.length;
          if (zeroPad && out.startsWith("-")) {
            out = "-" + "0".repeat(padLen) + out.slice(1);
          } else {
            const pad = (zeroPad ? "0" : " ").repeat(padLen);
            out = leftAlign ? out + pad : pad + out;
          }
        }
        return out;
      }
    );
  };

  const execStmt = (n: AstNode, env: Env) => {
    tick();
    switch (n.kind) {
      case "Block": {
        const inner = new Env(env);
        for (const s of n.children) execStmt(s, inner);
        break;
      }
      case "DeclNode": {
        const val = n.children[0] ? evalExpr(n.children[0], env) : defaultForType(n.type);
        env.define(n.name ?? "", val);
        break;
      }
      case "ArrayDecl": {
        const size = n.arraySize ?? n.children.length;
        const arr: RuntimeVal[] = new Array(size).fill(defaultForType(n.type));
        n.children.forEach((el, idx) => {
          if (idx < arr.length) arr[idx] = evalExpr(el, env);
        });
        env.define(n.name ?? "", arr);
        break;
      }
      case "AssignNode":
        env.set(n.name ?? "", evalExpr(n.children[0], env));
        break;
      case "ArrayAssign": {
        const arr = env.get(n.name ?? "");
        const idx = Math.trunc(Number(evalExpr(n.children[0], env)));
        const val = evalExpr(n.children[1], env);
        if (!Array.isArray(arr)) {
          throw new Error(`Runtime error: '${n.name}' is not an array`);
        }
        if (idx < 0 || idx >= arr.length) {
          throw new Error(`Runtime error: array index ${idx} out of bounds for '${n.name}'`);
        }
        arr[idx] = val;
        break;
      }
      case "IncDecNode": {
        const cur = Number(env.get(n.name ?? ""));
        env.set(n.name ?? "", cur + (n.isInc ? 1 : -1));
        break;
      }
      case "IfNode":
        if (evalExpr(n.children[0], env)) execStmt(n.children[1], env);
        else if (n.children[2]) execStmt(n.children[2], env);
        break;
      case "WhileNode":
        while (evalExpr(n.children[0], env)) {
          execStmt(n.children[1], env);
        }
        break;
      case "ForNode": {
        const slots = (n as AstNode & { forSlots?: [AstNode | null, AstNode | null, AstNode | null, AstNode] })
          .forSlots;
        if (slots) {
          const forEnv = new Env(env);
          if (slots[0]) execStmt(slots[0], forEnv);
          while (!slots[1] || evalExpr(slots[1], forEnv)) {
            execStmt(slots[3], forEnv);
            if (slots[2]) execStmt(slots[2], forEnv);
          }
        }
        break;
      }
      case "ReturnNode":
        throw new ReturnSignal(n.children[0] ? evalExpr(n.children[0], env) : undefined);
      case "PrintNode": {
        const formatVal = (node: AstNode, val: RuntimeVal): string => {
          if (
            language === "java" &&
            node.type === "float" &&
            typeof val === "number" &&
            Number.isFinite(val) &&
            Number.isInteger(val)
          ) {
            return val.toFixed(1);
          }
          return String(val);
        };
        const vals = n.children.map((c) => evalExpr(c, env));
        if (n.printStyle === "printf") {
          stdout += formatPrintf(vals);
        } else if (n.printStyle === "cout") {
          stdout += n.children.map((c, i) => formatVal(c, vals[i])).join("");
        } else {
          stdout +=
            n.children.map((c, i) => formatVal(c, vals[i])).join(" ") +
            (n.printNewline ? "\n" : "");
        }
        break;
      }
      case "InputNode":
        for (const t of n.children) {
          if (t.kind === "UnaryOp" && t.children[0]?.kind === "VarNode") {
            const raw = readToken();
            const num = raw.includes(".") ? parseFloat(raw) : parseInt(raw, 10);
            env.set(t.children[0].name ?? "", Number.isNaN(num) ? raw : num);
          } else if (t.kind === "VarNode") {
            const raw = readToken();
            const num = raw.includes(".") ? parseFloat(raw) : parseInt(raw, 10);
            env.set(t.name ?? "", Number.isNaN(num) ? raw : num);
          }
        }
        break;
      case "ExprStmt":
        if (n.children[0]) evalExpr(n.children[0], env);
        break;
    }
  };

  const invokeFunc = (fnNode: AstNode, args: RuntimeVal[]): RuntimeVal => {
    const fnEnv = new Env(globalEnv);
    const params = fnNode.children.filter((c) => c.kind === "Param");
    const body = fnNode.children.find((c) => c.kind === "Block");
    params.forEach((p, idx) => fnEnv.define(p.name ?? "", args[idx] ?? 0));
    try {
      if (body) {
        for (const s of body.children) execStmt(s, fnEnv);
      }
    } catch (sig) {
      if (sig instanceof ReturnSignal) return sig.value ?? 0;
      throw sig;
    }
    return 0;
  };

  try {
    const mainFn = functions.get("main");
    if (mainFn) {
      invokeFunc(mainFn, []);
    } else {
      for (const s of root.children) {
        if (!["FuncDecl", "ClassDecl", "Using", "Import"].includes(s.kind)) {
          execStmt(s, globalEnv);
        }
      }
    }
    return {
      status: "ok",
      stdout,
      stderr: "",
      exitCode: 0,
      execMs: Math.round((performance.now() - start) * 10) / 10,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Runtime error";
    const isTimeout = msg.toLowerCase().includes("timed out");
    return {
      status: isTimeout ? "timeout" : "runtime_error",
      stdout,
      stderr: msg,
      exitCode: 1,
      execMs: Math.round((performance.now() - start) * 10) / 10,
    };
  }
}
