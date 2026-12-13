import { afterEach, describe, expect, it, vi } from "vitest";
import { createSaver, DEFAULT_STATE, parseState, SCHEMA_VERSION } from "./state";

describe("parseState", () => {
  it("gives defaults on first run", () => {
    expect(parseState(null).state).toEqual(DEFAULT_STATE);
  });

  it("keeps good fields when one field is broken", () => {
    const { state } = parseState({ look: { skin: "vinyl", scale: "huge" }, general: { language: "tr" } });
    expect(state.look.skin).toBe("vinyl");
    expect(state.look.scale).toBe(DEFAULT_STATE.look.scale);
    expect(state.general.language).toBe("tr");
  });

  it("clamps numbers into their range", () => {
    const { state } = parseState({ look: { scale: 9, opacity: 0 } });
    expect(state.look.scale).toBe(1.6);
    expect(state.look.opacity).toBe(0.3);
  });

  it("drops unknown keys and bad enum values", () => {
    const { state } = parseState({ widget: { layer: "desktop", extra: 1 }, other: true });
    expect(state.widget.layer).toBe("normal");
    expect("other" in state).toBe(false);
  });

  it("opens a file from a newer version read-only", () => {
    expect(parseState({ schemaVersion: SCHEMA_VERSION + 1 }).readOnly).toBe(true);
    expect(parseState({ schemaVersion: SCHEMA_VERSION }).readOnly).toBe(false);
  });

  it("keeps plugin data per plugin", () => {
    const { state } = parseState({ plugins: { enabled: { "ends-at": { hash: "" } }, storage: { "ends-at": { a: 1 } } } });
    expect(state.plugins.enabled["ends-at"]).toEqual({ hash: "" });
    expect(state.plugins.storage["ends-at"]).toEqual({ a: 1 });
  });
});

describe("createSaver", () => {
  afterEach(() => vi.useRealTimers());

  it("writes only the latest state after a quiet moment", async () => {
    vi.useFakeTimers();
    const writes: string[] = [];
    const saver = createSaver(async (json) => void writes.push(json), 300);
    saver.queue("a");
    saver.queue("b");
    await vi.advanceTimersByTimeAsync(299);
    expect(writes).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(writes).toEqual(["b"]);
  });

  it("never runs two writes at once and keeps their order", async () => {
    vi.useFakeTimers();
    const log: string[] = [];
    let release!: () => void;
    const saver = createSaver(
      (json) =>
        new Promise<void>((done) => {
          log.push(`start ${json}`);
          release = () => {
            log.push(`end ${json}`);
            done();
          };
        }),
      10,
    );
    saver.queue("1");
    await vi.advanceTimersByTimeAsync(10);
    saver.queue("2");
    await vi.advanceTimersByTimeAsync(10);
    expect(log).toEqual(["start 1"]);
    release();
    await vi.advanceTimersByTimeAsync(0);
    expect(log).toEqual(["start 1", "end 1", "start 2"]);
  });

  it("flush writes a pending state right away", async () => {
    vi.useFakeTimers();
    const writes: string[] = [];
    const saver = createSaver(async (json) => void writes.push(json), 1000);
    saver.queue("x");
    await saver.flush();
    expect(writes).toEqual(["x"]);
  });
});
