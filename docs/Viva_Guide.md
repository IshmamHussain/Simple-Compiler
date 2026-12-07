# Viva & Presentation Cheat Sheet

Use this quick guide to explain every file and phase of the compiler clearly to your instructor.

---

## 1. Big Picture: How the 6 Phases Connect

| Phase | File(s) | Input | Output | Main Idea |
|-------|---------|-------|--------|-----------|
| **1. Lexical Analysis** | `src/lexer/lexer.l` | Raw text | Token Stream | Flex regex rules match keywords, IDs, numbers, operators; skips comments/spaces. |
| **2. Syntax Analysis** | `src/parser/parser.y`, `src/ast/ast.c` | Token Stream | AST | Bison checks grammar + operator precedence (`%left`/`%right`), builds `ASTNode` tree. |
| **3. Semantic Analysis** | `src/semantic/semantic.c`, `src/symbol_table/symbol_table.c` | AST | Annotated AST + Symbol Table | Walks AST, manages nested scopes (`global` → `func` → `block`), catches undeclared vars, scope violations, and type mismatches. |
| **4. Intermediate Code** | `src/tac/tac.c` | Annotated AST | Three Address Code (TAC) | Lowers expressions (`t1 = b * 2`) and control flow (`ifFalse`, `goto`, `L1:`) into linear 3-address instructions. |
| **5. Code Optimization** | `src/optimizer/optimizer.c` | Raw TAC | Optimized TAC | Runs Constant Folding (`2 + 3 → 5`), Algebraic Simplification (`x * 1 → x`), Copy Propagation, and Dead Code Elimination. |
| **6. Target Code Gen** | `src/codegen/codegen.c` | Optimized TAC | x86-64 Assembly (NASM) | Emits `.data` variables and `.text` instructions (`mov`, `add`, `cmp`, `je`, `jmp`, `call`). |

* **Driver:** `src/main.c` calls `yyparse()` → `semantic_analyze()` → `tac_generate()` → `optimize_tac()` → `codegen_x86_64()`, and prints either human-readable CLI output or `--json` for the Next.js web app.

---

## 2. How Each File Works (30-Second Explanations)

### `src/lexer/lexer.l` (Flex)
- Uses regular expressions to return tokens (`KW_INT`, `ID`, `INT_LIT`, `OP_ADD`, etc.) to Bison.
- Keywords come **before** `ID` so `int` is `KW_INT`, not an identifier.
- `%x COMMENT` is a start state that consumes `/* ... */` multi-line comments and catches unclosed comments at `<<EOF>>`.
- `record_token()` saves each token so Phase 1 can display the full token table in the web UI.

### `src/parser/parser.y` (Bison)
- `%left` and `%right` define operator precedence (lowest `||` up to highest `* / %` and unary `! -`), keeping the grammar **unambiguous (0 conflicts)**.
- `%nonassoc LOWER_THAN_ELSE` / `KW_ELSE` solves the dangling-`else` problem.
- `error ';'` lets Bison recover after a syntax mistake instead of crashing on the first error.
- Semantic actions build `ASTNode` trees using `ast_new()`, `ast_make_binop()`, `ast_make_if()`, etc.

### `src/ast/ast.h` & `src/ast/ast.c`
- One simple `ASTNode` struct for everything:
  - `kind` (`AST_IF`, `AST_BINOP`, `AST_DECL`, etc.)
  - `line` & `type` (for errors and type inference)
  - `name` / `int_val` / `float_val`
  - `c[0..3]` (up to 4 child trees, e.g. `for` has init, cond, update, body)
  - `next` (links statements inside a block)
- `ast_free()` recursively frees `c[0..3]` and `next`.

### `src/symbol_table/symbol_table.c`
- Each `Scope` has a `parent` pointer (`block#1` → `main#1` → `global`) and a list of `SymbolEntry` items (`name`, `kind`, `type`, `scope_label`, `line_declared`).
- `symtab_enter_scope()` pushes a child scope; `symtab_exit_scope()` steps back to `parent`.
- `symtab_lookup()` walks outward through `parent` scopes; `symtab_lookup_current()` checks only the current block for redeclarations; `symtab_lookup_any_scope()` checks closed blocks so we can report **scope violations**.

### `src/semantic/semantic.c`
- Walks the AST recursively with `check_expr()` and `check_stmt()`:
  - Checks undeclared variables, duplicate declarations in the same scope, and out-of-scope access.
  - Checks type rules (`int` + `float` → `float`, `bool` conditions in `if`/`while`/`for`, no `&&`/`!` on numbers, no `%` on floats, argument counts/types on function calls, return types).

### `src/tac/tac.c`
- `gen_expr()` emits `t1 = a * b` for nested expressions and returns `"t1"`.
- `gen_stmt()` emits labels (`L1:`, `L2:`) and jumps (`ifFalse t1 goto L2`, `goto L1`) for `if`, `if-else`, `while`, and `for`.

### `src/optimizer/optimizer.c`
- Loops 3 passes until nothing changes:
  1. `fold_constants()`: computes constant math (`3 * 4 → 12`) and simplifies identities (`x + 0 → x`, `x * 1 → x`).
  2. `propagate_copies()`: replaces single-use temp copies (`t1 = 12; x = t1` → `x = 12`).
  3. `eliminate_dead_code()`: deletes unused temp assignments and unreachable lines after `goto`/`return`.

### `src/codegen/codegen.c`
- Declares variables and temporaries in `section .data`, then converts each TAC instruction to x86-64 NASM instructions in `section .text` (`mov`, `add`, `sub`, `imul`, `idiv`, `cmp`, `setl`/`setg`/`sete`, `jmp`, `je`, `call`).

---

## 3. Web App Bridge (`web/src/app/api/compile/route.ts`)
- When you click **Compile & Run**, Next.js calls `minicc.exe --json` (for the 6 Flex/Bison phases) and `gcc` / `g++` / `javac + java` (for real `stdin` → `stdout` execution) in parallel with `Promise.all`.
