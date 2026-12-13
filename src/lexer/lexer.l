%{
#include "../common.h"
#include "../ast/ast.h"
#include "parser.tab.h"

int lex_error_count = 0;
int json_mode = 0;
TokenList recorded_tokens = {NULL, NULL, 0};
DiagList  lex_diags       = {NULL, NULL, 0};

static int comment_start_line = 1;

void lexer_reset_records(void) {
    TokenRecord *t = recorded_tokens.head;
    while (t) {
        TokenRecord *next = t->next;
        free(t->type);
        free(t->lexeme);
        free(t);
        t = next;
    }
    recorded_tokens.head = recorded_tokens.tail = NULL;
    recorded_tokens.count = 0;
    diag_free(&lex_diags);
    lex_error_count = 0;
}

static void record_token(const char *type_name, const char *lexeme, int line) {
    TokenRecord *rec = (TokenRecord *)calloc(1, sizeof(TokenRecord));
    if (!rec) return;
    rec->index = ++recorded_tokens.count;
    rec->line = line;
    rec->type = mc_strdup(type_name);
    rec->lexeme = mc_strdup(lexeme);
    if (!recorded_tokens.head) {
        recorded_tokens.head = rec;
        recorded_tokens.tail = rec;
    } else {
        recorded_tokens.tail->next = rec;
        recorded_tokens.tail = rec;
    }
}

static char *unquote_string(const char *raw) {
    size_t len = strlen(raw);
    if (len < 2) return mc_strdup("");
    char *buf = (char *)malloc(len - 1);
    if (!buf) return mc_strdup("");
    size_t j = 0;
    for (size_t i = 1; i + 1 < len; i++) {
        if (raw[i] == '\\' && i + 2 < len) {
            i++;
            switch (raw[i]) {
                case 'n': buf[j++] = '\n'; break;
                case 't': buf[j++] = '\t'; break;
                case 'r': buf[j++] = '\r'; break;
                case '\\': buf[j++] = '\\'; break;
                case '"': buf[j++] = '"'; break;
                default: buf[j++] = raw[i]; break;
            }
        } else {
            buf[j++] = raw[i];
        }
    }
    buf[j] = '\0';
    return buf;
}

static int decode_char_lit(const char *raw) {
    if (!raw || raw[0] != '\'') return 0;
    if (raw[1] == '\\' && raw[2] != '\0') {
        switch (raw[2]) {
            case 'n':  return '\n';
            case 't':  return '\t';
            case 'r':  return '\r';
            case '0':  return '\0';
            case '\\': return '\\';
            case '\'': return '\'';
            case '"':  return '"';
            default:   return (unsigned char)raw[2];
        }
    }
    return (unsigned char)raw[1];
}

#define EMIT(tok, name) do { record_token((name), yytext, yylineno); return (tok); } while (0)
%}

%option yylineno
%option noyywrap
%option nounput
%option noinput

%x COMMENT

DIGIT       [0-9]
LETTER      [a-zA-Z_]
ID          {LETTER}({LETTER}|{DIGIT})*
INT_LIT     {DIGIT}+
FLOAT_LIT   {DIGIT}+"."{DIGIT}+
STR_LIT     \"([^\\\"\r\n]|\\.)*\"
CHR_LIT     \'([^\\\'\r\n]|\\.)\'

%%

[ \t\r\n]+              { /* Discard whitespace */ }
"//".*                  { /* Discard single-line comment */ }

"/*"                    { comment_start_line = yylineno; BEGIN(COMMENT); }
<COMMENT>"*/"           { BEGIN(INITIAL); }
<COMMENT>\n             { /* Tracked by yylineno */ }
<COMMENT>.              { /* Consume comment content */ }
<COMMENT><<EOF>>        {
                            char msg[128];
                            snprintf(msg, sizeof(msg), "Unterminated block comment");
                            diag_add(&lex_diags, comment_start_line, msg);
                            if (!json_mode) {
                                fprintf(stderr, "Lexical Error (line %d): %s\n", comment_start_line, msg);
                            }
                            lex_error_count++;
                            BEGIN(INITIAL);
                            return 0;
                        }

^[ \t]*#[ \t]*(include|define|pragma|ifndef|ifdef|endif)[^\r\n]* {
                            record_token("PREPROC", yytext, yylineno);
                        }

"System.out.println"    { EMIT(KW_SYS_PRINTLN, "KW_SYS_PRINTLN"); }
"System.out.print"      { EMIT(KW_SYS_PRINT, "KW_SYS_PRINT"); }
"System.in"             { yylval.str_val = mc_strdup("System.in"); EMIT(ID, "ID"); }

"int"                   { EMIT(KW_INT, "KW_INT"); }
"float"                 { EMIT(KW_FLOAT, "KW_FLOAT"); }
"double"                { EMIT(KW_DOUBLE, "KW_DOUBLE"); }
"bool"                  { EMIT(KW_BOOL, "KW_BOOL"); }
"boolean"               { EMIT(KW_BOOL, "KW_BOOLEAN"); }
"char"                  { EMIT(KW_CHAR, "KW_CHAR"); }
"void"                  { EMIT(KW_VOID, "KW_VOID"); }
"String"                { EMIT(KW_STRING, "KW_STRING"); }
"string"                { EMIT(KW_STRING, "KW_STRING"); }
"Scanner"               { EMIT(KW_SCANNER, "KW_SCANNER"); }
"new"                   { EMIT(KW_NEW, "KW_NEW"); }

