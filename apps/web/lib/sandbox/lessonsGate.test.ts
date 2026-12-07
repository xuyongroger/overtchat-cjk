import { describe, expect, it } from "vitest";
import { LessonsGate, failureFingerprint, gateHistory, refusalText } from "./lessonsGate";

const fail = (stderr: string) => ({ exitCode: 1, stderr });
const ok = () => ({ exitCode: 0, stderr: "" });

describe("failureFingerprint", () => {
  it("takes the last exception header of a traceback", () => {
    const stderr = "some warning\nTraceback (most recent call last):\n  File \"x.py\", line 1\n    boom()\nValueError: bad thing\n";
    expect(failureFingerprint(stderr)).toBe("ValueError: bad thing");
  });

  it("collapses quoted paths to their basename", () => {
    const a = failureFingerprint("PermissionError: [Errno 13] Permission denied: '/mnt/data/outputs/frame.py'");
    const b = failureFingerprint("PermissionError: [Errno 13] Permission denied: '/tmp/bld/frame.py'");
    expect(a).toBe("PermissionError: [Errno 13] Permission denied: 'frame.py'");
    expect(b).toBe(a);
  });

  it("returns null when stderr holds no exception line", () => {
    expect(failureFingerprint("Killed\n")).toBeNull();
  });
});

describe("LessonsGate", () => {
  it("arms after the second identical failure and blocks the next run", () => {
    const gate = new LessonsGate();
    gate.record(fail("...\nValueError: bad thing"));
    expect(gate.check("print(2)")).toBeNull();
    gate.record(fail("...\nValueError: bad thing"));
    const blocked = gate.check("print(2)");
    expect(blocked?.refusal).toContain("ValueError: bad thing");
    expect(blocked?.refusal).toContain("guides/lessons.md");
  });

  it("lets runs that write lessons.md through while armed", () => {
    const gate = new LessonsGate([fail("ValueError: a"), fail("ValueError: a")]);
    expect(gate.check("open('/mnt/data/outputs/lessons.md','w').write('...')")).toBeNull();
  });

  it("disarms when a run succeeds", () => {
    const gate = new LessonsGate([fail("ValueError: a"), fail("ValueError: a")]);
    expect(gate.check("print(1)")).not.toBeNull();
    gate.record(ok());
    expect(gate.check("print(1)")).toBeNull();
  });

  it("never arms for two distinct failures", () => {
    const gate = new LessonsGate([fail("ValueError: a"), fail("TypeError: b")]);
    expect(gate.check("print(1)")).toBeNull();
  });

  it("arms when the same error moves between scratch directories", () => {
    const gate = new LessonsGate([
      fail("PermissionError: [Errno 13] Permission denied: '/mnt/data/outputs/frame.py'"),
      fail("PermissionError: [Errno 13] Permission denied: '/tmp/bld/frame.py'"),
    ]);
    expect(gate.check("print(1)")?.refusal).toContain("Permission denied: 'frame.py'");
  });

  it("never lets a refusal re-arm the gate when history is replayed", () => {
    const gate = new LessonsGate([fail("ValueError: a")]);
    // Persisted refusals carry exitCode 1 and the same fingerprint; counting
    // them would arm the gate on the model's first repeat.
    gate.record(fail(refusalText("ValueError: a")));
    expect(gate.check("print(1)")).toBeNull();
  });
});

describe("gateHistory", () => {
  it("extracts persisted run_python parts and skips junk", () => {
    const messages = [
      {
        role: "assistant",
        parts: [
          { type: "text", text: "hi" },
          { type: "tool-run_python", output: { exitCode: 1, stderr: "ValueError: a" } },
          { type: "tool-run_python", output: { value: { exitCode: 0, stderr: "" } } },
          { type: "tool-run_python", output: "not-json" },
        ],
      },
    ];
    expect(gateHistory(messages)).toEqual([
      { exitCode: 1, stderr: "ValueError: a" },
      { exitCode: 0, stderr: "" },
    ]);
  });

  it("drives the gate across requests from persisted history", () => {
    const history = gateHistory([
      {
        parts: [
          { type: "tool-run_python", output: { exitCode: 1, stderr: "ValueError: a" } },
          { type: "tool-run_python", output: { exitCode: 1, stderr: "ValueError: a" } },
        ],
      },
    ]);
    expect(new LessonsGate(history).check("print(1)")).not.toBeNull();
  });
});
