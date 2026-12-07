/**
 * The lessons gate for run_python (fork extension).
 *
 * The per-conversation lessons protocol (sandbox guides/lessons.md) is
 * enforced here, app-side, instead of riding in run output: when the same
 * failure fingerprint has failed twice in a chat, the gate refuses further
 * runs until a run that writes lessons.md passes. Refused runs never reach
 * the sandbox; the refusal states the fingerprint and the way out, so a
 * model that keeps retrying converges on writing the lesson file.
 *
 * State is rebuilt per request by replaying the persisted run_python results
 * over a small state machine (see LessonsGate), so no schema changes are
 * needed and within-request runs reuse the same gate object.
 */
import { RUN_PYTHON_TOOL_NAME } from "@overtchat/shared";

export type GateRunResult = {
  exitCode: number | null;
  stderr: string;
};

/** An exception header starts at column 0 of a traceback. Paths collapse to
 * their basename so the same file problem in a different scratch directory
 * shares one fingerprint (strict paths split, exception names alone merge). */
const FAILURE_LINE =
  /^(?:[\w.]+\.)?([A-Za-z_][\w.]*(?:Error|Exception|Interrupt|Exit))(?::\s?(.*))?$/;
const QUOTED_PATH = /(['"])\/[^'"]*\/([^/'"]+)\1/g;

export function failureFingerprint(stderr: string): string | null {
  const lines = stderr.split("\n");
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i];
    if (!line || /^\s/.test(line)) continue;
    const match = FAILURE_LINE.exec(line.trim());
    if (!match) continue;
    const head = match[1];
    const message = (match[2] ?? "").trim().replace(QUOTED_PATH, "$1$2$1");
    return (message ? `${head}: ${message}` : head).slice(0, 200);
  }
  return null;
}

/** Marks a refusal in persisted tool output so a replay never re-arms on it. */
export const REFUSAL_PREFIX = "[overtchat] RUN NOT STARTED";

/** What a blocked run returns instead of running: the fingerprint that armed
 * the gate and the only way out, so a model that keeps retrying converges on
 * writing the lesson file. Model-facing text stays English (repo convention). */
export function refusalText(fingerprint: string): string {
  return (
    `${REFUSAL_PREFIX} - LESSONS PROTOCOL: this exact failure has now hit ` +
    `this conversation twice:\n${fingerprint}\n` +
    "Retries are blocked until the conversation has a lessons.md. In your " +
    'next run read any existing copy (print(open("/mnt/data/uploads/' +
    'lessons.md").read())), then save the whole text to outputs/lessons.md ' +
    "with one more line for the failure above: " +
    "`- <failure fingerprint>: <verified fix>`. Any run whose code writes " +
    "lessons.md is allowed; other runs stay blocked until the file exists. " +
    "Full protocol: /opt/overtchat/guides/lessons.md"
  );
}

const LESSONS_NAME = /lessons\.md/i;

export class LessonsGate {
  private counts = new Map<string, number>();
  private armed: string | null = null;

  constructor(history: readonly GateRunResult[] = []) {
    for (const result of history) this.record(result);
  }

  /** The refusal when this code must not run; runs whose code mentions
   * lessons.md always pass, so a blocked model can never be locked out. */
  check(code: string): { refusal: string } | null {
    if (!this.armed || LESSONS_NAME.test(code)) return null;
    return { refusal: refusalText(this.armed) };
  }

  /** A success forgives every repeat (the model moved on, or saved lessons);
   * two failures of one fingerprint arm the gate for the next attempt. */
  record(result: GateRunResult): void {
    // A gate refusal is not a run: counting one would arm the gate on the
    // model's first repeat once the history is replayed.
    if (result.stderr.startsWith(REFUSAL_PREFIX)) return;
    if (result.exitCode === 0) {
      this.counts.clear();
      this.armed = null;
      return;
    }
    const fingerprint = failureFingerprint(result.stderr);
    if (!fingerprint) return;
    const seen = (this.counts.get(fingerprint) ?? 0) + 1;
    this.counts.set(fingerprint, seen);
    if (seen >= 2) this.armed = fingerprint;
  }
}

/**
 * Extract persisted run_python results from message parts. Junk or unreadable
 * parts are skipped; only the last `limit` results matter.
 */
export function gateHistory(
  messages: readonly unknown[],
  limit = 40,
): GateRunResult[] {
  const results: GateRunResult[] = [];
  for (const message of messages) {
    const parts = (message as { parts?: unknown })?.parts;
    if (!Array.isArray(parts)) continue;
    for (const part of parts) {
      const p = part as { type?: unknown; toolName?: unknown; output?: unknown };
      const mine =
        p.type === `tool-${RUN_PYTHON_TOOL_NAME}` ||
        (p.type === "dynamic-tool" && p.toolName === RUN_PYTHON_TOOL_NAME);
      if (!mine) continue;
      let output: unknown = p.output;
      if (output && typeof output === "object" && !("exitCode" in output)) {
        // Some providers persist the tool result wrapped in { value }.
        const wrapped = (output as { value?: unknown }).value;
        if (wrapped && typeof wrapped === "object") output = wrapped;
      }
      if (!output || typeof output !== "object" || !("exitCode" in output)) continue;
      const run = output as { exitCode?: unknown; stderr?: unknown };
      results.push({
        exitCode: typeof run.exitCode === "number" ? run.exitCode : null,
        stderr: typeof run.stderr === "string" ? run.stderr : "",
      });
    }
  }
  return results.slice(-limit);
}
