%{
#include "../common.h"
#include "../ast/ast.h"

extern int yylex(void);
extern int yylineno;
extern int json_mode;

int syntax_error_count = 0;
DiagList syntax_diags = {NULL, NULL, 0};
ASTNode *ast_root = NULL;

void yyerror(const char *msg);

static char *join_dotted(char *prefix, const char *seg) {
    size_t len = strlen(prefix) + strlen(seg) + 2;
    char *res = (char *)malloc(len);
    if (!res) exit(EXIT_FAILURE);
    snprintf(res, len, "%s.%s", prefix, seg);
    free(prefix);
    return res;
}

static ASTNode *make_compound_assign(char *name, const char *op, ASTNode *rhs, int line) {
    ASTNode *var = ast_new(AST_VAR, line);
    var->name = mc_strdup(name);
    ASTNode *bin = ast_make_binop(op, var, rhs, line);
    ASTNode *res = ast_make_assign(name, bin, line);
    free(name);
    return res;
}

static ASTNode *make_inc_dec(char *name, int is_inc, int line) {
    ASTNode *n = ast_new(AST_INC_DEC, line);
    n->name = name;
    n->int_val = is_inc;
    return n;
}
%}

%define parse.error verbose

%union {
    int int_val;
    double float_val;
    char *str_val;
    DataType data_type;
    ASTNode *node;
}

/* Types & Keywords */
%token KW_INT KW_FLOAT KW_DOUBLE KW_BOOL KW_CHAR KW_VOID KW_STRING KW_SCANNER KW_NEW
%token KW_IF KW_ELSE KW_WHILE KW_FOR KW_RETURN
%token KW_PRINT KW_PRINTF KW_SCANF KW_COUT KW_CIN KW_ENDL KW_STD
%token KW_SYS_PRINTLN KW_SYS_PRINT
%token KW_USING KW_NAMESPACE KW_IMPORT KW_PACKAGE KW_CLASS
%token KW_PUBLIC KW_PRIVATE KW_PROTECTED KW_STATIC KW_FINAL KW_CONST

/* Literals & Identifiers */
%token <int_val>   INT_LIT BOOL_LIT CHAR_LIT
%token <float_val> FLOAT_LIT
%token <str_val>   STRING_LIT ID

/* Operators */
%token OP_SCOPE OP_SHL OP_SHR OP_INC OP_DEC
%token OP_ADD_ASSIGN OP_SUB_ASSIGN OP_MUL_ASSIGN OP_DIV_ASSIGN
%token OP_AND_TOK OP_OR_TOK OP_LE_TOK OP_GE_TOK OP_EQ_TOK OP_NE_TOK

/* Operator Precedence & Associativity (Lowest -> Highest) */
%left OP_OR_TOK
%left OP_AND_TOK
%left OP_EQ_TOK OP_NE_TOK
%left '<' '>' OP_LE_TOK OP_GE_TOK
%left '+' '-'
%left '*' '/' '%'
%right '!' UMINUS '&'
%nonassoc LOWER_THAN_ELSE
%nonassoc KW_ELSE

%type <node> program top_list top_item class_decl class_members class_member func_decl
%type <node> param_list_opt param_list param stmt_list stmt block
%type <node> decl_stmt assign_stmt if_stmt while_stmt for_stmt for_init_opt for_cond_opt for_update_opt
%type <node> return_stmt print_stmt input_stmt cin_chain cout_chain cout_item expr_stmt
%type <node> arg_list_opt arg_list expr
%type <data_type> type_spec
%type <str_val> import_path

%destructor { free($$); } ID STRING_LIT import_path
%destructor { ast_free($$); } top_list top_item class_decl class_members class_member func_decl param_list_opt param_list param stmt_list stmt block decl_stmt assign_stmt if_stmt while_stmt for_stmt for_init_opt for_cond_opt for_update_opt return_stmt print_stmt input_stmt cin_chain cout_chain cout_item expr_stmt arg_list_opt arg_list expr

%%

