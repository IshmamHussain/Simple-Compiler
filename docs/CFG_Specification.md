# Formal Context-Free Grammar (CFG) Specification

This document defines the formal Context-Free Grammar $G = (V, \Sigma, R, S)$ for the C, C++, Java, and MiniC subset implemented in `src/parser/parser.y` and `src/lexer/lexer.l`.

## 1. Terminals ($\Sigma$)

- **Types & Keywords:** `int`, `float`, `double`, `bool`, `boolean`, `char`, `void`, `String`, `string`, `Scanner`, `new`, `if`, `else`, `while`, `for`, `return`, `print`, `printf`, `scanf`, `cout`, `cin`, `endl`, `std`, `System.out.println`, `System.out.print`, `using`, `namespace`, `import`, `package`, `class`, `public`, `private`, `protected`, `static`, `final`, `const`, `true`, `false`
- **Literals & Identifiers:** `INT_LIT`, `FLOAT_LIT`, `BOOL_LIT`, `CHAR_LIT`, `STRING_LIT`, `ID`
- **Operators:** `::`, `<<`, `>>`, `++`, `--`, `+=`, `-=`, `*=`, `/=`, `&&`, `||`, `<=`, `>=`, `==`, `!=`, `+`, `-`, `*`, `/`, `%`, `<`, `>`, `!`, `&`, `=`
- **Delimiters:** `{`, `}`, `(`, `)`, `[`, `]`, `;`, `,`, `.`

*(Preprocessor directives `#include`, `#define`, `#pragma`, `#ifndef`, `#ifdef`, `#endif` and comments `// ...`, `/* ... */` are handled in `src/lexer/lexer.l` and not passed to the parser.)*

## 2. Start Symbol ($S$)

$$S = \text{program}$$

## 3. Production Rules ($R$)

### Top-Level Structure, Classes, and Functions
```bnf
program        -> top_list

top_list       -> ε
                | top_list top_item

top_item       -> 'using' 'namespace' ID ';'
                | 'using' 'namespace' 'std' ';'
                | 'import' import_path ';'
                | 'package' import_path ';'
                | class_decl
                | func_decl
                | stmt

import_path    -> ID
                | import_path '.' ID
                | import_path '.' 'Scanner'
                | import_path '.' '*'

modifier       -> 'public' | 'private' | 'protected'
                | 'static' | 'final' | 'const'

modifier_list  -> modifier
                | modifier_list modifier

class_decl     -> 'class' ID '{' class_members '}'
                | modifier_list 'class' ID '{' class_members '}'

class_members  -> ε
                | class_members class_member

class_member   -> func_decl
                | decl_stmt
                | error ';'

func_decl      -> type_spec ID '(' param_list_opt ')' block
                | modifier_list type_spec ID '(' param_list_opt ')' block

param_list_opt -> ε
                | 'void'
                | param_list

param_list     -> param
                | param_list ',' param

param          -> type_spec ID
                | type_spec '[' ']' ID
                | type_spec ID '[' ']'
```

