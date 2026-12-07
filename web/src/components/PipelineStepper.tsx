"use client";

import React from "react";
import { CompileResult, PhaseId, PhaseStatus } from "@/lib/types";

interface PipelineStepperProps {
  activePhase: PhaseId;
  onSelectPhase: (phase: PhaseId) => void;
  result: CompileResult | null;
}

const PHASES: { id: PhaseId; label: string }[] = [
  { id: "lexical", label: "1. Lexical" },
  { id: "syntax", label: "2. Syntax" },
  { id: "semantic", label: "3. Semantic" },
  { id: "intermediate", label: "4. TAC" },
  { id: "optimization", label: "5. Optimize" },
  { id: "codegen", label: "6. Code Gen" },
];

function statusDotClass(status?: PhaseStatus): string {
  if (status === "passed") return "bg-emerald-400";
  if (status === "failed") return "bg-rose-400";
  return "bg-[#3b4558]";
}

export function PipelineStepper({
  activePhase,
  onSelectPhase,
  result,
}: PipelineStepperProps) {
  const getBadge = (id: PhaseId): string | null => {
    if (!result) return null;
    const p = result.phases;
    switch (id) {
      case "lexical":
        return String(p.lexical.tokenCount);
      case "syntax":
        return p.syntax.status === "passed"
          ? "AST"
          : String(p.syntax.errors.length);
      case "semantic":
        return p.semantic.status === "passed"
          ? String(p.semantic.symbolTable.length)
          : p.semantic.status === "failed"
          ? String(p.semantic.errors.length)
          : null;
      case "intermediate":
        return p.intermediate.status === "passed"
          ? String(p.intermediate.instructionCount)
          : null;
      case "optimization":
        return p.optimization.status === "passed"
          ? `${p.optimization.afterCount}`
          : null;
      case "codegen":
        return p.codegen.status === "passed"
          ? String(p.codegen.lineCount)
          : null;
    }
  };

  return (
    <nav
      aria-label="Compiler phases"
      className="flex items-center overflow-x-auto h-10 px-2 border-b border-[#1e2532] bg-[#131822] shrink-0 gap-0.5"
    >
      {PHASES.map((phase) => {
        const isActive = activePhase === phase.id;
        const status = result?.phases[phase.id].status;
        const badge = getBadge(phase.id);

        return (
          <button
            key={phase.id}
            type="button"
            onClick={() => onSelectPhase(phase.id)}
            aria-current={isActive ? "page" : undefined}
            className={`relative inline-flex items-center gap-2 px-3 h-10 text-xs font-medium whitespace-nowrap transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
              isActive
                ? "text-[#f8fafc] bg-white/[0.04]"
                : "text-[#94a3b8] hover:text-[#e2e8f0] hover:bg-white/[0.02]"
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full shrink-0 ${statusDotClass(status)}`}
            />
            <span>{phase.label}</span>
            {badge !== null && (
              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#1b2230] text-[#94a3b8] tabular-nums">
                {badge}
              </span>
            )}
            {isActive && (
              <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-blue-500" />
            )}
          </button>
        );
      })}
    </nav>
  );
}