program
    : top_list
        {
            ast_root = ast_new(AST_PROGRAM, 1);
            ast_root->c[0] = $1;
            $$ = NULL;
        }
    ;

top_list
    : /* empty */        { $$ = NULL; }
    | top_list top_item  { $$ = ast_append($1, $2); }
    ;

top_item
    : KW_USING KW_NAMESPACE ID ';'     { $$ = ast_new(AST_USING, yylineno); $$->name = $3; }
    | KW_USING KW_NAMESPACE KW_STD ';' { $$ = ast_new(AST_USING, yylineno); $$->name = mc_strdup("std"); }
    | KW_IMPORT import_path ';'        { $$ = ast_new(AST_IMPORT, yylineno); $$->name = $2; }
    | KW_PACKAGE import_path ';'       { $$ = ast_new(AST_IMPORT, yylineno); $$->name = $2; }
    | class_decl { $$ = $1; }
    | func_decl  { $$ = $1; }
    | stmt       { $$ = $1; }
    ;

import_path
    : ID                        { $$ = $1; }
    | import_path '.' ID        { $$ = join_dotted($1, $3); free($3); }
    | import_path '.' KW_SCANNER{ $$ = join_dotted($1, "Scanner"); }
    | import_path '.' '*'       { $$ = join_dotted($1, "*"); }
    ;

modifier
    : KW_PUBLIC | KW_PRIVATE | KW_PROTECTED | KW_STATIC | KW_FINAL | KW_CONST
    ;

modifier_list
    : modifier
    | modifier_list modifier
    ;

class_decl
    : KW_CLASS ID '{' class_members '}'
        { $$ = ast_new(AST_CLASS, yylineno); $$->name = $2; $$->c[0] = $4; }
    | modifier_list KW_CLASS ID '{' class_members '}'
        { $$ = ast_new(AST_CLASS, yylineno); $$->name = $3; $$->c[0] = $5; }
    ;

class_members
    : /* empty */                  { $$ = NULL; }
    | class_members class_member   { $$ = ast_append($1, $2); }
    ;

class_member
    : func_decl   { $$ = $1; }
    | decl_stmt   { $$ = $1; }
    | error ';'   { yyerrok; $$ = NULL; }
    ;

func_decl
    : type_spec ID '(' param_list_opt ')' block
        { $$ = ast_make_func($1, $2, $4, $6, yylineno); free($2); }
    | modifier_list type_spec ID '(' param_list_opt ')' block
        { $$ = ast_make_func($2, $3, $5, $7, yylineno); free($3); }
    ;

param_list_opt
    : /* empty */  { $$ = NULL; }
    | KW_VOID      { $$ = NULL; }
    | param_list   { $$ = $1; }
    ;

param_list
    : param                 { $$ = $1; }
    | param_list ',' param  { $$ = ast_append($1, $3); }
    ;

param
    : type_spec ID          { $$ = ast_new(AST_PARAM, yylineno); $$->type = $1; $$->name = $2; }
    | type_spec '[' ']' ID  { $$ = ast_new(AST_PARAM, yylineno); $$->type = $1; $$->name = $4; $$->int_val = 1; }
    | type_spec ID '[' ']'  { $$ = ast_new(AST_PARAM, yylineno); $$->type = $1; $$->name = $2; $$->int_val = 1; }
    ;

stmt_list
    : /* empty */     { $$ = NULL; }
    | stmt_list stmt  { $$ = ast_append($1, $2); }
    ;

stmt
    : decl_stmt   { $$ = $1; }
    | assign_stmt { $$ = $1; }
    | if_stmt     { $$ = $1; }
    | while_stmt  { $$ = $1; }
    | for_stmt    { $$ = $1; }
    | return_stmt { $$ = $1; }
    | print_stmt  { $$ = $1; }
    | input_stmt  { $$ = $1; }
    | expr_stmt   { $$ = $1; }
    | block       { $$ = $1; }
    | error ';'   { yyerrok; $$ = NULL; }
    ;

