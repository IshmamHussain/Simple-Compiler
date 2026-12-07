# Formal Context-Free Grammar (CFG) Specification

This document defines the formal Context-Free Grammar $G = (V, \Sigma, R, S)$ for the MiniC language implemented in `src/parser/parser.y`.

## 1. Terminals ($\Sigma$)

- **Keywords:** `int`, `float`, `bool`, `if`, `else`, `while`, `print`, `true`, `false`
- **Identifiers & Literals:** `ID`, `INT_LIT`, `FLOAT_LIT`, `BOOL_LIT` (`true` | `false`)
- **Operators:** `+`, `-`, `*`, `/`, `%`, `<`, `>`, `<=`, `>=`, `==`, `!=`, `&&`, `||`, `!`, `=`
- **Delimiters:** `{`, `}`, `(`, `)`, `;`

## 2. Start Symbol ($S$)

$$S = \text{Program}$$

## 3. Production Rules ($R$)

### Program & Statements
```bnf
Program     -> StmtList

StmtList    -> ε
             | StmtList Stmt

Stmt        -> DeclStmt
             | AssignStmt
             | IfStmt
             | WhileStmt
             | PrintStmt
             | Block

Block       -> '{' StmtList '}'

TypeSpec    -> 'int'
             | 'float'
             | 'bool'

DeclStmt    -> TypeSpec ID ';'
             | TypeSpec ID '=' Expr ';'

AssignStmt  -> ID '=' Expr ';'

IfStmt      -> 'if' '(' Expr ')' Stmt
             | 'if' '(' Expr ')' Stmt 'else' Stmt

WhileStmt   -> 'while' '(' Expr ')' Stmt

PrintStmt   -> 'print' Expr ';'
```

### Stratified Expressions (Precedence & Associativity)
Operator precedence is encoded directly in the grammar hierarchy from lowest (`OrExpr`) to highest (`PrimaryExpr`):

```bnf
Expr        -> OrExpr

OrExpr      -> OrExpr '||' AndExpr
             | AndExpr

AndExpr     -> AndExpr '&&' EqExpr
             | EqExpr

EqExpr      -> EqExpr '==' RelExpr
             | EqExpr '!=' RelExpr
             | RelExpr

RelExpr     -> RelExpr '<'  AddExpr
             | RelExpr '>'  AddExpr
             | RelExpr '<=' AddExpr
             | RelExpr '>=' AddExpr
             | AddExpr

AddExpr     -> AddExpr '+' MulExpr
             | AddExpr '-' MulExpr
             | MulExpr

MulExpr     -> MulExpr '*' UnaryExpr
             | MulExpr '/' UnaryExpr
             | MulExpr '%' UnaryExpr
             | UnaryExpr

UnaryExpr   -> '!' UnaryExpr
             | '-' UnaryExpr
             | PrimaryExpr

PrimaryExpr -> '(' Expr ')'
             | INT_LIT
             | FLOAT_LIT
             | BOOL_LIT
             | ID
```

## 4. Precedence & Disambiguation Summary

| Level | Operators | Associativity | Grammar Non-terminal |
|------:|-----------|---------------|----------------------|
| 1 (lowest) | `\|\|` | Left | `OrExpr` |
| 2 | `&&` | Left | `AndExpr` |
| 3 | `==`, `!=` | Left | `EqExpr` |
| 4 | `<`, `>`, `<=`, `>=` | Left | `RelExpr` |
| 5 | `+`, `-` | Left | `AddExpr` |
| 6 | `*`, `/`, `%` | Left | `MulExpr` |
| 7 | `!`, unary `-` | Right (prefix) | `UnaryExpr` |
| 8 (highest) | `( )`, literals, `ID` | N/A | `PrimaryExpr` |

- **Dangling-`else` disambiguation:** In Bison, `%nonassoc LOWER_THAN_ELSE` and `%nonassoc KW_ELSE` ensure each `else` binds to the nearest preceding unmatched `if`.
- **Conflict status:** Bison compiles `src/parser/parser.y` with **0 shift/reduce** and **0 reduce/reduce** conflicts.
