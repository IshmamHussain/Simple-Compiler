# PolyCompile — 6-Phase Compiler & Web Studio (Flex & Bison + Next.js)

A multi-language compiler (**C**, **C++**, **Java**, and **MiniC** subsets) built on a **Flex & Bison** C backend with an interactive **Next.js** web UI displaying all **6 classic compiler phases**.

---

## Team Information
> **Note:** Fill in your group details and repository URL before submission.
- **Course:** Compiler Construction Lab (Department of CSE, Metropolitan University, Bangladesh)
- **Team Members:**
  1. `<Member 1 Name>` (`<Student ID>`)
  2. `<Member 2 Name>` (`<Student ID>`)
  3. `<Member 3 Name>` (`<Student ID>`)
- **GitHub Repository:** `https://github.com/IshmamHussain/Simple-Compiler`

---

## Implemented Features

1. **Lexical Analyzer (`src/lexer/lexer.l`):**
   - Recognizes keywords (`int`, `float`, `bool`, `if`, `else`, `while`, `print`, `true`, `false`), identifiers, integer/floating-point/boolean literals, arithmetic/relational/logical operators, and delimiters (`{`, `}`, `(`, `)`, `;`).
   - Discards whitespace, single-line comments (`// ...`), and block comments (`/* ... */`), tracking line numbers accurately via `yylineno` and reporting unterminated block comments or invalid tokens with line numbers.
2. **Syntax Analyzer (`src/parser/parser.y`):**
   - Unambiguous Context-Free Grammar (0 shift/reduce, 0 reduce/reduce conflicts) implemented in Bison.
   - Stratified expression grammar encoding operator precedence and left/right associativity directly in the CFG.
   - Dangling-`else` resolution and statement-level error recovery (`error ';'`) with descriptive syntax error messages (`parse.error verbose`).
3. **Abstract Syntax Tree (`src/ast/ast.h`, `src/ast/ast.c`):**
   - Typed AST nodes (`Program`, `Block`, `DeclNode`, `AssignNode`, `IfNode`, `WhileNode`, `PrintNode`, `BinaryOpNode`, `UnaryOpNode`, literals, `VarNode`).
   - Human-readable indented text printer and optional Graphviz DOT export (`--dot`).
4. **Scoped Symbol Table (`src/symbol_table/symbol_table.h`, `src/symbol_table/symbol_table.c`):**
   - Parent-linked lexical scope chain (`global`, nested `block#N`) storing `Name`, `Type`, `Scope`, `Depth`, and `Line Declared`.
5. **Semantic Analyzer (`src/semantic/semantic.h`, `src/semantic/semantic.c`):**
   - Detects and reports with line numbers:
     - Undeclared variable use
     - Redeclaration in the same scope
     - Scope violations (using a block-local variable outside its block)
     - Type mismatches (e.g., `bool b = 5 + 3.2;`, `int x = 3.14;`, non-boolean `if`/`while` conditions)
     - Invalid assignments
     - Invalid expressions (e.g., logical operators on numeric operands, `%` on floats/booleans, relational operators on booleans)
6. **Intermediate Code Generator (`src/tac/tac.h`, `src/tac/tac.c`):**
   - Emits linear Three Address Code (TAC) with temporaries (`t1`, `t2`, ...) and labels (`L1`, `L2`, ...), handling functions/calls, `for`/`while`/`if-else`, `printf`/`cout`/`System.out.println`/`print`, and expressions.
7. **Code Optimizer (`src/optimizer/optimizer.h`, `src/optimizer/optimizer.c`):**
   - Applies Constant Folding, Algebraic Identity Simplification, Copy Propagation, and Dead Code Elimination, reporting before/after instruction counts and optimization notes.
8. **Target Code Generator (`src/codegen/codegen.h`, `src/codegen/codegen.c`):**
   - Generates x86-64 NASM-style assembly (`.data` and `.text` sections, function frames, register operations, comparisons, jumps, and `printf` calls).
9. **Interactive Web Studio (`web/`):**
   - Next.js + Tailwind CSS + Framer Motion split-pane IDE calling the Flex & Bison binary via `/api/compile` (`--json`), visualizing all 6 compiler phases live.

---

## Project Structure

```text
.
├── docs/
│   ├── CFG_Specification.md
│   └── Project_Report.md
├── src/
│   ├── common.h
│   ├── main.c
│   ├── lexer/lexer.l
│   ├── parser/parser.y
│   ├── ast/ast.h, ast.c
│   ├── symbol_table/symbol_table.h, symbol_table.c
│   ├── semantic/semantic.h, semantic.c
│   └── tac/tac.h, tac.c
├── examples/
│   ├── sample.mc
│   └── nested_scopes.mc
├── tests/
│   ├── valid/
│   ├── invalid/
│   ├── run_tests.sh
│   └── run_tests.ps1
├── Makefile
└── README.md
```

---

## Prerequisites

- **Linux (Ubuntu/Debian):** `gcc`, `flex`, `bison`, `make`
  ```bash
  sudo apt update && sudo apt install -y build-essential flex bison
  ```
- **Windows:** MinGW-w64 `gcc`, `mingw32-make`, and `win_flex_bison` (`win_flex`, `win_bison`)

---

## Build & Run Instructions

### Build
- **Linux:**
  ```bash
  make
  ```
- **Windows (MinGW + win_flex_bison):**
  ```powershell
  mingw32-make
  ```

### Run the Compiler
- **Linux:**
  ```bash
  ./minicc examples/sample.mc
  ```
- **Windows:**
  ```powershell
  .\minicc.exe examples\sample.mc
  ```

#### CLI Options
- `--all` — Print all 6 phases (AST, Symbol Table, TAC, Optimized TAC, x86-64 Assembly).
- `--opt` / `--asm` — Include Phase 5 (Optimization) or Phase 6 (Assembly) output.
- `--json` — Emit structured JSON for all 6 phases (used by the web app).
- `--lang <c|cpp|java|minicc>` — Specify source language label.
- `--tac-only` — Print only the generated Three Address Code.
- `--dot <file.dot>` — Export the AST in Graphviz DOT format (bonus feature).
- `-h`, `--help` — Display usage instructions.

### Run the Interactive Web App (Next.js)
1. Ensure `minicc.exe` (Windows) or `minicc` (Linux) is built in the project root (`mingw32-make` or `make`).
2. Start the web studio:
   ```bash
   cd web
   npm install   # first time only
   npm run dev
   ```
3. Open `http://localhost:3000` in your browser to compile C, C++, Java, or MiniC code and inspect all 6 phases live.

### Run the Automated Test Suite
- **Linux:**
  ```bash
  make test
  ```
- **Windows:**
  ```powershell
  mingw32-make test
  ```

### Clean Build Artifacts
```bash
make clean        # or mingw32-make clean on Windows
```
