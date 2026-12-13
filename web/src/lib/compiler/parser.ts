import { AstNodeJson, DiagnosticItem, TokenItem } from "@/lib/types";

export type DataType =
  | "int"
  | "float"
  | "bool"
  | "char"
  | "String"
  | "object"
  | "void"
  | "<error>"
  | "unknown";

export interface AstNode {
  kind: string;
  label: string;
  line: number;
  type: DataType;
  name?: string;
  tacName?: string;
  op?: string;
  intVal?: number;
  floatVal?: number;
  strVal?: string;
  isInc?: boolean;
  isArray?: boolean;
  arraySize?: number;
  printNewline?: boolean;
  printStyle?: "print" | "printf" | "cout" | "println";
  children: AstNode[];
}

const MODIFIERS = new Set([
  "KW_PUBLIC",
  "KW_PRIVATE",
  "KW_PROTECTED",
  "KW_STATIC",
  "KW_FINAL",
  "KW_CONST",
]);

const TYPE_MAP: Record<string, DataType> = {
  KW_INT: "int",
  KW_FLOAT: "float",
  KW_DOUBLE: "float",
  KW_BOOL: "bool",
  KW_BOOLEAN: "bool",
  KW_CHAR: "char",
  KW_STRING: "String",
  KW_SCANNER: "object",
  KW_VOID: "void",
};