block
    : '{' stmt_list '}' { $$ = ast_new(AST_BLOCK, yylineno); $$->c[0] = $2; }
    ;

type_spec
    : KW_INT     { $$ = TYPE_INT; }
    | KW_FLOAT   { $$ = TYPE_FLOAT; }
    | KW_DOUBLE  { $$ = TYPE_FLOAT; }
    | KW_BOOL    { $$ = TYPE_BOOL; }
    | KW_CHAR    { $$ = TYPE_CHAR; }
    | KW_STRING  { $$ = TYPE_STRING; }
    | KW_SCANNER { $$ = TYPE_OBJECT; }
    | KW_VOID    { $$ = TYPE_VOID; }
    ;

decl_stmt
    : type_spec ID ';'                 { $$ = ast_make_decl($1, $2, NULL, yylineno); free($2); }
    | type_spec ID '=' expr ';'        { $$ = ast_make_decl($1, $2, $4, yylineno); free($2); }
    | type_spec ID '[' INT_LIT ']' ';' { $$ = ast_new(AST_ARRAY_DECL, yylineno); $$->type = $1; $$->name = $2; $$->int_val = $4; }
    | type_spec ID '[' INT_LIT ']' '=' '{' arg_list '}' ';'
        {
            $$ = ast_new(AST_ARRAY_DECL, yylineno);
            $$->type = $1; $$->name = $2; $$->int_val = $4; $$->c[0] = $8;
        }
    | type_spec ID '[' ']' '=' '{' arg_list '}' ';'
        {
            int cnt = 0;
            for (ASTNode *x = $7; x; x = x->next) cnt++;
            $$ = ast_new(AST_ARRAY_DECL, yylineno);
            $$->type = $1; $$->name = $2; $$->int_val = cnt; $$->c[0] = $7;
        }
    ;

assign_stmt
    : ID '=' expr ';'           { $$ = ast_make_assign($1, $3, yylineno); free($1); }
    | ID '[' expr ']' '=' expr ';'
        {
            $$ = ast_new(AST_ARRAY_ASSIGN, yylineno);
            $$->name = $1; $$->c[0] = $3; $$->c[1] = $6;
        }
    | ID OP_ADD_ASSIGN expr ';' { $$ = make_compound_assign($1, "+", $3, yylineno); }
    | ID OP_SUB_ASSIGN expr ';' { $$ = make_compound_assign($1, "-", $3, yylineno); }
    | ID OP_MUL_ASSIGN expr ';' { $$ = make_compound_assign($1, "*", $3, yylineno); }
    | ID OP_DIV_ASSIGN expr ';' { $$ = make_compound_assign($1, "/", $3, yylineno); }
    | ID OP_INC ';'             { $$ = make_inc_dec($1, 1, yylineno); }
    | ID OP_DEC ';'             { $$ = make_inc_dec($1, 0, yylineno); }
    | OP_INC ID ';'             { $$ = make_inc_dec($2, 1, yylineno); }
    | OP_DEC ID ';'             { $$ = make_inc_dec($2, 0, yylineno); }
    ;

if_stmt
    : KW_IF '(' expr ')' stmt %prec LOWER_THAN_ELSE { $$ = ast_make_if($3, $5, NULL, $3 ? $3->line : yylineno); }
    | KW_IF '(' expr ')' stmt KW_ELSE stmt          { $$ = ast_make_if($3, $5, $7, $3 ? $3->line : yylineno); }
    ;

while_stmt
    : KW_WHILE '(' expr ')' stmt { $$ = ast_make_while($3, $5, $3 ? $3->line : yylineno); }
    ;

for_stmt
    : KW_FOR '(' for_init_opt ';' for_cond_opt ';' for_update_opt ')' stmt
        { $$ = ast_make_for($3, $5, $7, $9, yylineno); }
    ;

for_init_opt
    : /* empty */            { $$ = NULL; }
    | type_spec ID '=' expr  { $$ = ast_make_decl($1, $2, $4, yylineno); free($2); }
    | ID '=' expr            { $$ = ast_make_assign($1, $3, yylineno); free($1); }
    ;

