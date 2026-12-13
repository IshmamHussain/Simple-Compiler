%{
/*
 * Phase 1: Lexical Analyzer (Flex)
 * Scans C / C++ / Java / MiniC source code into tokens for Bison (parser.y).
 */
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
                case 'n':  buf[j++] = '\n'; break;
                case 't':  buf[j++] = '\t'; break;
                case 'r':  buf[j++] = '\r'; break;
                case '\\': buf[j++] = '\\'; break;
                case '"':  buf[j++] = '"';  break;
                default:   buf[j++] = raw[i]; break;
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

[ \t\r\n]+              { /* skip whitespace */ }
"//".*                  { /* skip single-line comment */ }

"/*"                    { comment_start_line = yylineno; BEGIN(COMMENT); }
<COMMENT>"*/"           { BEGIN(INITIAL); }
<COMMENT>\n             { /* line tracked by yylineno */ }
<COMMENT>.              { /* skip comment text */ }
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

"System.out.println"    { record_token("KEYWORD", yytext, yylineno); return SYS_PRINTLN; }
"System.out.print"      { record_token("KEYWORD", yytext, yylineno); return SYS_PRINT; }
"System.in"             { yylval.str_val = mc_strdup("System.in"); record_token("ID", yytext, yylineno); return ID; }

"int"                   { record_token("TYPE", yytext, yylineno); return INT; }
"float"                 { record_token("TYPE", yytext, yylineno); return FLOAT; }
"double"                { record_token("TYPE", yytext, yylineno); return DOUBLE; }
"bool"                  { record_token("TYPE", yytext, yylineno); return BOOL; }
"boolean"               { record_token("TYPE", yytext, yylineno); return BOOL; }
"char"                  { record_token("TYPE", yytext, yylineno); return CHAR; }
"void"                  { record_token("TYPE", yytext, yylineno); return VOID; }
"String"                { record_token("TYPE", yytext, yylineno); return STRING; }
"string"                { record_token("TYPE", yytext, yylineno); return STRING; }
"Scanner"               { record_token("TYPE", yytext, yylineno); return SCANNER; }
"new"                   { record_token("KEYWORD", yytext, yylineno); return NEW; }

"if"                    { record_token("KEYWORD", yytext, yylineno); return IF; }
"else"                  { record_token("KEYWORD", yytext, yylineno); return ELSE; }
"while"                 { record_token("KEYWORD", yytext, yylineno); return WHILE; }
"for"                   { record_token("KEYWORD", yytext, yylineno); return FOR; }
"return"                { record_token("KEYWORD", yytext, yylineno); return RETURN; }
"print"                 { record_token("KEYWORD", yytext, yylineno); return PRINT; }
"printf"                { record_token("KEYWORD", yytext, yylineno); return PRINTF; }
"scanf"                 { record_token("KEYWORD", yytext, yylineno); return SCANF; }
"cout"                  { record_token("KEYWORD", yytext, yylineno); return COUT; }
"cin"                   { record_token("KEYWORD", yytext, yylineno); return CIN; }
"endl"                  { record_token("KEYWORD", yytext, yylineno); return ENDL; }
"std"                   { record_token("KEYWORD", yytext, yylineno); return STD; }
"using"                 { record_token("KEYWORD", yytext, yylineno); return USING; }
"namespace"             { record_token("KEYWORD", yytext, yylineno); return NAMESPACE; }
"import"                { record_token("KEYWORD", yytext, yylineno); return IMPORT; }
"package"               { record_token("KEYWORD", yytext, yylineno); return PACKAGE; }
"class"                 { record_token("KEYWORD", yytext, yylineno); return CLASS; }
"public"                { record_token("KEYWORD", yytext, yylineno); return PUBLIC; }
"private"               { record_token("KEYWORD", yytext, yylineno); return PRIVATE; }
"protected"             { record_token("KEYWORD", yytext, yylineno); return PROTECTED; }
"static"                { record_token("KEYWORD", yytext, yylineno); return STATIC; }
"final"                 { record_token("KEYWORD", yytext, yylineno); return FINAL; }
"const"                 { record_token("KEYWORD", yytext, yylineno); return CONST; }

"true"                  { yylval.int_val = 1; record_token("BOOL_LIT", yytext, yylineno); return BOOL_LIT; }
"false"                 { yylval.int_val = 0; record_token("BOOL_LIT", yytext, yylineno); return BOOL_LIT; }

"::"                    { record_token("OPERATOR", yytext, yylineno); return SCOPE; }
"<<"                    { record_token("OPERATOR", yytext, yylineno); return LSHIFT; }
">>"                    { record_token("OPERATOR", yytext, yylineno); return RSHIFT; }
"++"                    { record_token("OPERATOR", yytext, yylineno); return INC; }
"--"                    { record_token("OPERATOR", yytext, yylineno); return DEC; }
"+="                    { record_token("OPERATOR", yytext, yylineno); return PLUS_ASSIGN; }
"-="                    { record_token("OPERATOR", yytext, yylineno); return MINUS_ASSIGN; }
"*="                    { record_token("OPERATOR", yytext, yylineno); return MUL_ASSIGN; }
"/="                    { record_token("OPERATOR", yytext, yylineno); return DIV_ASSIGN; }
"&&"                    { record_token("OPERATOR", yytext, yylineno); return AND; }
"||"                    { record_token("OPERATOR", yytext, yylineno); return OR; }
"<="                    { record_token("OPERATOR", yytext, yylineno); return LTE; }
">="                    { record_token("OPERATOR", yytext, yylineno); return GTE; }
"=="                    { record_token("OPERATOR", yytext, yylineno); return EQ; }
"!="                    { record_token("OPERATOR", yytext, yylineno); return NEQ; }

[-+*/%=<>!&]            { record_token("OPERATOR", yytext, yylineno); return yytext[0]; }
[(){}\[\];,.]           { record_token("PUNCTUATION", yytext, yylineno); return yytext[0]; }

{STR_LIT}               { yylval.str_val = unquote_string(yytext); record_token("STRING_LIT", yytext, yylineno); return STRING_LIT; }
{CHR_LIT}               { yylval.int_val = decode_char_lit(yytext); record_token("CHAR_LIT", yytext, yylineno); return CHAR_LIT; }
{FLOAT_LIT}             { yylval.float_val = strtod(yytext, NULL); record_token("FLOAT_LIT", yytext, yylineno); return FLOAT_LIT; }
{INT_LIT}               { yylval.int_val = atoi(yytext); record_token("INT_LIT", yytext, yylineno); return INT_LIT; }
{ID}                    { yylval.str_val = mc_strdup(yytext); record_token("ID", yytext, yylineno); return ID; }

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
