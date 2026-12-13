"use client";

import React, { useState } from "react";
import { AlertTriangle, Check, Copy, Download, Lock } from "lucide-react";
import { CompileResult, DiagnosticItem, PhaseId } from "@/lib/types";
import { AstTreeView } from "./AstTreeView";

function ErrorList({ title, errors }: { title: string; errors: DiagnosticItem[] }) {
  if (!errors || errors.length === 0) return null;
  return (
    <div className="mb-3 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3">
      <div className="flex items-center gap-2 text-xs font-medium text-rose-300 mb-1.5">
        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
        <span>
          {title} ({errors.length})
        </span>
      </div>
      <ul className="space-y-1">
        {errors.map((err, idx) => (
          <li
            key={idx}
            className="text-xs font-mono text-rose-200 flex items-baseline gap-2.5"
          >
            <span className="text-rose-400 shrink-0">L{err.line}</span>
            <span>{err.message}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function BlockedState({ message }: { message: string }) {
  return (
    <div className="flex flex-col items-center justify-center h-full text-center py-10 px-4">
      <Lock className="w-5 h-5 text-[#475569] mb-2" />
      <p className="text-xs text-[#64748b]">{message}</p>
    </div>
  );
}

function CopyAction({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1200);
  };
  return (
    <button
      type="button"
      onClick={copy}
      aria-label="Copy output"
      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs text-[#94a3b8] hover:text-[#f0f4f8] border border-[#1e2532] hover:border-[#2d374a] bg-[#131822] rounded-md transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
    >
      {copied ? (
        <>
          <Check className="w-3.5 h-3.5 text-emerald-400" />
          <span className="text-emerald-400">Copied</span>
        </>
      ) : (
        <>
          <Copy className="w-3.5 h-3.5" />
          <span>Copy</span>
        </>
      )}
    </button>
  );
}

function tokenTypeColor(type: string): string {
  if (type.startsWith("KW_") || type === "KEYWORD" || type === "TYPE") return "text-sky-300";
  if (type === "ID" || type === "IDENTIFIER") return "text-emerald-300";
  if (type.endsWith("_LIT")) return "text-amber-300";
  if (type.startsWith("OP_") || type === "OPERATOR") return "text-violet-300";
  if (type === "PREPROC") return "text-pink-300";
  return "text-[#94a3b8]";
}

function TacLines({ lines }: { lines: string[] }) {
  return (
    <div className="flex-1 overflow-auto font-mono text-xs leading-6 rounded-lg border border-[#1a202c] bg-[#0b0e14] py-2">
      {lines.map((line, i) => {
        const t = line.trim();
        let color = "text-[#e2e8f0]";
        if (t.startsWith("func ")) color = "text-sky-300 font-medium";
        else if (t.endsWith(":")) color = "text-amber-300 font-medium";
        else if (
          t.startsWith("goto ") ||
          t.startsWith("ifFalse ") ||
          t.startsWith("return")
        )
          color = "text-violet-300";
        else if (t.startsWith("print ") || t.startsWith("read ") || t.startsWith("param "))
          color = "text-emerald-300";

        return (
          <div key={i} className="flex gap-3.5 px-3 hover:bg-white/[0.03]">
            <span className="w-6 text-right text-[#475569] select-none shrink-0">
              {i + 1}
            </span>
            <span className={`whitespace-pre ${color}`}>{line}</span>
          </div>
        );
      })}
    </div>
  );
}

function AsmLines({ lines }: { lines: string[] }) {
  return (
    <div className="flex-1 overflow-auto font-mono text-xs leading-6 rounded-lg border border-[#1a202c] bg-[#0b0e14] py-2">
      {lines.map((line, i) => {
        const t = line.trim();
        let color = "text-[#e2e8f0]";
        if (t.startsWith(";")) color = "text-[#64748b] italic";
        else if (
          t.startsWith("section ") ||
          t.startsWith("global ") ||
          t.startsWith("extern ")
        )
          color = "text-sky-300 font-medium";
        else if (t.endsWith(":")) color = "text-amber-300 font-medium";
        else if (t.startsWith("j") || t.startsWith("call") || t === "ret")
          color = "text-violet-300";

        return (
          <div key={i} className="flex gap-3.5 px-3 hover:bg-white/[0.03]">
            <span className="w-7 text-right text-[#475569] select-none shrink-0">
              {i + 1}
            </span>
            <span className={`whitespace-pre ${color}`}>{line}</span>
          </div>
        );
      })}
    </div>
  );
}

function formatKindLabel(kind: string): string {
  switch (kind) {
    case "func":  return "function";
    case "var":   return "variable";
    case "param": return "parameter";
    case "array": return "array";
    case "class": return "class";
    default:      return kind;
  }
}

function SemanticSymbolCards({
  symbols,
  errors,
}: {
  symbols: CompileResult["phases"]["semantic"]["symbolTable"];
  errors: DiagnosticItem[];
}) {
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);

  return (
    <div className="flex flex-col h-full">
      <ErrorList title="Semantic & Type Errors" errors={errors} />

      <div className="flex items-center justify-between pb-2.5 border-b border-[#1a202c]">
        <div className="flex items-center gap-2.5">
          <span className="inline-flex items-center justify-center px-1.5 py-0.5 rounded bg-violet-500/20 border border-violet-500/35 text-violet-300 font-mono text-[11px] font-semibold leading-none">
            03
          </span>
          <h2 className="text-sm font-semibold text-[#f8fafc] tracking-tight">
            Semantic Analysis
          </h2>
        </div>
        <span className="px-2.5 py-0.5 rounded-md bg-[#141923] border border-[#1e2532] text-[11px] font-medium text-[#94a3b8]">
          Front-End
        </span>
      </div>

      <p className="py-2.5 text-xs text-[#94a3b8]">
        Resolves identifier bindings, verifies operator type compatibility, and validates scoped declarations.
      </p>

      <div className="flex-1 overflow-auto space-y-2 pr-0.5">
        {symbols.map((sym, i) => {
          const isSelected = selectedIdx === i;
          return (
            <button
              key={`${sym.name}-${sym.scope}-${i}`}
              type="button"
              onClick={() => setSelectedIdx(isSelected ? null : i)}
              className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg border text-left transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/60 ${
                isSelected
                  ? "border-amber-400/70 bg-amber-500/10 shadow-[0_0_0_1px_rgba(251,191,36,0.16)]"
                  : "border-[#1c2331] bg-[#0c1017] hover:border-amber-400/45 hover:bg-amber-500/[0.05]"
              }`}
            >
              <div className="min-w-0 flex items-center gap-2.5 font-mono text-xs">
                <span className="text-[#e2e8f0] truncate">
                  Declare {formatKindLabel(sym.kind)}{" "}
                  <span className="text-white font-semibold">{sym.name}</span>{" "}
                  <span className="text-[#64748b]">:</span>{" "}
                  <span className="text-[#cbd5e1]">{sym.type}</span>
                </span>
                <span className="hidden sm:inline text-[11px] text-[#64748b] shrink-0">
                  ({sym.scope} &middot; L{sym.line})
                </span>
              </div>
              <span className="shrink-0 px-2 py-0.5 rounded bg-sky-500/15 border border-sky-500/25 text-sky-300 font-mono text-[11px] font-medium">
                {sym.type}
              </span>
            </button>
          );
        })}

        {symbols.length === 0 && (
          <div className="rounded-lg border border-[#1a202c] bg-[#0b0e14] py-8 text-center text-xs text-[#64748b]">
            No symbols declared.
          </div>
        )}
      </div>
    </div>
  );
}

export function PhasePanels({
  phase,
  result,
}: {
  phase: PhaseId;
  result: CompileResult;
}) {
  const { phases } = result;

  if (phase === "lexical") {
    const lex = phases.lexical;
    return (
      <div className="flex flex-col h-full">
        <ErrorList title="Lexical Errors" errors={lex.errors} />
        <div className="flex items-center justify-between pb-2.5 text-xs text-[#94a3b8] font-mono">
          <span>{lex.tokenCount} tokens recognized</span>
          <span>{lex.lineCount} source lines</span>
        </div>
        <div className="flex-1 overflow-auto rounded-lg border border-[#1a202c] bg-[#0b0e14]">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="sticky top-0 bg-[#121722] border-b border-[#1e2532] text-[#94a3b8]">
              <tr>
                <th className="py-2 px-3 font-medium w-14">Line</th>
                <th className="py-2 px-3 font-medium">Token</th>
                <th className="py-2 px-3 font-medium">Lexeme</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#151b26] font-mono">
              {lex.tokens.map((tok) => (
                <tr key={tok.index} className="hover:bg-white/[0.03]">
                  <td className="py-1.5 px-3 text-[#64748b]">{tok.line}</td>
                  <td className={`py-1.5 px-3 ${tokenTypeColor(tok.type)}`}>
                    {tok.type}
                  </td>
                  <td className="py-1.5 px-3 text-[#f0f4f8]">{tok.lexeme}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  if (phase === "syntax") {
    const syn = phases.syntax;
    if (syn.status === "blocked") {
      return <BlockedState message="Blocked by lexical errors in Phase 1." />;
    }
    return (
      <div className="flex flex-col h-full">
        <ErrorList title="Syntax Errors" errors={syn.errors} />
        <div className="pb-2.5 text-xs text-[#94a3b8] font-mono">
          Abstract Syntax Tree (LALR(1))
        </div>
        <div className="flex-1 overflow-hidden flex flex-col rounded-lg border border-[#1a202c] bg-[#0b0e14] p-2">
          <AstTreeView root={syn.ast} />
        </div>
      </div>
    );
  }

  if (phase === "semantic") {
    const sem = phases.semantic;
    if (sem.status === "blocked") {
      return <BlockedState message="Blocked by syntax errors in Phase 2." />;
    }
    return <SemanticSymbolCards symbols={sem.symbolTable} errors={sem.errors} />;
  }

  if (phase === "intermediate") {
    const tac = phases.intermediate;
    if (tac.status === "blocked") {
      return <BlockedState message="Blocked until semantic analysis passes." />;
    }
    return (
      <div className="flex flex-col h-full">
        <div className="flex items-center justify-between pb-2.5">
          <span className="text-xs font-mono text-[#94a3b8]">
            Three Address Code &middot; {tac.instructionCount} instructions
          </span>
          <CopyAction text={tac.tac.join("\n")} />
        </div>
        <TacLines lines={tac.tac} />
      </div>
    );
  }

  if (phase === "optimization") {
    const opt = phases.optimization;
    if (opt.status === "blocked") {
      return <BlockedState message="Blocked until intermediate code is generated." />;
    }
    return (
      <div className="flex flex-col h-full">
        <div className="flex items-center justify-between pb-2.5">
          <span className="text-xs font-mono text-[#94a3b8]">
            {opt.beforeCount} → {opt.afterCount} instructions ({opt.reductionPct}% reduced)
          </span>
          <CopyAction text={opt.tac.join("\n")} />
        </div>

        {opt.passes.length > 0 && (
          <div className="mb-2.5 rounded-lg border border-[#1a202c] bg-[#0b0e14] px-3 py-2 max-h-24 overflow-auto">
            <ul className="space-y-0.5 text-xs font-mono text-emerald-300/90">
              {opt.passes.map((pass, idx) => (
                <li key={idx}>• {pass}</li>
              ))}
            </ul>
          </div>
        )}

        <TacLines lines={opt.tac} />
      </div>
    );
  }

  const cg = phases.codegen;
  if (cg.status === "blocked") {
    return <BlockedState message="Blocked until optimization completes." />;
  }
  const asmText = cg.assembly.join("\n");
  const downloadAsm = () => {
    const blob = new Blob([asmText], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "output.asm";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between pb-2.5">
        <span className="text-xs font-mono text-[#94a3b8]">
          {cg.target} &middot; {cg.lineCount} lines
        </span>
        <div className="flex items-center gap-2">
          <CopyAction text={asmText} />
          <button
            type="button"
            onClick={downloadAsm}
            aria-label="Download assembly file"
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs text-[#94a3b8] hover:text-[#f0f4f8] border border-[#1e2532] hover:border-[#2d374a] bg-[#131822] rounded-md transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
          >
            <Download className="w-3.5 h-3.5" />
            <span>.asm</span>
          </button>
        </div>
      </div>
      <AsmLines lines={cg.assembly} />
    </div>
  );
}