function unquote(raw: string): string {
  if (raw.length < 2) return raw;
  return raw
    .slice(1, -1)
    .replace(/\\n/g, "\n")
    .replace(/\\t/g, "\t")
    .replace(/\\r/g, "\r")
    .replace(/\\0/g, "\0")
    .replace(/\\'/g, "'")
    .replace(/\\"/g, '"')
    .replace(/\\\\/g, "\\");
}

function makeNode(
  kind: string,
  label: string,
  line: number,
  extra: Partial<AstNode> = {}
): AstNode {
  return {
    kind,
    label,
    line,
    type: "unknown",
    children: [],
    ...extra,
  };
}

export function parseTokens(rawTokens: TokenItem[]): {
  ast: AstNode | null;
  errors: DiagnosticItem[];
} {
  /* Filter out PREPROC tokens just like lexer.l skips returning them to Bison */
  const tokens = rawTokens.filter((t) => t.type !== "PREPROC");
  const errors: DiagnosticItem[] = [];
  let pos = 0;

  const peek = (offset = 0): TokenItem | undefined => tokens[pos + offset];
  const atEnd = () => pos >= tokens.length;
  const lastLine = () =>
    tokens[Math.min(pos, Math.max(0, tokens.length - 1))]?.line ?? 1;

  const expect = (type: string, human: string): TokenItem | null => {
    const tok = peek();
    if (tok && tok.type === type) {
      pos++;
      return tok;
    }
    const ln = tok ? tok.line : lastLine();
    const got = tok ? tok.lexeme : "end of input";
    errors.push({ line: ln, message: `syntax error, unexpected '${got}', expecting '${human}'` });
    return null;
  };

  const syncToStmtEnd = () => {
    while (!atEnd()) {
      const t = peek()!;
      if (t.type === "DELIM_SEMI") {
        pos++;
        return;
      }
      if (t.type === "DELIM_RBRACE") return;
      pos++;
    }
  };

  const isTypeToken = (t?: TokenItem) => !!t && t.type in TYPE_MAP;

  function parseProgram(): AstNode {
    const prog = makeNode("Program", "Program", 1);
    while (!atEnd()) {
      const startPos = pos;
      const item = parseTopItem();
      if (item) prog.children.push(item);
      if (pos === startPos && !atEnd()) pos++;
    }
    return prog;
  }

  function parseTopItem(): AstNode | null {
    const t = peek();
    if (!t) return null;

    if (t.type === "KW_USING") {
      pos++;
      expect("KW_NAMESPACE", "namespace");
      const ns = peek();
      let nsName = "std";
      if (ns && (ns.type === "ID" || ns.type === "KW_STD")) {
        nsName = ns.lexeme;
        pos++;
      } else {
        errors.push({ line: t.line, message: "syntax error, expecting namespace name" });
      }
      expect("DELIM_SEMI", ";");
      return makeNode("Using", `using ${nsName}`, t.line, { name: nsName });
    }

    if (t.type === "KW_IMPORT" || t.type === "KW_PACKAGE") {
      const isImport = t.type === "KW_IMPORT";
      pos++;
      const parts: string[] = [];
      const first = peek();
      if (first && (first.type === "ID" || first.type === "KW_SCANNER")) {
        parts.push(first.lexeme);
        pos++;
      }
      while (peek()?.type === "DELIM_DOT") {
        pos++;
        const seg = peek();
        if (seg && (seg.type === "ID" || seg.type === "KW_SCANNER" || seg.type === "OP_MUL")) {
          parts.push(seg.lexeme);
          pos++;
        } else {
          break;
        }
      }
      expect("DELIM_SEMI", ";");
      const pathStr = parts.join(".");
      return makeNode("Import", `${isImport ? "import" : "package"} ${pathStr}`, t.line, {
        name: pathStr,
      });
    }

    /* Check modifiers -> class or function */
    let look = 0;
    while (peek(look) && MODIFIERS.has(peek(look)!.type)) look++;
    const afterMods = peek(look);
    if (afterMods?.type === "KW_CLASS") {
      pos += look;
      return parseClassDecl();
    }
    if (
      isTypeToken(afterMods) &&
      peek(look + 1)?.type === "ID" &&
      peek(look + 2)?.type === "DELIM_LPAREN"
    ) {
      pos += look;
      return parseFuncDecl();
    }

    return parseStmt();
  }

  function parseClassDecl(): AstNode {
    const kw = peek()!;
    pos++; // class
    const id = expect("ID", "class name");
    const name = id?.lexeme ?? "Class";
    const node = makeNode("ClassDecl", `class ${name}`, kw.line, { name });
    expect("DELIM_LBRACE", "{");
    while (!atEnd() && peek()?.type !== "DELIM_RBRACE") {
      const startPos = pos;
      let look = 0;
      while (peek(look) && MODIFIERS.has(peek(look)!.type)) look++;
      const afterMods = peek(look);
      if (
        isTypeToken(afterMods) &&
        peek(look + 1)?.type === "ID" &&
        peek(look + 2)?.type === "DELIM_LPAREN"
      ) {
        pos += look;
        node.children.push(parseFuncDecl());
      } else if (isTypeToken(afterMods)) {
        pos += look;
        const d = parseDeclStmt(true);
        if (d) node.children.push(d);
      } else {
        const cur = peek();
        if (cur) errors.push({ line: cur.line, message: `syntax error near '${cur.lexeme}'` });
        syncToStmtEnd();
      }
      if (pos === startPos && !atEnd()) pos++;
    }
    expect("DELIM_RBRACE", "}");
    return node;
  }

  function parseFuncDecl(): AstNode {
    const typeTok = peek()!;
    const retType = TYPE_MAP[typeTok.type] ?? "void";
    pos++;
    const idTok = expect("ID", "function name");
    const fnName = idTok?.lexeme ?? "fn";
    expect("DELIM_LPAREN", "(");

    const params: AstNode[] = [];
    if (peek()?.type === "KW_VOID" && peek(1)?.type === "DELIM_RPAREN") {
      pos++;
    } else if (peek()?.type !== "DELIM_RPAREN") {
      while (!atEnd()) {
        const pt = peek();
        if (!isTypeToken(pt)) {
          errors.push({ line: pt?.line ?? lastLine(), message: "syntax error in parameter list" });
          break;
        }
        const pType = TYPE_MAP[pt!.type];
        pos++;
        let isArray = false;
        if (peek()?.type === "DELIM_LBRACKET") {
          pos++;
          expect("DELIM_RBRACKET", "]");
          isArray = true;
        }
        const pid = expect("ID", "parameter name");
        if (peek()?.type === "DELIM_LBRACKET") {
          pos++;
          expect("DELIM_RBRACKET", "]");
          isArray = true;
        }
        const pName = pid?.lexeme ?? "arg";
        params.push(
          makeNode("Param", `${pType}${isArray ? "[]" : ""} ${pName}`, pt!.line, {
            name: pName,
            type: pType,
            isArray,
          })
        );
        if (peek()?.type === "DELIM_COMMA") pos++;
        else break;
      }
    }
    expect("DELIM_RPAREN", ")");
    const body = parseBlock();
    return makeNode("FuncDecl", `${retType} ${fnName}()`, body.line, {
      name: fnName,
      type: retType,
      children: [...params, body],
    });
  }

  function parseBlock(): AstNode {
    const lb = expect("DELIM_LBRACE", "{");
    const stmts: AstNode[] = [];
    while (!atEnd() && peek()?.type !== "DELIM_RBRACE") {
      const startPos = pos;
      const st = parseStmt();
      if (st) stmts.push(st);
      if (pos === startPos && !atEnd()) pos++;
    }
    const rb = expect("DELIM_RBRACE", "}");
    return makeNode("Block", "Block", rb?.line ?? lb?.line ?? lastLine(), {
      children: stmts,
    });
  }

  function parseStmt(): AstNode | null {
    const t = peek();
    if (!t) return null;

    if (t.type === "DELIM_LBRACE") return parseBlock();
    if (isTypeToken(t)) return parseDeclStmt(true);
    if (t.type === "KW_IF") return parseIf();
    if (t.type === "KW_WHILE") return parseWhile();
    if (t.type === "KW_FOR") return parseFor();
    if (t.type === "KW_RETURN") return parseReturn();
    if (
      t.type === "KW_PRINT" ||
      t.type === "KW_PRINTF" ||
      t.type === "KW_SYS_PRINTLN" ||
      t.type === "KW_SYS_PRINT" ||
      t.type === "KW_COUT" ||
      (t.type === "KW_STD" && peek(1)?.type === "OP_SCOPE" && peek(2)?.type === "KW_COUT")
    ) {
      return parsePrint();
    }
    if (
      t.type === "KW_SCANF" ||
      t.type === "KW_CIN" ||
      (t.type === "KW_STD" && peek(1)?.type === "OP_SCOPE" && peek(2)?.type === "KW_CIN")
    ) {
      return parseInput();
    }
    if (t.type === "OP_INC" || t.type === "OP_DEC") {
      const isInc = t.type === "OP_INC";
      pos++;
      const id = expect("ID", "identifier");
      expect("DELIM_SEMI", ";");
      const name = id?.lexeme ?? "";
      return makeNode("IncDecNode", `${name}${isInc ? "++" : "--"}`, t.line, {
        name,
        isInc,
      });
    }
    if (t.type === "ID") {
      if (peek(1)?.type === "DELIM_LPAREN") {
        const call = parseExpr();
        expect("DELIM_SEMI", ";");
        return makeNode("ExprStmt", "expr", t.line, { children: [call] });
      }
      return parseAssign(true);
    }

    errors.push({ line: t.line, message: `syntax error, unexpected '${t.lexeme}'` });
    syncToStmtEnd();
    return null;
  }

  function parseDeclStmt(withSemi: boolean): AstNode | null {
    const tt = peek()!;
    const dt = TYPE_MAP[tt.type] ?? "int";
    pos++;
    const id = expect("ID", "identifier");
    const name = id?.lexeme ?? "var";

    if (withSemi && peek()?.type === "DELIM_LBRACKET") {
      pos++;
      let sz = 0;
      if (peek()?.type === "INT_LIT") {
        sz = parseInt(peek()!.lexeme, 10);
        pos++;
      }
      expect("DELIM_RBRACKET", "]");
      let initElems: AstNode[] = [];
      if (peek()?.type === "OP_ASSIGN") {
        pos++;
        expect("DELIM_LBRACE", "{");
        if (peek()?.type !== "DELIM_RBRACE") {
          while (!atEnd()) {
            initElems.push(parseExpr());
            if (peek()?.type === "DELIM_COMMA") pos++;
            else break;
          }
        }
        expect("DELIM_RBRACE", "}");
        if (sz === 0) sz = initElems.length;
      }
      expect("DELIM_SEMI", ";");
      return makeNode("ArrayDecl", `${dt} ${name}[${sz}]`, tt.line, {
        name,
        type: dt,
        arraySize: sz,
        children: initElems,
      });
    }

    let init: AstNode | null = null;
    if (peek()?.type === "OP_ASSIGN") {
      pos++;
      init = parseExpr();
    }
    if (withSemi) {
      if (!expect("DELIM_SEMI", ";")) syncToStmtEnd();
    }
    return makeNode("DeclNode", `${dt} ${name}`, tt.line, {
      name,
      type: dt,
      children: init ? [init] : [],
    });
  }

  function parseAssign(withSemi: boolean): AstNode {
    const id = peek()!;
    const name = id.lexeme;
    pos++;

    if (peek()?.type === "DELIM_LBRACKET") {
      pos++;
      const idxExpr = parseExpr();
      expect("DELIM_RBRACKET", "]");
      expect("OP_ASSIGN", "=");
      const valExpr = parseExpr();
      if (withSemi && !expect("DELIM_SEMI", ";")) syncToStmtEnd();
      return makeNode("ArrayAssign", `${name}[] =`, id.line, {
        name,
        children: [idxExpr, valExpr],
      });
    }

    const op = peek();

    if (op?.type === "OP_INC" || op?.type === "OP_DEC") {
      const isInc = op.type === "OP_INC";
      pos++;
      if (withSemi) expect("DELIM_SEMI", ";");
      return makeNode("IncDecNode", `${name}${isInc ? "++" : "--"}`, id.line, {
        name,
        isInc,
      });
    }

    if (
      op &&
      ["OP_ADD_ASSIGN", "OP_SUB_ASSIGN", "OP_MUL_ASSIGN", "OP_DIV_ASSIGN"].includes(op.type)
    ) {
      pos++;
      const rhs = parseExpr();
      if (withSemi && !expect("DELIM_SEMI", ";")) syncToStmtEnd();
      const binOp = op.lexeme[0];
      const lhsVar = makeNode("VarNode", name, id.line, { name });
      const bin = makeNode("BinaryOp", binOp, id.line, {
        op: binOp,
        children: [lhsVar, rhs],
      });
      return makeNode("AssignNode", `${name} =`, id.line, {
        name,
        children: [bin],
      });
    }

    if (!expect("OP_ASSIGN", "=")) {
      if (withSemi) syncToStmtEnd();
      return makeNode("AssignNode", `${name} =`, id.line, {
        name,
        children: [makeNode("IntLit", "0", id.line, { intVal: 0, type: "int" })],
      });
    }
    const rhs = parseExpr();
    if (withSemi && !expect("DELIM_SEMI", ";")) syncToStmtEnd();
    return makeNode("AssignNode", `${name} =`, id.line, {
      name,
      children: [rhs],
    });
  }

  function parseIf(): AstNode {
    const kw = peek()!;
    pos++;
    expect("DELIM_LPAREN", "(");
    const cond = parseExpr();
    expect("DELIM_RPAREN", ")");
    const thenB = parseStmt() ?? makeNode("Block", "Block", kw.line);
    const children = [cond, thenB];
    if (peek()?.type === "KW_ELSE") {
      pos++;
      const elseB = parseStmt() ?? makeNode("Block", "Block", kw.line);
      children.push(elseB);
    }
    return makeNode("IfNode", "if", cond.line, { children });
  }

  function parseWhile(): AstNode {
    const kw = peek()!;
    pos++;
    expect("DELIM_LPAREN", "(");
    const cond = parseExpr();
    expect("DELIM_RPAREN", ")");
    const body = parseStmt() ?? makeNode("Block", "Block", kw.line);
    return makeNode("WhileNode", "while", cond.line, { children: [cond, body] });
  }

  function parseFor(): AstNode {
    const kw = peek()!;
    pos++;
    expect("DELIM_LPAREN", "(");

    let init: AstNode | null = null;
    if (peek()?.type !== "DELIM_SEMI") {
      init = isTypeToken(peek()) ? parseDeclStmt(false) : parseAssign(false);
    }
    expect("DELIM_SEMI", ";");

    let cond: AstNode | null = null;
    if (peek()?.type !== "DELIM_SEMI") {
      cond = parseExpr();
    }
    expect("DELIM_SEMI", ";");

    let upd: AstNode | null = null;
    if (peek()?.type !== "DELIM_RPAREN") {
      if (peek()?.type === "OP_INC" || peek()?.type === "OP_DEC") {
        const isInc = peek()!.type === "OP_INC";
        pos++;
        const id = expect("ID", "identifier");
        upd = makeNode("IncDecNode", `${id?.lexeme ?? ""}${isInc ? "++" : "--"}`, kw.line, {
          name: id?.lexeme ?? "",
          isInc,
        });
      } else {
        upd = parseAssign(false);
      }
    }
    expect("DELIM_RPAREN", ")");
    const body = parseStmt() ?? makeNode("Block", "Block", kw.line);

    const node = makeNode("ForNode", "for", kw.line, { children: [] });
    /* Store positional slots explicitly on internal properties via children + tags */
    (node as AstNode & { forSlots?: [AstNode | null, AstNode | null, AstNode | null, AstNode] }).forSlots = [
      init,
      cond,
      upd,
      body,
    ];
    if (init) node.children.push(init);
    if (cond) node.children.push(cond);
    if (upd) node.children.push(upd);
    node.children.push(body);
    return node;
  }

  function parseReturn(): AstNode {
    const kw = peek()!;
    pos++;
    const children: AstNode[] = [];
    if (peek()?.type !== "DELIM_SEMI") {
      children.push(parseExpr());
    }
    if (!expect("DELIM_SEMI", ";")) syncToStmtEnd();
    return makeNode("ReturnNode", "return", kw.line, { children });
  }

  function parseArgList(): AstNode[] {
    const args: AstNode[] = [];
    if (peek()?.type === "DELIM_RPAREN") return args;
    while (!atEnd()) {
      args.push(parseExpr());
      if (peek()?.type === "DELIM_COMMA") pos++;
      else break;
    }
    return args;
  }

  function parsePrint(): AstNode {
    const kw = peek()!;
    let printStyle: AstNode["printStyle"] = "print";
    let printNewline = true;

    if (kw.type === "KW_PRINT") {
      pos++;
      const expr = parseExpr();
      if (!expect("DELIM_SEMI", ";")) syncToStmtEnd();
      return makeNode("PrintNode", "print", kw.line, {
        printStyle: "print",
        printNewline: true,
        children: [expr],
      });
    }

    if (kw.type === "KW_PRINTF" || kw.type === "KW_SYS_PRINTLN" || kw.type === "KW_SYS_PRINT") {
      printStyle = kw.type === "KW_PRINTF" ? "printf" : "println";
      printNewline = kw.type === "KW_SYS_PRINTLN";
      pos++;
      expect("DELIM_LPAREN", "(");
      const args = parseArgList();
      expect("DELIM_RPAREN", ")");
      if (!expect("DELIM_SEMI", ";")) syncToStmtEnd();
      return makeNode("PrintNode", "print", kw.line, {
        printStyle,
        printNewline,
        children: args,
      });
    }

    /* cout << ... */
    if (kw.type === "KW_STD") pos += 2;
    pos++; // cout
    const items: AstNode[] = [];
    while (peek()?.type === "OP_SHL") {
      pos++;
      const nxt = peek();
      if (nxt?.type === "KW_ENDL") {
        pos++;
        items.push(makeNode("StringLit", '"\\n"', nxt.line, { strVal: "\n", type: "String" }));
      } else if (nxt?.type === "KW_STD" && peek(1)?.type === "OP_SCOPE" && peek(2)?.type === "KW_ENDL") {
        pos += 3;
        items.push(makeNode("StringLit", '"\\n"', nxt.line, { strVal: "\n", type: "String" }));
      } else {
        items.push(parseExpr());
      }
    }
    if (!expect("DELIM_SEMI", ";")) syncToStmtEnd();
    return makeNode("PrintNode", "print", kw.line, {
      printStyle: "cout",
      printNewline: false,
      children: items,
    });
  }

  function parseInput(): AstNode {
    const kw = peek()!;
    if (kw.type === "KW_SCANF") {
      pos++;
      expect("DELIM_LPAREN", "(");
      const args = parseArgList();
      expect("DELIM_RPAREN", ")");
      if (!expect("DELIM_SEMI", ";")) syncToStmtEnd();
      return makeNode("InputNode", "input", kw.line, { children: args });
    }
    if (kw.type === "KW_STD") pos += 2;
    pos++; // cin
    const targets: AstNode[] = [];
    while (peek()?.type === "OP_SHR") {
      pos++;
      const id = expect("ID", "variable");
      if (id) targets.push(makeNode("VarNode", id.lexeme, id.line, { name: id.lexeme }));
    }
    if (!expect("DELIM_SEMI", ";")) syncToStmtEnd();
    return makeNode("InputNode", "input", kw.line, { children: targets });
  }

  /* Precedence climbing for expressions */
  function parseExpr(): AstNode {
    return parseOr();
  }
  function parseOr(): AstNode {
    let left = parseAnd();
    while (peek()?.type === "OP_OR") {
      const op = peek()!;
      pos++;
      const right = parseAnd();
      left = makeNode("BinaryOp", "||", left.line, { op: "||", children: [left, right] });
    }
    return left;
  }
  function parseAnd(): AstNode {
    let left = parseEq();
    while (peek()?.type === "OP_AND") {
      pos++;
      const right = parseEq();
      left = makeNode("BinaryOp", "&&", left.line, { op: "&&", children: [left, right] });
    }
    return left;
  }
  function parseEq(): AstNode {
    let left = parseRel();
    while (peek()?.type === "OP_EQ" || peek()?.type === "OP_NE") {
      const op = peek()!.lexeme;
      pos++;
      const right = parseRel();
      left = makeNode("BinaryOp", op, left.line, { op, children: [left, right] });
    }
    return left;
  }
  function parseRel(): AstNode {
    let left = parseAdd();
    while (["OP_LT", "OP_GT", "OP_LE", "OP_GE"].includes(peek()?.type ?? "")) {
      const op = peek()!.lexeme;
      pos++;
      const right = parseAdd();
      left = makeNode("BinaryOp", op, left.line, { op, children: [left, right] });
    }
    return left;
  }
  function parseAdd(): AstNode {
    let left = parseMul();
    while (peek()?.type === "OP_ADD" || peek()?.type === "OP_SUB") {
      const op = peek()!.lexeme;
      pos++;
      const right = parseMul();
      left = makeNode("BinaryOp", op, left.line, { op, children: [left, right] });
    }
    return left;
  }
  function parseMul(): AstNode {
    let left = parseUnary();
    while (["OP_MUL", "OP_DIV", "OP_MOD"].includes(peek()?.type ?? "")) {
      const op = peek()!.lexeme;
      pos++;
      const right = parseUnary();
      left = makeNode("BinaryOp", op, left.line, { op, children: [left, right] });
    }
    return left;
  }
  function parseUnary(): AstNode {
    const t = peek();
    if (t?.type === "OP_NOT" || t?.type === "OP_SUB") {
      const op = t.lexeme;
      pos++;
      const operand = parseUnary();
      return makeNode("UnaryOp", op, t.line, { op, children: [operand] });
    }
    if (t?.type === "OP_ADDR") {
      pos++;
      const id = expect("ID", "identifier");
      const v = makeNode("VarNode", id?.lexeme ?? "", t.line, { name: id?.lexeme ?? "" });
      return makeNode("UnaryOp", "&", t.line, { op: "&", children: [v] });
    }
    return parsePrimary();
  }
  function parsePrimary(): AstNode {
    const t = peek();
    if (!t) {
      errors.push({ line: lastLine(), message: "syntax error, unexpected end of input" });
      return makeNode("IntLit", "0", lastLine(), { intVal: 0, type: "int" });
    }
    if (t.type === "DELIM_LPAREN") {
      pos++;
      const inner = parseExpr();
      expect("DELIM_RPAREN", ")");
      return inner;
    }
    if (t.type === "INT_LIT") {
      pos++;
      return makeNode("IntLit", t.lexeme, t.line, { intVal: parseInt(t.lexeme, 10), type: "int" });
    }
    if (t.type === "FLOAT_LIT") {
      pos++;
      return makeNode("FloatLit", t.lexeme, t.line, { floatVal: parseFloat(t.lexeme), type: "float" });
    }
    if (t.type === "BOOL_LIT") {
      pos++;
      return makeNode("BoolLit", t.lexeme, t.line, { intVal: t.lexeme === "true" ? 1 : 0, type: "bool" });
    }
    if (t.type === "CHAR_LIT") {
      pos++;
      const ch = unquote(t.lexeme);
      return makeNode("CharLit", t.lexeme, t.line, { intVal: ch.charCodeAt(0) || 0, type: "char" });
    }
    if (t.type === "STRING_LIT") {
      pos++;
      const val = unquote(t.lexeme);
      return makeNode("StringLit", t.lexeme, t.line, { strVal: val, type: "String" });
    }
    if (t.type === "KW_NEW") {
      pos++;
      const cls = peek();
      let clsName = "Object";
      if (cls && (cls.type === "ID" || cls.type === "KW_SCANNER")) {
        clsName = cls.lexeme;
        pos++;
      }
      expect("DELIM_LPAREN", "(");
      const args = parseArgList();
      expect("DELIM_RPAREN", ")");
      return makeNode("NewObj", `new ${clsName}()`, t.line, { name: clsName, children: args });
    }
    if (t.type === "ID") {
      pos++;
      if (peek()?.type === "DELIM_DOT" && peek(1)?.type === "ID" && peek(2)?.type === "DELIM_LPAREN") {
        pos++;
        const method = peek()!.lexeme;
        pos += 2; // method + (
        const args = parseArgList();
        expect("DELIM_RPAREN", ")");
        const full = `${t.lexeme}.${method}`;
        return makeNode("MethodCall", `${full}()`, t.line, { name: full, children: args });
      }
      if (peek()?.type === "DELIM_LPAREN") {
        pos++;
        const args = parseArgList();
        expect("DELIM_RPAREN", ")");
        return makeNode("CallNode", `${t.lexeme}()`, t.line, { name: t.lexeme, children: args });
      }
      if (peek()?.type === "DELIM_LBRACKET") {
        pos++;
        const idxExpr = parseExpr();
        expect("DELIM_RBRACKET", "]");
        return makeNode("ArrayAccess", `${t.lexeme}[]`, t.line, { name: t.lexeme, children: [idxExpr] });
      }
      return makeNode("VarNode", t.lexeme, t.line, { name: t.lexeme });
    }

    errors.push({ line: t.line, message: `syntax error, unexpected '${t.lexeme}'` });
    pos++;
    return makeNode("IntLit", "0", t.line, { intVal: 0, type: "int" });
  }

  const ast = parseProgram();
  return { ast: errors.length === 0 ? ast : null, errors };
}

export function astToJson(node: AstNode | null): AstNodeJson | null {
  if (!node) return null;
  return {
    kind: node.kind,
    label: node.label,
    line: node.line,
    type: node.type,
    children: node.children.map((c) => astToJson(c)!).filter(Boolean),
  };
}
