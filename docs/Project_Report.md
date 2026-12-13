# Compiler Construction Lab — Project Report

**Project Title:** De Compiler — Design and Implement a 6-Phase Compiler using Flex, Bison, and Next.js  
**Institution:** Metropolitan University, Bangladesh — Department of Computer Science and Engineering  
**Author:** Ishmam Hussain  
**GitHub Repository:** https://github.com/IshmamHussain/Simple-Compiler

---

## 1. Introduction
Compilers translate high-level source code into lower-level representations by breaking compilation into cooperating phases connected by clean data structures. This project implements a complete **6-phase compiler** for subsets of **C, C++, Java, and MiniC** using **Flex**, **Bison**, and **C (C11)** in `src/`, paired with a **Next.js** web studio in `web/` (including a TypeScript mirror of the 6 phases in `web/src/lib/compiler/` used when the local `minicc` binary is unavailable).

---

## 2. Objectives
The project demonstrates all six classical compiler phases:
1. **Lexical Analysis (`src/lexer/lexer.l`):** Tokenization with Flex, comment/preprocessor handling, line tracking, and lexical error diagnostics.
2. **Syntax Analysis & AST (`src/parser/parser.y`, `src/ast/`):** Conflict-free LALR(1) parsing with Bison, operator precedence, dangling-`else` disambiguation, statement-level error recovery, and `ASTNode` tree construction.
3. **Semantic Analysis & Symbol Table (`src/semantic/`, `src/symbol_table/`):** Nested lexical scoping, declaration/scope validation, static type checking, function call/return validation, and shadowed variable disambiguation.
4. **Intermediate Code Generation (`src/tac/`):** Linear Three Address Code (TAC) generation for expressions, control flow, arrays, functions, and I/O.
5. **Code Optimization (`src/optimizer/`):** Iterative constant folding, algebraic simplification, copy propagation, and dead code elimination on TAC.
6. **Target Code Generation (`src/codegen/`):** Translation of optimized TAC into x86-64 NASM assembly following the System V AMD64 calling convention.

---

## 3. Supported Language Subset
The compiler accepts a unified grammar covering common constructs across C, C++, Java, and MiniC:
- **Types:** `int`, `float`, `double` (mapped to `float`), `bool` / `boolean`, `char`, `String` / `string`, `Scanner`, `void`.
- **Declarations & Data:** Scalar variables, fixed-size and initializer-list arrays (`int a[3] = {1, 2, 3};`), functions with parameters and recursion, and class wrappers (`class ... { ... }`).
- **Statements:** Assignments (`=`, `+=`, `-=`, `*=`, `/=`, `++`, `--`), array element assignments, `if` / `if-else`, `while`, `for`, `return`, blocks (`{ ... }`), output (`print`, `printf`, `cout`, `System.out.println` / `print`), and input (`scanf`, `cin`, `Scanner` method calls).
- **Operators:** Arithmetic (`+`, `-`, `*`, `/`, `%`, unary `-`), relational (`<`, `>`, `<=`, `>=`, `==`, `!=`), logical (`&&`, `||`, `!`), and address-of (`&`).

For the complete formal Context-Free Grammar ($G = (V, \Sigma, R, S)$) taken directly from `src/parser/parser.y`, see [CFG_Specification.md](CFG_Specification.md).

---

## 4. Compiler Architecture
The compiler follows a **six-phase pipeline** coordinated by `src/main.c`:

```mermaid
flowchart TD
    A["Source File (.c / .cpp / .java / .mc)"] --> B["Phase 1: Lexical Analyzer (Flex: lexer.l)"]
    B -->|"Token Stream + Line Numbers"| C["Phase 2: Syntax Analyzer (Bison: parser.y + ast.c)"]
    C -->|"Abstract Syntax Tree (AST)"| D["Phase 3: Semantic Analyzer (semantic.c)"]
    D <-->|"Insert / Lookup / Scopes"| E["Symbol Table (symbol_table.c)"]
    D -->|"Type-Annotated AST"| F["Phase 4: Intermediate Code Gen (tac.c)"]
    F -->|"Raw TAC"| G["Phase 5: Code Optimizer (optimizer.c)"]
    G -->|"Optimized TAC"| H["Phase 6: x86-64 Code Gen (codegen.c)"]
    H --> I["x86-64 NASM Assembly Output"]
```

If any lexical or syntax error occurs, compilation halts before semantic analysis. If semantic analysis detects errors, all semantic errors are reported before halting so TAC, optimization, and assembly are not generated for an invalid program. `src/main.c` supports both CLI output (`--opt`, `--asm`, `--all`) and structured `--json` output for the Next.js API bridge (`web/src/app/api/compile/route.ts`).

