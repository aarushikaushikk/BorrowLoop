import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CHAT_POLL_INTERVAL_MS, createPoller } from "@/lib/chat/poller";

// US-9 (#22) AC3: a new message appears for the other party within 5 seconds
// without a reload (polling). The poller schedules the next poll only after
// the previous one settles, so polls never overlap.

const INTERVAL = 1000;

function deferred() {
  let resolve!: () => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("CHAT_POLL_INTERVAL_MS (AC3)", () => {
  it("polls at least every 5 seconds", () => {
    expect(CHAT_POLL_INTERVAL_MS).toBeGreaterThan(0);
    expect(CHAT_POLL_INTERVAL_MS).toBeLessThanOrEqual(5000);
  });
});

describe("createPoller", () => {
  it("runs the first poll immediately on start", async () => {
    const poll = vi.fn(async () => {});
    const poller = createPoller({ intervalMs: INTERVAL, poll });

    poller.start();
    await vi.advanceTimersByTimeAsync(0);

    expect(poll).toHaveBeenCalledTimes(1);
    poller.stop();
  });

  it("does not poll before start", async () => {
    const poll = vi.fn(async () => {});
    createPoller({ intervalMs: INTERVAL, poll });

    await vi.advanceTimersByTimeAsync(INTERVAL * 5);

    expect(poll).not.toHaveBeenCalled();
  });

  it("polls again one interval after the previous poll settles, repeatedly", async () => {
    const poll = vi.fn(async () => {});
    const poller = createPoller({ intervalMs: INTERVAL, poll });

    poller.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(poll).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(INTERVAL - 1);
    expect(poll).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(poll).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(INTERVAL);
    expect(poll).toHaveBeenCalledTimes(3);
    poller.stop();
  });

  it("waits for a slow poll to settle, then an interval, and never overlaps polls", async () => {
    let running = 0;
    let maxRunning = 0;
    let calls = 0;
    const poll = vi.fn(async () => {
      calls += 1;
      running += 1;
      maxRunning = Math.max(maxRunning, running);
      await new Promise<void>((resolve) => setTimeout(resolve, INTERVAL * 3));
      running -= 1;
    });
    const poller = createPoller({ intervalMs: INTERVAL, poll });

    poller.start();
    await vi.advanceTimersByTimeAsync(INTERVAL * 3 - 1);
    expect(calls).toBe(1);
    await vi.advanceTimersByTimeAsync(1); // first poll settles now
    expect(calls).toBe(1);
    await vi.advanceTimersByTimeAsync(INTERVAL - 1);
    expect(calls).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(calls).toBe(2);

    await vi.advanceTimersByTimeAsync(INTERVAL * 10);
    expect(maxRunning).toBe(1);
    poller.stop();
  });

  it("keeps polling after a poll rejects", async () => {
    const poll = vi.fn<() => Promise<void>>().mockRejectedValueOnce(new Error("network down")).mockResolvedValue();
    const poller = createPoller({ intervalMs: INTERVAL, poll });

    poller.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(poll).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(INTERVAL);
    expect(poll).toHaveBeenCalledTimes(2);
    poller.stop();
  });

  it("stop() cancels the pending poll", async () => {
    const poll = vi.fn(async () => {});
    const poller = createPoller({ intervalMs: INTERVAL, poll });

    poller.start();
    await vi.advanceTimersByTimeAsync(0);
    poller.stop();
    await vi.advanceTimersByTimeAsync(INTERVAL * 5);

    expect(poll).toHaveBeenCalledTimes(1);
  });

  it("stop() while a poll is in flight prevents any further poll once it settles", async () => {
    const inFlight = deferred();
    const poll = vi.fn(() => inFlight.promise);
    const poller = createPoller({ intervalMs: INTERVAL, poll });

    poller.start();
    await vi.advanceTimersByTimeAsync(0);
    poller.stop();
    inFlight.resolve();
    await vi.advanceTimersByTimeAsync(INTERVAL * 5);

    expect(poll).toHaveBeenCalledTimes(1);
  });

  it("stop() while a poll is in flight also holds when that poll rejects", async () => {
    const inFlight = deferred();
    const poll = vi.fn(() => inFlight.promise);
    const poller = createPoller({ intervalMs: INTERVAL, poll });

    poller.start();
    await vi.advanceTimersByTimeAsync(0);
    poller.stop();
    inFlight.reject(new Error("late failure"));
    await vi.advanceTimersByTimeAsync(INTERVAL * 5);

    expect(poll).toHaveBeenCalledTimes(1);
  });

  it("start() twice does not double up the polling", async () => {
    const poll = vi.fn(async () => {});
    const poller = createPoller({ intervalMs: INTERVAL, poll });

    poller.start();
    poller.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(poll).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(INTERVAL);
    expect(poll).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(INTERVAL);
    expect(poll).toHaveBeenCalledTimes(3);
    poller.stop();
  });

  it("stop() is safe to call twice and before start", async () => {
    const poll = vi.fn(async () => {});
    const poller = createPoller({ intervalMs: INTERVAL, poll });

    expect(() => {
      poller.stop();
      poller.stop();
    }).not.toThrow();
    await vi.advanceTimersByTimeAsync(INTERVAL * 3);
    expect(poll).not.toHaveBeenCalled();
  });

  it("uses an injected timer and clears that same handle on stop", async () => {
    const handle = { id: "timer-1" };
    const setTimer = vi.fn<(callback: () => void, ms: number) => unknown>(() => handle);
    const clearTimer = vi.fn<(timer: unknown) => void>(() => {});
    const poll = vi.fn(async () => {});
    const poller = createPoller({ intervalMs: INTERVAL, poll, setTimer, clearTimer });

    poller.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(setTimer).toHaveBeenCalledWith(expect.any(Function), INTERVAL);

    poller.stop();
    expect(clearTimer).toHaveBeenCalledWith(handle);
  });
});