for_cond_opt
    : /* empty */ { $$ = NULL; }
    | expr        { $$ = $1; }
    ;

for_update_opt
    : /* empty */           { $$ = NULL; }
    | ID '=' expr           { $$ = ast_make_assign($1, $3, yylineno); free($1); }
    | ID OP_ADD_ASSIGN expr { $$ = make_compound_assign($1, "+", $3, yylineno); }
    | ID OP_SUB_ASSIGN expr { $$ = make_compound_assign($1, "-", $3, yylineno); }
    | ID OP_INC             { $$ = make_inc_dec($1, 1, yylineno); }
    | ID OP_DEC             { $$ = make_inc_dec($1, 0, yylineno); }
    | OP_INC ID             { $$ = make_inc_dec($2, 1, yylineno); }
    | OP_DEC ID             { $$ = make_inc_dec($2, 0, yylineno); }
    ;

return_stmt
    : KW_RETURN ';'       { $$ = ast_new(AST_RETURN, yylineno); }
    | KW_RETURN expr ';'  { $$ = ast_new(AST_RETURN, yylineno); $$->c[0] = $2; }
    ;

print_stmt
    : KW_PRINT expr ';'                        { $$ = ast_new(AST_PRINT, yylineno); $$->c[0] = $2; }
    | KW_PRINTF '(' arg_list_opt ')' ';'       { $$ = ast_new(AST_PRINT, yylineno); $$->int_val = 1; $$->c[0] = $3; }
    | KW_SYS_PRINTLN '(' arg_list_opt ')' ';'  { $$ = ast_new(AST_PRINT, yylineno); $$->c[0] = $3; }
    | KW_SYS_PRINT '(' arg_list_opt ')' ';'    { $$ = ast_new(AST_PRINT, yylineno); $$->c[0] = $3; }
    | KW_COUT cout_chain ';'                   { $$ = ast_new(AST_PRINT, yylineno); $$->c[0] = $2; }
    | KW_STD OP_SCOPE KW_COUT cout_chain ';'   { $$ = ast_new(AST_PRINT, yylineno); $$->c[0] = $4; }
    ;

cout_chain
    : OP_SHL cout_item            { $$ = $2; }
    | cout_chain OP_SHL cout_item { $$ = ast_append($1, $3); }
    ;

cout_item
    : expr                    { $$ = $1; }
    | KW_ENDL                 { $$ = ast_new(AST_STRING, yylineno); $$->name = mc_strdup("\\n"); $$->type = TYPE_STRING; }
    | KW_STD OP_SCOPE KW_ENDL { $$ = ast_new(AST_STRING, yylineno); $$->name = mc_strdup("\\n"); $$->type = TYPE_STRING; }
    ;

input_stmt
    : KW_SCANF '(' arg_list_opt ')' ';'       { $$ = ast_new(AST_INPUT, yylineno); $$->c[0] = $3; }
    | KW_CIN cin_chain ';'                    { $$ = ast_new(AST_INPUT, yylineno); $$->c[0] = $2; }
    | KW_STD OP_SCOPE KW_CIN cin_chain ';'    { $$ = ast_new(AST_INPUT, yylineno); $$->c[0] = $4; }
    ;

cin_chain
    : OP_SHR ID           { $$ = ast_new(AST_VAR, yylineno); $$->name = $2; }
    | cin_chain OP_SHR ID { ASTNode *v = ast_new(AST_VAR, yylineno); v->name = $3; $$ = ast_append($1, v); }
    ;

expr_stmt
    : ID '(' arg_list_opt ')' ';'
        {
            ASTNode *call = ast_new(AST_CALL, yylineno);
            call->name = $1;
            call->c[0] = $3;
            $$ = ast_new(AST_EXPR_STMT, yylineno);
            $$->c[0] = call;
        }
    ;

arg_list_opt
    : /* empty */ { $$ = NULL; }
    | arg_list    { $$ = $1; }
    ;

