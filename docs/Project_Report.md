# Compiler Construction Lab — Project Report

**Project Title:** De Compiler — Design and Implement a 6-Phase Compiler using Flex, Bison, and Next.js  
**Institution:** Metropolitan University, Bangladesh — Department of Computer Science and Engineering  
**Author:** Ishmam Hussain  
**GitHub Repository:** https://github.com/IshmamHussain/Simple-Compiler

---

## 1. Introduction
Compilers translate high-level human-readable source code into lower-level representations by breaking the problem into well-defined, cooperating phases. While each phase—lexical analysis, syntax analysis, semantic analysis, and intermediate code generation—can be studied in isolation, a real compiler depends on clean interfaces and shared data structures connecting these stages.

This project implements a complete compiler front-end and Three Address Code (TAC) generator for the custom MiniC language specified in the Compiler Construction Lab Project Manual, using **Flex**, **Bison**, and **C (C11)**.

---

## 2. Objectives
The project demonstrates:
1. Tokenization of source programs with Flex, including comment stripping, line tracking, and lexical error reporting.
2. Unambiguous Context-Free Grammar (CFG) design and LALR(1) parsing with Bison, including basic error recovery.
3. Construction and traversal of an Abstract Syntax Tree (AST) that decouples parsing from semantic validation and code generation.
4. Nested lexical block scoping using a parent-linked Symbol Table.
5. Static type checking and semantic error detection with line-numbered diagnostics.
6. Linear Three Address Code (TAC) generation for expressions and control-flow constructs (`if`, `if-else`, `while`, `print`).

---

## 3. Language Specification
The compiler implements the fixed language specification in Section 5 of the Project Manual:
- **Primitive Types:** `int` (signed integer), `float` (floating-point), `bool` (`true` / `false`).
- **Statements:** Variable declarations (`int x;`, `int x = 5;`), assignments (`x = 5;`), `if`, `if-else`, `while`, `print`, and nested blocks (`{ ... }`).
- **Operators:**
  - Arithmetic: `+`, `-`, `*`, `/`, `%` (plus unary `-`)
  - Relational: `<`, `>`, `<=`, `>=`, `==`, `!=`
  - Logical: `&&`, `||`, `!`
- **Lexical Elements:** Braces `{ }`, parentheses `( )`, semicolon `;`, identifiers (`[a-zA-Z_][a-zA-Z0-9_]*`), integer literals (`42`), floating-point literals (`3.14`), boolean literals (`true`, `false`), single-line (`//`) and block (`/* ... */`) comments.

For the complete formal Context-Free Grammar ($G = (V, \Sigma, R, S)$), see [CFG_Specification.md](CFG_Specification.md).

---

## 4. Compiler Architecture
The compiler follows a five-stage pipeline coordinated by `src/main.c`:

```mermaid
flowchart TD
    A["Source File (.mc / .txt)"] --> B["Lexical Analyzer (Flex: lexer.l)"]
    B -->|"Token Stream + Line Numbers"| C["Syntax Analyzer (Bison: parser.y)"]
    C -->|"Abstract Syntax Tree (AST)"| D["Semantic Analyzer (semantic.c)"]
    D <-->|"Insert / Lookup / Scopes"| E["Symbol Table (symbol_table.c)"]
    D -->|"Type-Annotated AST"| F["Intermediate Code Gen (tac.c)"]
    F --> G["Three Address Code (TAC) Output"]
```

If any lexical or syntax error occurs during parsing, compilation halts before semantic analysis. If semantic analysis detects errors, all semantic errors are reported before halting so TAC is never generated for an invalid program.

---

## 5. Lexer Design
Implemented in `src/lexer/lexer.l` using Flex (`%option yylineno noyywrap nounput noinput`):
- **Keywords vs. Identifiers:** All keyword patterns (`int`, `float`, `bool`, `if`, `else`, `while`, `print`, `true`, `false`) are placed *before* the generic `{ID}` rule so Flex's longest-match and first-match rules classify keywords properly.
- **Literals:** `{DIGIT}+"."{DIGIT}+` matches `FLOAT_LIT` before `{DIGIT}+` matches `INT_LIT`.
- **Comments & Whitespace:** Whitespace `[ \t\r\n]+` and single-line comments `//.*` are discarded. Multi-line block comments `/* ... */` use an exclusive start state `%x COMMENT` to track newlines accurately and detect unterminated block comments at `<<EOF>>` with the opening line number.
- **Error Handling:** A catch-all `.` rule prints `Lexical Error (line N): Invalid character/token '...'`, increments `lex_error_count`, and continues scanning so multiple lexical errors can be reported in a single pass.

