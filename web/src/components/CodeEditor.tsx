"use client";

import React, { useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import { SourceLanguage } from "@/lib/types";
import { LANGUAGE_META } from "@/lib/presets";

interface CodeEditorProps {
  code: string;
  language: SourceLanguage;
  errorLines: number[];
  onChange: (value: string) => void;
  onCompile: () => void;
}

export function CodeEditor({
  code,
  language,
  errorLines,
  onChange,
  onCompile,
}: CodeEditorProps) {
  const [copied, setCopied] = useState(false);
  const gutterRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const lines = code.split("\n");
  const errorSet = new Set(errorLines);

  const handleScroll = () => {
    if (gutterRef.current && textareaRef.current) {
      gutterRef.current.scrollTop = textareaRef.current.scrollTop;
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
      e.preventDefault();
      onCompile();
      return;
    }
    if (e.key === "Tab") {
      e.preventDefault();
      const target = e.currentTarget;
      const start = target.selectionStart;
      const end = target.selectionEnd;
      const updated = code.substring(0, start) + "    " + code.substring(end);
      onChange(updated);
      requestAnimationFrame(() => {
        target.selectionStart = target.selectionEnd = start + 4;
      });
    }
  };

  const copyCode = async () => {
    await navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1200);
  };

  return (
    <div className="flex flex-col flex-1 min-h-0 rounded-xl border border-[#1e2532] bg-[#10141c] shadow-[inset_0_1px_0_rgba(255,255,255,0.03)] overflow-hidden">
      <div className="flex items-center justify-between h-10 px-3.5 border-b border-[#1e2532] bg-[#131822] shrink-0">
        <div className="flex items-center gap-2.5">
          <span className="text-xs font-mono font-medium text-[#e2e8f0]">
            {LANGUAGE_META[language].fileName}
          </span>
          <span className="text-[11px] font-mono text-[#64748b]">
            {lines.length} lines
          </span>
        </div>

        <button
          type="button"
          onClick={copyCode}
          aria-label="Copy source code"
          className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-[11px] text-[#94a3b8] hover:text-[#f0f4f8] hover:bg-white/5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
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
      </div>

      <div className="relative flex flex-1 min-h-0 overflow-hidden bg-[#0c0f16]">
        <div
          ref={gutterRef}
          aria-hidden="true"
          className="select-none py-3.5 px-2.5 text-right font-mono text-[13px] leading-6 text-[#525e72] overflow-hidden w-11 shrink-0 border-r border-[#171c26] bg-[#0a0d13]"
        >
          {lines.map((_, idx) => {
            const lineNum = idx + 1;
            const hasErr = errorSet.has(lineNum);
            return (
              <div
                key={lineNum}
                className={
                  hasErr
                    ? "text-rose-400 font-semibold bg-rose-500/15 -mx-2.5 px-2.5"
                    : undefined
                }
              >
                {lineNum}
              </div>
            );
          })}
        </div>

        <textarea
          ref={textareaRef}
          aria-label="Source code editor"
          value={code}
          onChange={(e) => onChange(e.target.value)}
          onScroll={handleScroll}
          onKeyDown={handleKeyDown}
          spellCheck={false}
          autoCapitalize="off"
          autoComplete="off"
          autoCorrect="off"
          placeholder="Write C, C++, or Java code..."
          className="code-font flex-1 w-full resize-none bg-transparent py-3.5 px-3.5 text-[13px] leading-6 text-[#f0f4f8] placeholder:text-[#475569] focus:outline-none overflow-auto"
        />
      </div>
    </div>
  );
}
