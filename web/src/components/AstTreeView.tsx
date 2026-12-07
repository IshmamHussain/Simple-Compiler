"use client";

import React, { useState } from "react";
import { ChevronRight, ChevronDown } from "lucide-react";
import { AstNodeJson } from "@/lib/types";

function getKindTint(kind: string): string {
  switch (kind) {
    case "Program":
    case "ClassDecl":
    case "FuncDecl":
      return "text-sky-300";
    case "If":
    case "While":
    case "For":
    case "Return":
      return "text-amber-300";
    case "Decl":
    case "ArrayDecl":
    case "Assign":
    case "Param":
      return "text-emerald-300";
    case "BinaryOp":
    case "UnaryOp":
    case "Call":
    case "MethodCall":
      return "text-violet-300";
    default:
      return "text-[#94a3b8]";
  }
}

function AstNodeRow({ node, depth }: { node: AstNodeJson; depth: number }) {
  const [open, setOpen] = useState(depth < 3);
  const hasChildren = node.children && node.children.length > 0;

  return (
    <div>
      <button
        type="button"
        disabled={!hasChildren}
        onClick={() => hasChildren && setOpen((v) => !v)}
        style={{ paddingLeft: `${depth * 16 + 6}px` }}
        className={`w-full flex items-center gap-2 py-1 pr-2.5 text-left text-xs font-mono rounded-md transition-colors ${
          hasChildren
            ? "cursor-pointer hover:bg-white/[0.04] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-blue-500"
            : "cursor-default"
        }`}
      >
        <span className="w-3.5 h-3.5 inline-flex items-center justify-center text-[#64748b] shrink-0">
          {hasChildren ? (
            open ? (
              <ChevronDown className="w-3.5 h-3.5" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5" />
            )
          ) : (
            <span className="w-1 h-1 rounded-full bg-[#475569]" />
          )}
        </span>

        <span className={`font-medium ${getKindTint(node.kind)}`}>
          {node.kind}
        </span>
        <span className="text-[#f0f4f8] truncate">{node.label}</span>

        {node.type && node.type !== "unknown" && (
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-blue-500/10 text-blue-300 border border-blue-500/20">
            {node.type}
          </span>
        )}

        <span className="ml-auto text-[11px] text-[#64748b] shrink-0">
          L{node.line}
        </span>
      </button>

      {hasChildren && open && (
        <div className="border-l border-[#1c2331] ml-3">
          {node.children.map((child, idx) => (
            <AstNodeRow
              key={`${child.kind}-${child.line}-${idx}`}
              node={child}
              depth={depth + 1}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export function AstTreeView({ root }: { root: AstNodeJson | null }) {
  if (!root) {
    return (
      <p className="text-xs text-[#64748b] py-8 text-center">
        No AST constructed — fix syntax errors first.
      </p>
    );
  }

  return (
    <div className="overflow-auto flex-1 pr-1">
      <AstNodeRow node={root} depth={0} />
    </div>
  );
}