### Statements & Declarations
```bnf
stmt_list      -> ε
                | stmt_list stmt

stmt           -> decl_stmt
                | assign_stmt
                | if_stmt
                | while_stmt
                | for_stmt
                | return_stmt
                | print_stmt
                | input_stmt
                | expr_stmt
                | block
                | error ';'

block          -> '{' stmt_list '}'

type_spec      -> 'int' | 'float' | 'double' | 'bool'
                | 'char' | 'String' | 'Scanner' | 'void'

decl_stmt      -> type_spec ID ';'
                | type_spec ID '=' expr ';'
                | type_spec ID '[' INT_LIT ']' ';'
                | type_spec ID '[' INT_LIT ']' '=' '{' arg_list '}' ';'
                | type_spec ID '[' ']' '=' '{' arg_list '}' ';'

assign_stmt    -> ID '=' expr ';'
                | ID '[' expr ']' '=' expr ';'
                | ID '+=' expr ';'
                | ID '-=' expr ';'
                | ID '*=' expr ';'
                | ID '/=' expr ';'
                | ID '++' ';'
                | ID '--' ';'
                | '++' ID ';'
                | '--' ID ';'

if_stmt        -> 'if' '(' expr ')' stmt
                | 'if' '(' expr ')' stmt 'else' stmt

while_stmt     -> 'while' '(' expr ')' stmt

for_stmt       -> 'for' '(' for_init_opt ';' for_cond_opt ';' for_update_opt ')' stmt

for_init_opt   -> ε
                | type_spec ID '=' expr
                | ID '=' expr

for_cond_opt   -> ε
                | expr

for_update_opt -> ε
                | ID '=' expr
                | ID '+=' expr
                | ID '-=' expr
                | ID '++'
                | ID '--'
                | '++' ID
                | '--' ID

return_stmt    -> 'return' ';'
                | 'return' expr ';'

print_stmt     -> 'print' expr ';'
                | 'printf' '(' arg_list_opt ')' ';'
                | 'System.out.println' '(' arg_list_opt ')' ';'
                | 'System.out.print' '(' arg_list_opt ')' ';'
                | 'cout' cout_chain ';'
                | 'std' '::' 'cout' cout_chain ';'

cout_chain     -> '<<' cout_item
                | cout_chain '<<' cout_item

cout_item      -> expr
                | 'endl'
                | 'std' '::' 'endl'

input_stmt     -> 'scanf' '(' arg_list_opt ')' ';'
                | 'cin' cin_chain ';'
                | 'std' '::' 'cin' cin_chain ';'

cin_chain      -> '>>' ID
                | cin_chain '>>' ID

expr_stmt      -> ID '(' arg_list_opt ')' ';'

arg_list_opt   -> ε
                | arg_list

arg_list       -> expr
                | arg_list ',' expr
```

### Expressions
```bnf
expr           -> expr '||' expr
                | expr '&&' expr
                | expr '==' expr
                | expr '!=' expr
                | expr '<'  expr
                | expr '>'  expr
                | expr '<=' expr
                | expr '>=' expr
                | expr '+'  expr
                | expr '-'  expr
                | expr '*'  expr
                | expr '/'  expr
                | expr '%'  expr
                | '!' expr
                | '-' expr
                | '&' ID
                | '(' expr ')'
                | INT_LIT
                | FLOAT_LIT
                | BOOL_LIT
                | CHAR_LIT
                | STRING_LIT
                | 'new' 'Scanner' '(' arg_list_opt ')'
                | 'new' ID '(' arg_list_opt ')'
                | ID '.' ID '(' arg_list_opt ')'
                | ID '(' arg_list_opt ')'
                | ID '[' expr ']'
                | ID
```

## 4. Precedence & Disambiguation Summary

Operator precedence and associativity are declared in `src/parser/parser.y` using Bison precedence directives (from lowest to highest):

| Level | Operators | Associativity | Bison Directive |
|------:|-----------|---------------|-----------------|
| 1 (lowest) | `\|\|` | Left | `%left OP_OR_TOK` |
| 2 | `&&` | Left | `%left OP_AND_TOK` |
| 3 | `==`, `!=` | Left | `%left OP_EQ_TOK OP_NE_TOK` |
| 4 | `<`, `>`, `<=`, `>=` | Left | `%left '<' '>' OP_LE_TOK OP_GE_TOK` |
| 5 | `+`, `-` | Left | `%left '+' '-'` |
| 6 | `*`, `/`, `%` | Left | `%left '*' '/' '%'` |
| 7 (highest) | `!`, unary `-` (`UMINUS`), `&` | Right (prefix) | `%right '!' UMINUS '&'` |

- **Dangling-`else` disambiguation:** `%nonassoc LOWER_THAN_ELSE` and `%nonassoc KW_ELSE` bind each `else` to the nearest preceding unmatched `if`.
- **Conflict status:** Bison compiles `src/parser/parser.y` with **0 shift/reduce** and **0 reduce/reduce** conflicts.
