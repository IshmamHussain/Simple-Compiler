export type SourceLanguage = "c" | "cpp" | "java" | "minicc";

export type PhaseId =
  | "lexical"
  | "syntax"
  | "semantic"
  | "intermediate"
  | "optimization"
  | "codegen";

export type PhaseStatus = "passed" | "failed" | "blocked";

export interface DiagnosticItem {
  line: number;
  message: string;
}

export interface TokenItem {
  index: number;
  line: number;
  type: string;
  lexeme: string;
}

export interface AstNodeJson {
  kind: string;
  label: string;
  line: number;
  type: string;
  children: AstNodeJson[];
}

export interface SymbolItem {
  name: string;
  kind: string;
  type: string;
  scope: string;
  depth: number;
  line: number;
}

export interface ExecutionResult {
  status: "ok" | "compile_error" | "runtime_error" | "timeout" | "skipped";
  stdout: string;
  stderr: string;
  exitCode: number | null;
  execMs?: number;
}

export interface CompileResult {
  success: boolean;
  language: SourceLanguage;
  durationMs?: number;
  error?: string;
  execution?: ExecutionResult;
  phases: {
    lexical: {
      status: PhaseStatus;
      tokenCount: number;
      lineCount: number;
      errors: DiagnosticItem[];
      tokens: TokenItem[];
    };
    syntax: {
      status: PhaseStatus;
      errors: DiagnosticItem[];
      ast: AstNodeJson | null;
    };
    semantic: {
      status: PhaseStatus;
      errors: DiagnosticItem[];
      symbolTable: SymbolItem[];
    };
    intermediate: {
      status: PhaseStatus;
      instructionCount: number;
      tac: string[];
    };
    optimization: {
      status: PhaseStatus;
      beforeCount: number;
      afterCount: number;
      reductionPct: number;
      passes: string[];
      tac: string[];
    };
    codegen: {
      status: PhaseStatus;
      target: string;
      lineCount: number;
      assembly: string[];
    };
  };
}