---

## 6. Parser Design
Implemented in `src/parser/parser.y` using GNU Bison:
- **Unambiguous Expression Grammar:** Operator precedence (`||` < `&&` < `== !=` < `< > <= >=` < `+ -` < `* / %` < `! -` < primary) and associativity are encoded directly in stratified grammar rules (`or_expr` down to `primary_expr`).
- **Conflict Resolution:**
  - The classic dangling-`else` ambiguity is resolved cleanly via `%nonassoc LOWER_THAN_ELSE` and `%nonassoc KW_ELSE`.
  - Bison reports **0 shift/reduce** and **0 reduce/reduce** conflicts.
- **Error Recovery & Reporting:** Uses `%define parse.error verbose` for informative diagnostics and a statement-level recovery rule `stmt: error ';' { yyerrok; $$ = NULL; }` plus `%destructor` cleanup to avoid memory leaks during error recovery.

---

## 7. Abstract Syntax Tree (AST)
Defined in `src/ast/ast.h` and `src/ast/ast.c`:
- **Node Structure:** A tagged union (`ASTNode`) storing `kind` (`ASTNodeKind`), `line`, `inferred_type` (`DataType`), `next` (for statement lists inside blocks), and kind-specific payloads (`decl`, `assign`, `if_stmt`, `while_stmt`, `print_stmt`, `bin_op`, `un_op`, literals, `var`).
- **Construction & Visualization:** Bison actions construct AST nodes bottom-up without syntactic punctuation (`(`, `)`, `;`). `ast_print()` renders an indented tree view to `stdout`, and `ast_export_dot()` optionally exports Graphviz `.dot` graphs (`--dot`).

---

## 8. Semantic Analysis
Implemented in `src/semantic/semantic.c`:
- **Rules Enforced:**
  1. **Undeclared Variable Use:** Looking up variables in the active scope chain; if missing everywhere, reports an undeclared variable error.
  2. **Scope Violation:** If a variable is not visible in active scopes, `symtab_lookup_any_scope()` checks closed inner blocks so the error specifically identifies that the variable was used outside its declared block and cites its declaration line.
  3. **Redeclaration:** Checked in the innermost scope only (`symtab_lookup_current`), allowing inner-block shadowing while rejecting duplicate declarations in the same scope.
  4. **Type Checking & Invalid Expressions:**
     - `+`, `-`, `*`, `/` require numeric (`int` or `float`) operands; `int` + `float` promotes to `float`.
     - `%` requires `int` operands and yields `int`.
     - `<`, `>`, `<=`, `>=` require numeric operands and yield `bool`.
     - `==`, `!=` require compatible operands (both numeric or both `bool`) and yield `bool`.
     - `&&`, `||`, `!` require `bool` operands and yield `bool`.
     - `if` and `while` conditions must evaluate to `bool`.
  5. **Invalid Assignment / Initialization:** Allows exact type matches and safe `int` $\rightarrow$ `float` widening; rejects `float` $\rightarrow$ `int` and any `bool` $\leftrightarrow$ numeric assignment.

---

## 9. Symbol Table
Implemented in `src/symbol_table/symbol_table.h` and `src/symbol_table/symbol_table.c`:
- **Data Structure:** A stack of parent-linked `Scope` nodes (`current` points to the active block scope, with `parent` walking outward to `global`), plus a chronological list (`all_scopes_head`) retaining exited scopes for post-analysis inspection and scope-violation diagnostics.
- **Entry Fields:** `name`, `type` (`int`/`float`/`bool`), `scope_id`, `scope_depth`, `scope_label`, and `line_declared`.
- **Operations:** `symtab_enter_scope`, `symtab_exit_scope`, `symtab_insert`, `symtab_lookup`, `symtab_lookup_current`, `symtab_lookup_any_scope`, `symtab_print`, and `symtab_free`.

---