"if"                    { EMIT(KW_IF, "KW_IF"); }
"else"                  { EMIT(KW_ELSE, "KW_ELSE"); }
"while"                 { EMIT(KW_WHILE, "KW_WHILE"); }
"for"                   { EMIT(KW_FOR, "KW_FOR"); }
"return"                { EMIT(KW_RETURN, "KW_RETURN"); }
"print"                 { EMIT(KW_PRINT, "KW_PRINT"); }
"printf"                { EMIT(KW_PRINTF, "KW_PRINTF"); }
"scanf"                 { EMIT(KW_SCANF, "KW_SCANF"); }
"cout"                  { EMIT(KW_COUT, "KW_COUT"); }
"cin"                   { EMIT(KW_CIN, "KW_CIN"); }
"endl"                  { EMIT(KW_ENDL, "KW_ENDL"); }
"std"                   { EMIT(KW_STD, "KW_STD"); }
"using"                 { EMIT(KW_USING, "KW_USING"); }
"namespace"             { EMIT(KW_NAMESPACE, "KW_NAMESPACE"); }
"import"                { EMIT(KW_IMPORT, "KW_IMPORT"); }
"package"               { EMIT(KW_PACKAGE, "KW_PACKAGE"); }
"class"                 { EMIT(KW_CLASS, "KW_CLASS"); }
"public"                { EMIT(KW_PUBLIC, "KW_PUBLIC"); }
"private"               { EMIT(KW_PRIVATE, "KW_PRIVATE"); }
"protected"             { EMIT(KW_PROTECTED, "KW_PROTECTED"); }
"static"                { EMIT(KW_STATIC, "KW_STATIC"); }
"final"                 { EMIT(KW_FINAL, "KW_FINAL"); }
"const"                 { EMIT(KW_CONST, "KW_CONST"); }

"true"                  { yylval.int_val = 1; EMIT(BOOL_LIT, "BOOL_LIT"); }
"false"                 { yylval.int_val = 0; EMIT(BOOL_LIT, "BOOL_LIT"); }

"::"                    { EMIT(OP_SCOPE, "OP_SCOPE"); }
"<<"                    { EMIT(OP_SHL, "OP_SHL"); }
">>"                    { EMIT(OP_SHR, "OP_SHR"); }
"++"                    { EMIT(OP_INC, "OP_INC"); }
"--"                    { EMIT(OP_DEC, "OP_DEC"); }
"+="                    { EMIT(OP_ADD_ASSIGN, "OP_ADD_ASSIGN"); }
"-="                    { EMIT(OP_SUB_ASSIGN, "OP_SUB_ASSIGN"); }
"*="                    { EMIT(OP_MUL_ASSIGN, "OP_MUL_ASSIGN"); }
"/="                    { EMIT(OP_DIV_ASSIGN, "OP_DIV_ASSIGN"); }
"&&"                    { EMIT(OP_AND_TOK, "OP_AND"); }
"||"                    { EMIT(OP_OR_TOK, "OP_OR"); }
"<="                    { EMIT(OP_LE_TOK, "OP_LE"); }
">="                    { EMIT(OP_GE_TOK, "OP_GE"); }
"=="                    { EMIT(OP_EQ_TOK, "OP_EQ"); }
"!="                    { EMIT(OP_NE_TOK, "OP_NE"); }

"+"                     { EMIT('+', "OP_ADD"); }
"-"                     { EMIT('-', "OP_SUB"); }
"*"                     { EMIT('*', "OP_MUL"); }
"/"                     { EMIT('/', "OP_DIV"); }
"%"                     { EMIT('%', "OP_MOD"); }
"<"                     { EMIT('<', "OP_LT"); }
">"                     { EMIT('>', "OP_GT"); }
"!"                     { EMIT('!', "OP_NOT"); }
"&"                     { EMIT('&', "OP_ADDR"); }
"="                     { EMIT('=', "OP_ASSIGN"); }
","                     { EMIT(',', "DELIM_COMMA"); }
"."                     { EMIT('.', "DELIM_DOT"); }

"{"                     { EMIT('{', "DELIM_LBRACE"); }
"}"                     { EMIT('}', "DELIM_RBRACE"); }
"("                     { EMIT('(', "DELIM_LPAREN"); }
")"                     { EMIT(')', "DELIM_RPAREN"); }
"["                     { EMIT('[', "DELIM_LBRACKET"); }
"]"                     { EMIT(']', "DELIM_RBRACKET"); }
";"                     { EMIT(';', "DELIM_SEMI"); }

{STR_LIT}               { yylval.str_val = unquote_string(yytext); EMIT(STRING_LIT, "STRING_LIT"); }
{CHR_LIT}               { yylval.int_val = decode_char_lit(yytext); EMIT(CHAR_LIT, "CHAR_LIT"); }
{FLOAT_LIT}             { yylval.float_val = strtod(yytext, NULL); EMIT(FLOAT_LIT, "FLOAT_LIT"); }
{INT_LIT}               { yylval.int_val = atoi(yytext); EMIT(INT_LIT, "INT_LIT"); }
{ID}                    { yylval.str_val = mc_strdup(yytext); EMIT(ID, "ID"); }

.                       {
                            char msg[128];
                            snprintf(msg, sizeof(msg), "Invalid character/token '%s'", yytext);
                            diag_add(&lex_diags, yylineno, msg);
                            if (!json_mode) {
                                fprintf(stderr, "Lexical Error (line %d): %s\n", yylineno, msg);
                            }
                            lex_error_count++;
                        }

%%
