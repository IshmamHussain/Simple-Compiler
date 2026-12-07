import { CompileResult, SourceLanguage } from "@/lib/types";
import { tokenizeSource } from "./lexer";
import { astToJson, parseTokens } from "./parser";
import { runSemanticAnalysis } from "./semantic";
import { formatTacInstr, generateTac } from "./tac";
import { optimizeTac } from "./optimizer";
import { generateAssembly } from "./codegen";
import { interpretAst } from "./interpreter";

export function compileInTypeScript(
  code: string,
  language: SourceLanguage,
  stdinText: string
): CompileResult {
  const start = performance.now();

  /* Phase 1: Lexical Analysis */
  const lex = tokenizeSource(code);
  const lexOk = lex.errors.length === 0;

  /* Phase 2: Syntax Analysis & AST */
  const syn = lexOk
    ? parseTokens(lex.tokens)
    : { ast: null, errors: [] };
  const synOk = lexOk && syn.errors.length === 0 && syn.ast !== null;

  /* Phase 3: Semantic Analysis & Symbol Table */
  const sem = synOk
    ? runSemanticAnalysis(syn.ast!)
    : { errors: [], symbolTable: [] };
  const semOk = synOk && sem.errors.length === 0;

  /* Phase 4, 5, 6: TAC -> Optimization -> Assembly + Interpreter execution */
  const tacRes = semOk ? generateTac(syn.ast!) : null;
  const optRes = tacRes ? optimizeTac(tacRes.instrs) : null;
  const asmLines = optRes
    ? generateAssembly(optRes.optimized, sem.symbolTable, tacRes!.tempCount)
    : [];

  const execution = semOk
    ? interpretAst(syn.ast!, stdinText, language)
    : {
        status: "compile_error" as const,
        stdout: "",
        stderr:
          lex.errors[0]?.message ||
          syn.errors[0]?.message ||
          sem.errors[0]?.message ||
          "Compilation failed.",
        exitCode: 1,
      };

  const durationMs = Math.round((performance.now() - start) * 10) / 10;

  return {
    success: semOk,
    language,
    durationMs,
    execution,
    phases: {
      lexical: {
        status: lexOk ? "passed" : "failed",
        tokenCount: lex.tokens.length,
        lineCount: lex.lineCount,
        errors: lex.errors,
        tokens: lex.tokens,
      },
      syntax: {
        status: !lexOk ? "blocked" : synOk ? "passed" : "failed",
        errors: syn.errors,
        ast: synOk ? astToJson(syn.ast) : null,
      },
      semantic: {
        status: !synOk ? "blocked" : semOk ? "passed" : "failed",
        errors: sem.errors,
        symbolTable: sem.symbolTable,
      },
      intermediate: {
        status: tacRes ? "passed" : "blocked",
        instructionCount: tacRes ? tacRes.instrs.length : 0,
        tac: tacRes ? tacRes.instrs.map(formatTacInstr) : [],
      },
      optimization: {
        status: optRes ? "passed" : "blocked",
        beforeCount: optRes ? optRes.beforeCount : 0,
        afterCount: optRes ? optRes.afterCount : 0,
        reductionPct: optRes ? optRes.reductionPct : 0,
        passes: optRes ? optRes.passes : [],
        tac: optRes ? optRes.optimized.map(formatTacInstr) : [],
      },
      codegen: {
        status: optRes ? "passed" : "blocked",
        target: "x86-64 Assembly (NASM)",
        lineCount: asmLines.length,
        assembly: asmLines,
      },
    },
  };
}
