"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Play, Loader2, Terminal, Eraser } from "lucide-react";
import { CODE_PRESETS, LANGUAGE_META } from "@/lib/presets";
import { CompileResult, PhaseId, SourceLanguage } from "@/lib/types";
import { CodeEditor } from "./CodeEditor";
import { PipelineStepper } from "./PipelineStepper";
import { PhasePanels } from "./PhasePanels";

const LANGUAGES: SourceLanguage[] = ["c", "cpp", "java"];

export function CompilerStudio() {
  const [language, setLanguage] = useState<SourceLanguage>("c");
  const [presetId, setPresetId] = useState<string>("c-valid");
  const [code, setCode] = useState<string>(CODE_PRESETS[0].code);
  const [stdinText, setStdinText] = useState<string>(CODE_PRESETS[0].stdin ?? "");
  const [activePhase, setActivePhase] = useState<PhaseId>("lexical");
  const [result, setResult] = useState<CompileResult | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [apiError, setApiError] = useState<string | null>(null);

  const runCompile = useCallback(
    async (srcCode: string, srcLang: SourceLanguage, srcStdin: string) => {
      setLoading(true);
      setApiError(null);
      try {
        const res = await fetch("/api/compile", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            code: srcCode,
            language: srcLang,
            stdin: srcStdin,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          setApiError(data.error || "Compilation failed.");
          return;
        }
        const parsed = data as CompileResult;
        setResult(parsed);

        if (parsed.phases.lexical.status === "failed") setActivePhase("lexical");
        else if (parsed.phases.syntax.status === "failed") setActivePhase("syntax");
        else if (parsed.phases.semantic.status === "failed") setActivePhase("semantic");
      } catch (err) {
        setApiError(
          err instanceof Error ? err.message : "Failed to reach /api/compile"
        );
      } finally {
        setLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    runCompile(CODE_PRESETS[0].code, "c", CODE_PRESETS[0].stdin ?? "");
  }, [runCompile]);

  const handleLanguageChange = (lang: SourceLanguage) => {
    setLanguage(lang);
    const preset = CODE_PRESETS.find(
      (p) => p.id === LANGUAGE_META[lang].defaultPresetId
    );
    if (preset) {
      const nextStdin = preset.stdin ?? "";
      setPresetId(preset.id);
      setCode(preset.code);
      setStdinText(nextStdin);
      runCompile(preset.code, lang, nextStdin);
    }
  };

  const handlePresetChange = (id: string) => {
    const preset = CODE_PRESETS.find((p) => p.id === id);
    if (!preset) return;
    const nextStdin = preset.stdin ?? "";
    setPresetId(preset.id);
    setLanguage(preset.language);
    setCode(preset.code);
    setStdinText(nextStdin);
    runCompile(preset.code, preset.language, nextStdin);
  };

  const errorLines: number[] = result
    ? [
        ...result.phases.lexical.errors.map((e) => e.line),
        ...result.phases.syntax.errors.map((e) => e.line),
        ...result.phases.semantic.errors.map((e) => e.line),
      ]
    : [];

  const exec = result?.execution;

  return (
    <div className="min-h-screen lg:h-screen flex flex-col bg-[#0a0d12] p-3 gap-3">
      {/* Top Bar */}
      <header className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 rounded-xl border border-[#1e2532] bg-[#10141c] shadow-[inset_0_1px_0_rgba(255,255,255,0.03)] shrink-0">
        <div className="flex items-center gap-3.5">
          <div className="flex items-center gap-2">
            <Terminal className="w-4 h-4 text-blue-400" />
            <h1 className="text-sm font-semibold tracking-tight text-[#f8fafc]">
              Compiler Studio
            </h1>
          </div>

          <div
            role="group"
            aria-label="Target language"
            className="inline-flex items-center border border-[#1e2532] rounded-lg p-0.5 bg-[#0a0d12]"
          >
            {LANGUAGES.map((lang) => (
              <button
                key={lang}
                type="button"
                onClick={() => handleLanguageChange(lang)}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                  language === lang
                    ? "bg-[#1c2331] text-white"
                    : "text-[#94a3b8] hover:text-[#e2e8f0]"
                }`}
              >
                {LANGUAGE_META[lang].name}
              </button>
            ))}
          </div>

          {result && (
            <span
              className={`hidden sm:inline-flex items-center gap-1.5 text-xs font-mono px-2.5 py-0.5 rounded-full border ${
                result.success
                  ? "border-emerald-500/25 bg-emerald-500/10 text-emerald-300"
                  : "border-rose-500/25 bg-rose-500/10 text-rose-300"
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  result.success ? "bg-emerald-400" : "bg-rose-400"
                }`}
              />
              {result.success ? "6/6 Phases Passed" : "Diagnostics"}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <select
            aria-label="Sample program"
            value={presetId}
            onChange={(e) => handlePresetChange(e.target.value)}
            className="px-3 py-1.5 rounded-lg text-xs bg-[#0a0d12] border border-[#1e2532] text-[#e2e8f0] focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
          >
            {CODE_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            disabled={loading}
            onClick={() => runCompile(code, language, stdinText)}
            className="inline-flex items-center gap-2 px-4 py-1.5 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
          >
            {loading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Play className="w-3.5 h-3.5 fill-current" />
            )}
            <span>Compile &amp; Run</span>
          </button>
        </div>
      </header>

      {apiError && (
        <div className="px-4 py-2 rounded-lg text-xs text-rose-200 bg-rose-500/10 border border-rose-500/30">
          {apiError}
        </div>
      )}

      {/* Main Split Workspace */}
      <main className="grid grid-cols-1 lg:grid-cols-12 gap-3 flex-1 min-h-0">
        {/* Left: Code Editor + 2 Boxes (Input & Output) */}
        <section className="lg:col-span-5 flex flex-col gap-3 min-h-[520px] lg:min-h-0">
          <CodeEditor
            code={code}
            language={language}
            errorLines={errorLines}
            onChange={setCode}
            onCompile={() => runCompile(code, language, stdinText)}
          />

          {/* Input & Output Boxes */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 h-[176px] shrink-0">
            {/* Input Box (Optional stdin) */}
            <div className="flex flex-col rounded-xl border border-[#1e2532] bg-[#10141c] shadow-[inset_0_1px_0_rgba(255,255,255,0.03)] overflow-hidden">
              <div className="flex items-center justify-between h-9 px-3 border-b border-[#1e2532] bg-[#131822] shrink-0">
                <label
                  htmlFor="stdin-input"
                  className="text-xs font-medium text-[#cbd5e1]"
                >
                  Input <span className="text-[#64748b] font-mono">(stdin)</span>
                </label>
                {stdinText.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setStdinText("")}
                    aria-label="Clear input"
                    className="inline-flex items-center gap-1 text-[11px] text-[#64748b] hover:text-[#e2e8f0] cursor-pointer"
                  >
                    <Eraser className="w-3 h-3" />
                    <span>Clear</span>
                  </button>
                )}
              </div>
              <textarea
                id="stdin-input"
                value={stdinText}
                onChange={(e) => setStdinText(e.target.value)}
                spellCheck={false}
                placeholder="Optional (leave empty if none)"
                className="code-font flex-1 w-full resize-none bg-[#0c0f16] p-3 text-xs leading-5 text-[#f0f4f8] placeholder:text-[#475569] focus:outline-none overflow-auto"
              />
            </div>

            {/* Output Box (Program stdout / stderr) */}
            <div className="flex flex-col rounded-xl border border-[#1e2532] bg-[#10141c] shadow-[inset_0_1px_0_rgba(255,255,255,0.03)] overflow-hidden">
              <div className="flex items-center justify-between h-9 px-3 border-b border-[#1e2532] bg-[#131822] shrink-0">
                <span className="text-xs font-medium text-[#cbd5e1]">
                  Output <span className="text-[#64748b] font-mono">(stdout)</span>
                </span>
                {exec && exec.status !== "skipped" && (
                  <span
                    className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${
                      exec.status === "ok"
                        ? "bg-emerald-500/15 text-emerald-300"
                        : "bg-rose-500/15 text-rose-300"
                    }`}
                  >
                    {exec.status === "ok"
                      ? `exit 0${exec.execMs ? ` · ${exec.execMs}ms` : ""}`
                      : exec.status}
                  </span>
                )}
              </div>
              <div className="flex-1 bg-[#0c0f16] p-3 overflow-auto font-mono text-xs leading-5">
                {!exec ? (
                  <span className="text-[#475569]">Run to see output...</span>
                ) : exec.stdout || exec.stderr ? (
                  <>
                    {exec.stdout && (
                      <pre className="text-[#f0f4f8] whitespace-pre-wrap break-words">
                        {exec.stdout}
                      </pre>
                    )}
                    {exec.stderr && (
                      <pre className="text-rose-300 whitespace-pre-wrap break-words">
                        {exec.stderr}
                      </pre>
                    )}
                  </>
                ) : (
                  <span className="text-[#64748b]">No output produced.</span>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* Right: 6-Phase Pipeline Output */}
        <section className="lg:col-span-7 flex flex-col rounded-xl border border-[#1e2532] bg-[#10141c] shadow-[inset_0_1px_0_rgba(255,255,255,0.03)] overflow-hidden min-h-[420px]">
          <PipelineStepper
            activePhase={activePhase}
            onSelectPhase={setActivePhase}
            result={result}
          />
          <div className="flex-1 p-3.5 min-h-0 overflow-hidden">
            {result ? (
              <PhasePanels phase={activePhase} result={result} />
            ) : (
              <p className="text-xs text-[#64748b] py-8 text-center">
                Compiling...
              </p>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}
