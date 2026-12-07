import { NextRequest, NextResponse } from "next/server";
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { ExecutionResult, SourceLanguage } from "@/lib/types";

const execFileAsync = promisify(execFile);

const ALLOWED_LANGS = new Set<SourceLanguage>(["c", "cpp", "java", "minicc"]);

function getCompilerBinaryPath(): string {
  const binaryName = process.platform === "win32" ? "minicc.exe" : "minicc";
  return path.resolve(process.cwd(), "..", binaryName);
}

function runProcessWithStdin(
  cmd: string,
  args: string[],
  stdinText: string,
  cwd: string,
  timeoutMs = 4000
): Promise<{ stdout: string; stderr: string; exitCode: number | null; timedOut: boolean }> {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { cwd, windowsHide: true });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    const maxBytes = 64 * 1024;

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, timeoutMs);

    child.stdout.on("data", (chunk: Buffer) => {
      if (stdout.length < maxBytes) stdout += chunk.toString("utf8");
    });

    child.stderr.on("data", (chunk: Buffer) => {
      if (stderr.length < maxBytes) stderr += chunk.toString("utf8");
    });

    child.on("error", (err) => {
      clearTimeout(timer);
      resolve({
        stdout,
        stderr: err.message,
        exitCode: 1,
        timedOut: false,
      });
    });

    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ stdout, stderr, exitCode: code, timedOut });
    });

    if (stdinText) {
      child.stdin.write(stdinText);
    }
    child.stdin.end();
  });
}

async function executeNativeProgram(
  code: string,
  language: SourceLanguage,
  stdinText: string,
  tmpDir: string
): Promise<ExecutionResult> {
  if (language === "minicc") {
    return {
      status: "skipped",
      stdout: "",
      stderr: "MiniC stops at TAC / x86-64 code generation.",
      exitCode: null,
    };
  }

  const start = performance.now();

  try {
    if (language === "c" || language === "cpp") {
      const compiler = language === "c" ? "gcc" : "g++";
      const srcFile = path.join(tmpDir, language === "c" ? "main.c" : "main.cpp");
      const binFile = path.join(
        tmpDir,
        process.platform === "win32" ? "prog.exe" : "prog"
      );
      await fs.writeFile(srcFile, code, "utf8");

      const compRes = await runProcessWithStdin(
        compiler,
        [srcFile, "-o", binFile],
        "",
        tmpDir,
        6000
      );
      if (compRes.exitCode !== 0) {
        return {
          status: "compile_error",
          stdout: compRes.stdout,
          stderr: compRes.stderr || "Compilation failed.",
          exitCode: compRes.exitCode,
          execMs: Math.round((performance.now() - start) * 10) / 10,
        };
      }

      const runRes = await runProcessWithStdin(binFile, [], stdinText, tmpDir, 4000);
      return {
        status: runRes.timedOut
          ? "timeout"
          : runRes.exitCode === 0
          ? "ok"
          : "runtime_error",
        stdout: runRes.stdout,
        stderr: runRes.timedOut
          ? "Execution timed out (4s limit)."
          : runRes.stderr,
        exitCode: runRes.exitCode,
        execMs: Math.round((performance.now() - start) * 10) / 10,
      };
    }

    /* Java: match public class name if present */
    const classMatch = code.match(/public\s+class\s+([A-Za-z_][A-Za-z0-9_]*)/);
    const anyClassMatch = code.match(/class\s+([A-Za-z_][A-Za-z0-9_]*)/);
    const className = classMatch?.[1] || anyClassMatch?.[1] || "Main";
    const javaFile = path.join(tmpDir, `${className}.java`);
    await fs.writeFile(javaFile, code, "utf8");

    const compRes = await runProcessWithStdin("javac", [javaFile], "", tmpDir, 8000);
    if (compRes.exitCode !== 0) {
      return {
        status: "compile_error",
        stdout: compRes.stdout,
        stderr: compRes.stderr || "javac compilation failed.",
        exitCode: compRes.exitCode,
        execMs: Math.round((performance.now() - start) * 10) / 10,
      };
    }

    const runRes = await runProcessWithStdin(
      "java",
      ["-cp", tmpDir, className],
      stdinText,
      tmpDir,
      4000
    );
    return {
      status: runRes.timedOut
        ? "timeout"
        : runRes.exitCode === 0
        ? "ok"
        : "runtime_error",
      stdout: runRes.stdout,
      stderr: runRes.timedOut ? "Execution timed out (4s limit)." : runRes.stderr,
      exitCode: runRes.exitCode,
      execMs: Math.round((performance.now() - start) * 10) / 10,
    };
  } catch (err) {
    return {
      status: "runtime_error",
      stdout: "",
      stderr: err instanceof Error ? err.message : "Execution failed.",
      exitCode: 1,
    };
  }
}

export async function POST(req: NextRequest) {
  let tmpDir: string | null = null;

  try {
    const body = await req.json();
    const code = typeof body?.code === "string" ? body.code : "";
    const stdinText = typeof body?.stdin === "string" ? body.stdin : "";
    const langRaw = typeof body?.language === "string" ? body.language : "c";
    const language: SourceLanguage = ALLOWED_LANGS.has(langRaw as SourceLanguage)
      ? (langRaw as SourceLanguage)
      : "c";

    if (!code.trim()) {
      return NextResponse.json(
        { error: "Source code cannot be empty." },
        { status: 400 }
      );
    }

    if (code.length > 64 * 1024) {
      return NextResponse.json(
        { error: "Source code exceeds 64 KB limit." },
        { status: 400 }
      );
    }

    const extMap: Record<SourceLanguage, string> = {
      c: ".c",
      cpp: ".cpp",
      java: ".java",
      minicc: ".mc",
    };

    const compilerPath = getCompilerBinaryPath();
    try {
      await fs.access(compilerPath);
    } catch {
      return NextResponse.json(
        {
          error: `Flex/Bison compiler binary not found at ${compilerPath}.`,
        },
        { status: 500 }
      );
    }

    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "polycompile_"));
    const phaseInputPath = path.join(tmpDir, `phase_input${extMap[language]}`);
    await fs.writeFile(phaseInputPath, code, "utf8");

    const start = performance.now();

    /* Run Flex/Bison 6-phase analysis and native execution concurrently */
    const [phaseOutput, execution] = await Promise.all([
      execFileAsync(
        compilerPath,
        ["--json", "--lang", language, phaseInputPath],
        {
          timeout: 8000,
          maxBuffer: 4 * 1024 * 1024,
        }
      ),
      executeNativeProgram(code, language, stdinText, tmpDir),
    ]);

    const durationMs = Math.round((performance.now() - start) * 10) / 10;
    const parsed = JSON.parse(phaseOutput.stdout);

    return NextResponse.json({ ...parsed, durationMs, execution });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to run compiler engine.";
    return NextResponse.json({ error: message }, { status: 500 });
  } finally {
    if (tmpDir) {
      await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    }
  }
}