## 10. Intermediate Code Generation (TAC)
Implemented in `src/tac/tac.c`:
- **Strategy:** Recursive AST traversal producing a linear linked list of `TACInstr` records using generated temporaries (`t1`, `t2`, ...) and labels (`L1`, `L2`, ...).
- **Expressions:** Literals and variables return their operand strings directly to avoid redundant temporaries; binary and unary operations allocate fresh temporaries (`t1 = b * 2`, `t2 = a + t1`).
- **Control Flow:**
  - `if (cond) S`: evaluates `cond` into `t`, emits `ifFalse t goto L_end`, emits `S`, places `L_end:`.
  - `if (cond) S1 else S2`: emits `ifFalse t goto L_else`, `S1`, `goto L_end`, `L_else:`, `S2`, `L_end:`.
  - `while (cond) S`: places `L_start:`, evaluates `cond` into `t`, emits `ifFalse t goto L_end`, emits `S`, emits `goto L_start`, places `L_end:`.

---

## 11. Challenges and Solutions
1. **Bison `%destructor` vs. Accepted `ast_root`:** Initially, placing the start symbol `program` in Bison's `%destructor` caused Bison's cleanup at `YYACCEPT` to free `ast_root` prematurely, leading to a double-free crash in `main()`. Removing `program` from `%destructor` and clearing `$$ = NULL` after storing `ast_root` resolved this cleanly.
2. **Shift/Reduce Conflict on Error Recovery:** Having both `stmt_list error ';'` and `block: '{' error '}'` introduced 1 shift/reduce conflict after `'{'` because `stmt_list` had an empty reduction before `error`. Moving error recovery to `stmt: error ';' { yyerrok; $$ = NULL; }` eliminated the conflict completely (0 conflicts).
3. **Distinguishing Undeclared Variables from Scope Violations:** A standard popping scope stack discards closed block scopes, making an out-of-scope variable indistinguishable from a never-declared variable. Retaining closed scopes in a secondary list (`all_scopes_head`) enabled exact scope-violation diagnostics with the original declaration line.

---

## 12. Testing Summary
All tests under `tests/` were executed via `make test` (`tests/run_tests.ps1` / `tests/run_tests.sh`) with paired `.expected.txt` reference files:

| Test File | Category | Expected Result | Status |
|-----------|----------|-----------------|--------|
| `tests/valid/test_valid_full.mc` | Valid program (loops, branches, mixed arithmetic, nested block) | Compiles to AST, Symbol Table, TAC (exit 0) | Passed |
| `tests/invalid/test_lex_error.mc` | Lexical errors (`@`, `#`, `$`) | Lexical errors reported with line numbers (exit 1) | Passed |
| `tests/invalid/test_syntax_error.mc` | Syntax errors + error recovery | Multiple syntax errors reported across statements (exit 1) | Passed |
| `tests/invalid/test_sem_undeclared.mc` | Semantic: Undeclared variables | Errors reported at lines 4 and 5 (exit 1) | Passed |
| `tests/invalid/test_sem_redeclaration.mc` | Semantic: Same-scope redeclaration | Errors reported at lines 3 and 5 (exit 1) | Passed |
| `tests/invalid/test_sem_scope_violation.mc` | Semantic: Out-of-scope access | Scope violation reported at line 11 citing line 6 (exit 1) | Passed |
| `tests/invalid/test_sem_type_mismatch.mc` | Semantic: Type mismatch (`bool b = 5 + 3.2;`, etc.) | Type mismatch errors reported (exit 1) | Passed |
| `tests/invalid/test_sem_invalid_assign.mc` | Semantic: Invalid assignment | Type errors for `bool->int`, `float->int`, `int->bool` (exit 1) | Passed |
| `tests/invalid/test_sem_invalid_expr.mc` | Semantic: Invalid expressions | Type errors for `&&`, `!`, `%`, `<`, `+` misuse (exit 1) | Passed |

---

## 13. Conclusion
This project successfully integrates Flex, Bison, a hierarchical AST, a block-scoped Symbol Table, a static Semantic Analyzer, and a Three Address Code generator into a modular C compiler front-end. Building the complete pipeline demonstrated how lexical tracking, unambiguous grammar design, AST representation, and scope/type validation depend directly on one another.

---

## 14. References
1. Alfred V. Aho, Monica S. Lam, Ravi Sethi, Jeffrey D. Ullman — *Compilers: Principles, Techniques, and Tools* (2nd Edition, Dragon Book).
2. John Levine — *flex & bison*, O'Reilly Media.
3. GNU Bison Manual — https://www.gnu.org/software/bison/manual/
4. Flex Manual — https://westes.github.io/flex/manual/
5. Metropolitan University CSE — *Compiler Construction Lab Project Manual*.