arg_list
    : expr              { $$ = $1; }
    | arg_list ',' expr { $$ = ast_append($1, $3); }
    ;

expr
    : expr OP_OR_TOK expr   { $$ = ast_make_binop("||", $1, $3, $1->line); }
    | expr OP_AND_TOK expr  { $$ = ast_make_binop("&&", $1, $3, $1->line); }
    | expr OP_EQ_TOK expr   { $$ = ast_make_binop("==", $1, $3, $1->line); }
    | expr OP_NE_TOK expr   { $$ = ast_make_binop("!=", $1, $3, $1->line); }
    | expr '<' expr         { $$ = ast_make_binop("<",  $1, $3, $1->line); }
    | expr '>' expr         { $$ = ast_make_binop(">",  $1, $3, $1->line); }
    | expr OP_LE_TOK expr   { $$ = ast_make_binop("<=", $1, $3, $1->line); }
    | expr OP_GE_TOK expr   { $$ = ast_make_binop(">=", $1, $3, $1->line); }
    | expr '+' expr         { $$ = ast_make_binop("+",  $1, $3, $1->line); }
    | expr '-' expr         { $$ = ast_make_binop("-",  $1, $3, $1->line); }
    | expr '*' expr         { $$ = ast_make_binop("*",  $1, $3, $1->line); }
    | expr '/' expr         { $$ = ast_make_binop("/",  $1, $3, $1->line); }
    | expr '%' expr         { $$ = ast_make_binop("%",  $1, $3, $1->line); }
    | '!' expr              { $$ = ast_make_unop("!", $2, yylineno); }
    | '-' expr %prec UMINUS { $$ = ast_make_unop("-", $2, yylineno); }
    | '&' ID
        {
            ASTNode *v = ast_new(AST_VAR, yylineno);
            v->name = $2;
            $$ = ast_make_unop("&", v, yylineno);
        }
    | '(' expr ')'          { $$ = $2; }
    | INT_LIT               { $$ = ast_new(AST_INT, yylineno); $$->int_val = $1; $$->type = TYPE_INT; }
    | FLOAT_LIT             { $$ = ast_new(AST_FLOAT, yylineno); $$->float_val = $1; $$->type = TYPE_FLOAT; }
    | BOOL_LIT              { $$ = ast_new(AST_BOOL, yylineno); $$->int_val = $1; $$->type = TYPE_BOOL; }
    | CHAR_LIT              { $$ = ast_new(AST_CHAR, yylineno); $$->int_val = $1; $$->type = TYPE_CHAR; }
    | STRING_LIT            { $$ = ast_new(AST_STRING, yylineno); $$->name = $1; $$->type = TYPE_STRING; }
    | KW_NEW KW_SCANNER '(' arg_list_opt ')'
        { $$ = ast_new(AST_NEW_OBJ, yylineno); $$->name = mc_strdup("Scanner"); $$->c[0] = $4; }
    | KW_NEW ID '(' arg_list_opt ')'
        { $$ = ast_new(AST_NEW_OBJ, yylineno); $$->name = $2; $$->c[0] = $4; }
    | ID '.' ID '(' arg_list_opt ')'
        {
            char *full = join_dotted($1, $3);
            free($3);
            $$ = ast_new(AST_METHOD_CALL, yylineno);
            $$->name = full;
            $$->c[0] = $5;
        }
    | ID '(' arg_list_opt ')'
        { $$ = ast_new(AST_CALL, yylineno); $$->name = $1; $$->c[0] = $3; }
    | ID '[' expr ']'
        { $$ = ast_new(AST_ARRAY_ACCESS, yylineno); $$->name = $1; $$->c[0] = $3; }
    | ID
        { $$ = ast_new(AST_VAR, yylineno); $$->name = $1; }
    ;

%%

void yyerror(const char *msg) {
    syntax_error_count++;
    diag_add(&syntax_diags, yylineno, msg);
    if (!json_mode) {
        fprintf(stderr, "Syntax Error (line %d): %s\n", yylineno, msg);
    }
}
