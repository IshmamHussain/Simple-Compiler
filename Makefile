ifeq ($(origin CC),default)
    CC := gcc
endif
CFLAGS  ?= -Wall -Wextra -std=c11 -D_POSIX_C_SOURCE=200809L -g -Isrc -Isrc/ast -Isrc/symbol_table -Isrc/semantic -Isrc/tac -Isrc/optimizer -Isrc/codegen -Ibuild

ifeq ($(OS),Windows_NT)
    FLEX   ?= win_flex
    BISON  ?= win_bison
    TARGET ?= minicc.exe
    MKDIR_BUILD = if not exist build mkdir build
    RM_BUILD    = if exist build rmdir /s /q build
    RM_TARGET   = if exist $(TARGET) del /q $(TARGET)
else
    FLEX   ?= flex
    BISON  ?= bison
    TARGET ?= minicc
    MKDIR_BUILD = mkdir -p build
    RM_BUILD    = rm -rf build
    RM_TARGET   = rm -f $(TARGET)
endif

GEN_PARSER_C = build/parser.tab.c
GEN_PARSER_H = build/parser.tab.h
GEN_LEXER_C  = build/lex.yy.c

OBJS = \
	build/main.o \
	build/ast.o \
	build/symbol_table.o \
	build/semantic.o \
	build/tac.o \
	build/optimizer.o \
	build/codegen.o \
	build/parser.tab.o \
	build/lex.yy.o

.PHONY: all clean test

all: $(TARGET)

$(TARGET): $(OBJS)
	$(CC) $(CFLAGS) -o $@ $(OBJS) -lm

build:
	$(MKDIR_BUILD)

$(GEN_PARSER_C) $(GEN_PARSER_H): src/parser/parser.y | build
	$(BISON) -d -o $(GEN_PARSER_C) src/parser/parser.y

$(GEN_LEXER_C): src/lexer/lexer.l $(GEN_PARSER_H) | build
	$(FLEX) -o $(GEN_LEXER_C) src/lexer/lexer.l

build/main.o: src/main.c src/common.h src/ast/ast.h src/symbol_table/symbol_table.h src/semantic/semantic.h src/tac/tac.h src/optimizer/optimizer.h src/codegen/codegen.h | build
	$(CC) $(CFLAGS) -c src/main.c -o $@

build/ast.o: src/ast/ast.c src/ast/ast.h src/common.h | build
	$(CC) $(CFLAGS) -c src/ast/ast.c -o $@

build/symbol_table.o: src/symbol_table/symbol_table.c src/symbol_table/symbol_table.h src/common.h | build
	$(CC) $(CFLAGS) -c src/symbol_table/symbol_table.c -o $@

build/semantic.o: src/semantic/semantic.c src/semantic/semantic.h src/ast/ast.h src/symbol_table/symbol_table.h src/common.h | build
	$(CC) $(CFLAGS) -c src/semantic/semantic.c -o $@

build/tac.o: src/tac/tac.c src/tac/tac.h src/ast/ast.h src/common.h | build
	$(CC) $(CFLAGS) -c src/tac/tac.c -o $@

build/optimizer.o: src/optimizer/optimizer.c src/optimizer/optimizer.h src/tac/tac.h src/ast/ast.h src/common.h | build
	$(CC) $(CFLAGS) -c src/optimizer/optimizer.c -o $@

build/codegen.o: src/codegen/codegen.c src/codegen/codegen.h src/tac/tac.h src/symbol_table/symbol_table.h src/common.h | build
	$(CC) $(CFLAGS) -c src/codegen/codegen.c -o $@

build/parser.tab.o: $(GEN_PARSER_C) src/ast/ast.h src/common.h | build
	$(CC) $(CFLAGS) -c $(GEN_PARSER_C) -o $@

build/lex.yy.o: $(GEN_LEXER_C) $(GEN_PARSER_H) src/ast/ast.h src/common.h | build
	$(CC) $(CFLAGS) -Wno-sign-compare -Wno-unused-function -c $(GEN_LEXER_C) -o $@

clean:
	$(RM_BUILD)
	$(RM_TARGET)

ifeq ($(OS),Windows_NT)
test: $(TARGET)
	powershell -ExecutionPolicy Bypass -File tests\run_tests.ps1
else
test: $(TARGET)
	bash tests/run_tests.sh
endif