---

## 5. Phase 1 — Lexer Design (`src/lexer/lexer.l`)
Implemented with Flex (`%option yylineno noyywrap nounput noinput`):
- **Keywords vs. Identifiers:** All keyword patterns are placed before `{ID}` so Flex's longest-match and first-match rules classify keywords accurately.
- **Literals & Directives:** Matches string literals, character literals, `FLOAT_LIT`, `INT_LIT`, `BOOL_LIT`, and preprocessor lines (`#include`, `#define`, etc.).
- **Comments & Whitespace:** Discards whitespace and `//` line comments; handles `/* ... */` block comments using an exclusive start state `%x COMMENT` and reports unterminated block comments at `<<EOF>>`.
- **Token Recording & Errors:** Every emitted token is recorded for Phase 1 display (`--json`), and invalid characters are caught by a fallback `.` rule with line numbers so scanning can continue.

---

## 6. Phase 2 — Parser & AST (`src/parser/parser.y`, `src/ast/`)
- **Bison Grammar:** Uses `%left` and `%right` precedence declarations directly on `expr` (from `||` lowest up to unary `!`, `-`, `&` highest) and `%nonassoc LOWER_THAN_ELSE` / `KW_ELSE` to resolve the dangling-`else` ambiguity with **0 shift/reduce** and **0 reduce/reduce** conflicts.
- **Error Recovery:** Uses `%define parse.error verbose`, statement-level recovery (`error ';' { yyerrok; $$ = NULL; }`), and `%destructor` rules to free AST nodes and strings on parse errors.
- **Uniform AST (`ASTNode`):** Defined in `src/ast/ast.h` and `src/ast/ast.c` with `kind`, `line`, `type`, `name`, `tac_name`, `int_val`, `float_val`, up to 4 children `c[0..3]`, and a sibling `next` pointer. Supports indented text printing (`ast_print`) and JSON export (`ast_print_json`).

---

## 7. Phase 3 — Semantic Analysis & Symbol Table (`src/semantic/`, `src/symbol_table/`)
- **Scoped Symbol Table:** Parent-linked `Scope` nodes (`global` → class/function → nested blocks) plus a chronological list (`all_scopes_head`) retaining exited scopes so out-of-scope uses are reported as scope violations citing the original declaration line.
- **Static Checks:** Validates undeclared identifiers, same-scope redeclarations, scope violations, numeric/boolean operator rules, `if`/`while`/`for` boolean conditions, array index types, function argument counts/types, and return types. Allows `int` → `float` widening on assignments, initializers, arguments, and returns.
- **Shadowed Variable Disambiguation:** Each `SymbolEntry` keeps its original `name` for AST, symbol table, and diagnostics, while receiving a unique `tac_name` (`x`, `x_1`, `x_2`, ...) whenever a local shadows an outer variable or collides with a local in another function.

---

## 8. Phase 4 — Intermediate Code Generation (`src/tac/tac.c`)
- Traverses the type-annotated AST to produce a linear linked list of `TACInstr` instructions (`assign`, `binary`, `unary`, `label`, `goto`, `ifFalse`, `print`, `read`, `param`, `call`, `return`, `funcBegin`, `funcEnd`) with temporaries (`t1`, `t2`, ...) and labels (`L1`, `L2`, ...).
- Uses disambiguated `tac_name` identifiers so shadowed variables and cross-function locals never overwrite each other.
- Emits element-wise assignments (`a[0] = ...`, `a[1] = ...`) for array initializers, and lowers `if`, `if-else`, `while`, `for`, `++`/`--`, and function calls cleanly.

---

## 9. Phase 5 — Code Optimization (`src/optimizer/optimizer.c`)
Clones the raw TAC and runs up to 6 fixed-point iterations of three optimization passes, recording human-readable pass notes and before/after instruction counts:
1. **Constant Folding & Algebraic Simplification (`fold_constants`):** Evaluates constant integer expressions (`2 + 3 → 5`, unary `-`, comparisons) and simplifies identities (`x + 0 → x`, `x - 0 → x`, `x * 1 → x`, `x / 1 → x`, `x * 0 → 0`).
2. **Copy Propagation (`propagate_copies`):** Replaces single-use temporary copies (`t1 = v; dst = t1` → `dst = v`).
3. **Dead Code Elimination (`eliminate_dead_code`):** Removes unused temporary assignments and unreachable instructions immediately following `goto` or `return` until the next label or function boundary.

---

