import { DiagnosticItem, TokenItem } from "@/lib/types";

export interface LexResult {
  tokens: TokenItem[];
  errors: DiagnosticItem[];
  lineCount: number;
}

const KEYWORDS: Record<string, string> = {
  int: "KW_INT",
  float: "KW_FLOAT",
  double: "KW_DOUBLE",
  bool: "KW_BOOL",
  boolean: "KW_BOOLEAN",
  char: "KW_CHAR",
  void: "KW_VOID",
  String: "KW_STRING",
  string: "KW_STRING",
  Scanner: "KW_SCANNER",
  new: "KW_NEW",
  if: "KW_IF",
  else: "KW_ELSE",
  while: "KW_WHILE",
  for: "KW_FOR",
  return: "KW_RETURN",
  print: "KW_PRINT",
  printf: "KW_PRINTF",
  scanf: "KW_SCANF",
  cout: "KW_COUT",
  cin: "KW_CIN",
  endl: "KW_ENDL",
  std: "KW_STD",
  using: "KW_USING",
  namespace: "KW_NAMESPACE",
  import: "KW_IMPORT",
  package: "KW_PACKAGE",
  class: "KW_CLASS",
  public: "KW_PUBLIC",
  private: "KW_PRIVATE",
  protected: "KW_PROTECTED",
  static: "KW_STATIC",
  final: "KW_FINAL",
  const: "KW_CONST",
  true: "BOOL_LIT",
  false: "BOOL_LIT",
};

const MULTI_OPS: [string, string][] = [
  ["::", "OP_SCOPE"],
  ["<<", "OP_SHL"],
  [">>", "OP_SHR"],
  ["++", "OP_INC"],
  ["--", "OP_DEC"],
  ["+=", "OP_ADD_ASSIGN"],
  ["-=", "OP_SUB_ASSIGN"],
  ["*=", "OP_MUL_ASSIGN"],
  ["/=", "OP_DIV_ASSIGN"],
  ["&&", "OP_AND"],
  ["||", "OP_OR"],
  ["<=", "OP_LE"],
  [">=", "OP_GE"],
  ["==", "OP_EQ"],
  ["!=", "OP_NE"],
];

const SINGLE_CHAR_TOKENS: Record<string, string> = {
  "+": "OP_ADD",
  "-": "OP_SUB",
  "*": "OP_MUL",
  "/": "OP_DIV",
  "%": "OP_MOD",
  "<": "OP_LT",
  ">": "OP_GT",
  "!": "OP_NOT",
  "&": "OP_ADDR",
  "=": "OP_ASSIGN",
  ",": "DELIM_COMMA",
  ".": "DELIM_DOT",
  "{": "DELIM_LBRACE",
  "}": "DELIM_RBRACE",
  "(": "DELIM_LPAREN",
  ")": "DELIM_RPAREN",
  "[": "DELIM_LBRACKET",
  "]": "DELIM_RBRACKET",
  ";": "DELIM_SEMI",
};

