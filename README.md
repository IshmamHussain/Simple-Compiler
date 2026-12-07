# De Compiler (Flex, Bison & Next.js)

An individual Compiler Construction Lab project implementing a **6-phase compiler** for **C, C++, Java, and MiniC** subsets using **Flex**, **Bison**, and **C (C11)**, paired with a **Next.js** web interface that displays all 6 phases and executes programs with optional `stdin`.

- **Author:** Ishmam Hussain
- **Repository:** https://github.com/IshmamHussain/Simple-Compiler

---

## Compiler Phases

1. **Lexical Analysis (`src/lexer/lexer.l`):** Tokenizes keywords, identifiers, literals, operators, delimiters, and preprocessor directives; strips comments/whitespace and reports invalid tokens with line numbers.
2. **Syntax Analysis & AST (`src/parser/parser.y`, `src/ast/ast.h`, `src/ast/ast.c`):** LALR(1) Bison grammar with operator precedence (`%left`/`%right`), dangling-`else` resolution, error recovery, and `ASTNode` tree construction.
3. **Semantic Analysis & Symbol Table (`src/semantic/`, `src/symbol_table/`):** Validates variable/function declarations, nested block scoping, type compatibility, function arguments, and return types.
4. **Intermediate Code Generation (`src/tac/`):** Generates linear Three Address Code (TAC) with temporaries (`t1`, `t2`, ...) and labels (`L1`, `L2`, ...).
5. **Code Optimization (`src/optimizer/`):** Performs constant folding, algebraic simplification, copy propagation, and dead code elimination.
6. **Target Code Generation (`src/codegen/`):** Translates optimized TAC into x86-64 NASM-style assembly.

---

## Project Structure

```text
.
├── docs/
│   ├── CFG_Specification.md
│   ├── Project_Report.md
│   └── Viva_Guide.md
├── src/
│   ├── common.h
│   ├── main.c
│   ├── lexer/lexer.l
│   ├── parser/parser.y
│   ├── ast/
│   ├── symbol_table/
│   ├── semantic/
│   ├── tac/
│   ├── optimizer/
│   └── codegen/
├── web/                  # Next.js web UI + /api/compile
├── examples/             # Sample C, C++, Java, and MiniC programs
├── tests/                # Valid & invalid test cases + runners
└── Makefile
```

---

## Build & Run

### 1. Build the Flex & Bison Compiler
- **Windows (MinGW + win_flex_bison):**
  ```powershell
  mingw32-make
  ```
- **Linux (Ubuntu/Debian with `gcc`, `flex`, `bison`, `make`):**
  ```bash
  make
  ```

### 2. Run the Web App (Local or Vercel)
```bash
cd web
npm install
npm run dev
```
Open `http://localhost:3000` in your browser. Locally it runs the compiled Flex/Bison binary (`minicc`) + `gcc`/`g++`/`java`; when deployed to **Vercel** (set Root Directory to `web`), it automatically uses the built-in TypeScript 6-phase engine and AST interpreter in `web/src/lib/compiler/`.

### 3. Run via CLI or Test Suite
```powershell
# Run all 6 phases on a file
.\minicc.exe --all examples\demo.c

# Run automated tests
mingw32-make test   # or `make test` on Linux
```