## 10. Phase 6 — Target Code Generation (`src/codegen/codegen.c`)
Translates optimized TAC into **x86-64 NASM assembly** targeting the **System V AMD64 ABI**:
- **Stack Frames & Recursion:** Allocates 16-byte-aligned stack frames (`[rbp - offset]`) per function for parameters, locals, local arrays (`8 * array_size` bytes), and temporaries so recursive functions preserve each call's state; only true top-level globals are placed in `section .data`.
- **Calling Convention:** Saves incoming parameters from `rdi, rsi, rdx, rcx, r8, r9` (integers/pointers), `xmm0..xmm7` (floats), and `[rbp + 16 + ...]` (stack overflow), and passes arguments in the matching registers/stack slots with 16-byte stack alignment at `call`.
- **Arrays:** Computes indexed element addresses with `lea` + scaled index addressing (`[r10 + r11*8]`).
- **Floating-Point (SSE):** Stores float literals in `.data` and emits SSE scalar double instructions (`movsd`, `addsd`, `subsd`, `mulsd`, `divsd`, `ucomisd`, `cvtsi2sd`, `xorpd`).
- **Strings & I/O:** Pools string literals in `.data` and loads their addresses via `lea`; selects `fmt_int`, `fmt_float`, or `fmt_str` (with `eax = 1` for float varargs and `xor eax, eax` otherwise) for `printf` and `fmt_in_i` / `fmt_in_f` for `scanf`.

---

## 11. Testing Summary
Automated tests under `tests/` are run via `mingw32-make test` (`tests/run_tests.ps1`) or `make test` (`tests/run_tests.sh`), checking both default output (against `.expected.txt`) and `--all` output (verifying optimized TAC and x86-64 assembly for every valid case):

| Test File | Category | Expected Result |
|-----------|----------|-----------------|
| `tests/valid/test_valid_full.mc` | Loops, branches, mixed int/float arithmetic, nested block | Exit 0; AST, Symbol Table, TAC, Optimized TAC, x86-64 Assembly |
| `tests/valid/test_valid_shadowing.mc` | Nested block shadowing & cross-function same-named locals | Exit 0; unique TAC names (`x`, `x_1`, `x_2`) & distinct stack slots |
| `tests/valid/test_valid_arrays.mc` | Array initializer list, indexed read & write | Exit 0; element-wise init TAC & scaled `[r10 + r11*8]` assembly |
| `tests/valid/test_valid_recursion.mc` | Recursive function with parameter, float SSE, string `print` | Exit 0; stack-frame recursion, `movsd`/`addsd`, `.data` string pool |
| `tests/invalid/test_lex_error.mc` | Lexical errors (`@`, `#`, `$`) | Exit 1; lexical errors with line numbers |
| `tests/invalid/test_syntax_error.mc` | Syntax errors + recovery | Exit 1; syntax errors reported across statements |
| `tests/invalid/test_sem_undeclared.mc` | Semantic: Undeclared variables | Exit 1; undeclared errors |
| `tests/invalid/test_sem_redeclaration.mc` | Semantic: Same-scope redeclaration | Exit 1; redeclaration errors |
| `tests/invalid/test_sem_scope_violation.mc` | Semantic: Out-of-scope variable access | Exit 1; scope violation citing declaration line |
| `tests/invalid/test_sem_type_mismatch.mc` | Semantic: Type mismatch | Exit 1; type mismatch diagnostics |
| `tests/invalid/test_sem_invalid_assign.mc` | Semantic: Invalid assignment | Exit 1; assignment type errors |
| `tests/invalid/test_sem_invalid_expr.mc` | Semantic: Invalid expressions | Exit 1; operator type errors |

---

## 12. Conclusion
This project integrates all six phases of a compiler—Flex lexical analysis, conflict-free Bison parsing, AST construction, block-scoped semantic analysis with variable disambiguation, TAC generation, multi-pass TAC optimization, and System V AMD64 x86-64 assembly generation—alongside a Next.js web interface and TypeScript fallback engine for interactive inspection.

---

## 13. References
1. Alfred V. Aho, Monica S. Lam, Ravi Sethi, Jeffrey D. Ullman — *Compilers: Principles, Techniques, and Tools* (2nd Edition, Dragon Book).
2. John Levine — *flex & bison*, O'Reilly Media.
3. GNU Bison Manual — https://www.gnu.org/software/bison/manual/
4. Flex Manual — https://westes.github.io/flex/manual/
5. System V Application Binary Interface (AMD64 Architecture Processor Supplement).
6. Metropolitan University CSE — *Compiler Construction Lab Project Manual*.