export function tokenizeSource(source: string): LexResult {
  const tokens: TokenItem[] = [];
  const errors: DiagnosticItem[] = [];
  let line = 1;
  let i = 0;
  let atLineStart = true;

  const pushTok = (type: string, lexeme: string, tokLine: number) => {
    tokens.push({ index: tokens.length + 1, line: tokLine, type, lexeme });
  };

  while (i < source.length) {
    const ch = source[i];

    if (ch === "\n") {
      line++;
      i++;
      atLineStart = true;
      continue;
    }

    if (ch === " " || ch === "\t" || ch === "\r") {
      i++;
      continue;
    }

    /* Single-line comment */
    if (ch === "/" && source[i + 1] === "/") {
      while (i < source.length && source[i] !== "\n") i++;
      continue;
    }

    /* Block comment */
    if (ch === "/" && source[i + 1] === "*") {
      const startLine = line;
      i += 2;
      let closed = false;
      while (i < source.length) {
        if (source[i] === "\n") line++;
        if (source[i] === "*" && source[i + 1] === "/") {
          i += 2;
          closed = true;
          break;
        }
        i++;
      }
      if (!closed) {
        errors.push({ line: startLine, message: "Unterminated block comment" });
      }
      atLineStart = false;
      continue;
    }

    /* Preprocessor directive at line start */
    if (atLineStart && ch === "#") {
      const rest = source.slice(i);
      const match = rest.match(/^#[ \t]*(include|define|pragma|ifndef|ifdef|endif)[^\r\n]*/);
      if (match) {
        pushTok("PREPROC", match[0], line);
        i += match[0].length;
        atLineStart = false;
        continue;
      }
    }
    atLineStart = false;

    /* Java dotted builtins */
    if (source.startsWith("System.out.println", i) && !/[a-zA-Z0-9_]/.test(source[i + 18] ?? "")) {
      pushTok("KW_SYS_PRINTLN", "System.out.println", line);
      i += 18;
      continue;
    }
    if (source.startsWith("System.out.print", i) && !/[a-zA-Z0-9_]/.test(source[i + 16] ?? "")) {
      pushTok("KW_SYS_PRINT", "System.out.print", line);
      i += 16;
      continue;
    }
    if (source.startsWith("System.in", i) && !/[a-zA-Z0-9_]/.test(source[i + 9] ?? "")) {
      pushTok("ID", "System.in", line);
      i += 9;
      continue;
    }

    /* String literal */
    if (ch === '"') {
      const start = i++;
      let closed = false;
      while (i < source.length && source[i] !== "\n" && source[i] !== "\r") {
        if (source[i] === "\\") {
          i += 2;
          continue;
        }
        if (source[i] === '"') {
          i++;
          closed = true;
          break;
        }
        i++;
      }
      if (!closed) {
        errors.push({ line, message: "Unterminated string literal" });
      } else {
        pushTok("STRING_LIT", source.slice(start, i), line);
      }
      continue;
    }

    /* Char literal */
    if (ch === "'") {
      const match = source.slice(i).match(/^'([^\\'\r\n]|\\.)'/);
      if (match) {
        pushTok("CHAR_LIT", match[0], line);
        i += match[0].length;
        continue;
      }
    }

    /* Numbers (float before int) */
    if (/[0-9]/.test(ch)) {
      const floatMatch = source.slice(i).match(/^[0-9]+\.[0-9]+/);
      if (floatMatch) {
        pushTok("FLOAT_LIT", floatMatch[0], line);
        i += floatMatch[0].length;
        continue;
      }
      const intMatch = source.slice(i).match(/^[0-9]+/);
      if (intMatch) {
        pushTok("INT_LIT", intMatch[0], line);
        i += intMatch[0].length;
        continue;
      }
    }

    /* Identifiers & keywords */
    if (/[a-zA-Z_]/.test(ch)) {
      const idMatch = source.slice(i).match(/^[a-zA-Z_][a-zA-Z0-9_]*/)!;
      const word = idMatch[0];
      const kwType = KEYWORDS[word];
      pushTok(kwType ?? "ID", word, line);
      i += word.length;
      continue;
    }

    /* Multi-character operators */
    let matchedMulti = false;
    for (const [op, tokType] of MULTI_OPS) {
      if (source.startsWith(op, i)) {
        pushTok(tokType, op, line);
        i += op.length;
        matchedMulti = true;
        break;
      }
    }
    if (matchedMulti) continue;

    /* Single-character operators and delimiters */
    const singleType = SINGLE_CHAR_TOKENS[ch];
    if (singleType) {
      pushTok(singleType, ch, line);
      i++;
      continue;
    }

    /* Invalid character */
    errors.push({ line, message: `Invalid character/token '${ch}'` });
    i++;
  }

  return { tokens, errors, lineCount: line };
}
