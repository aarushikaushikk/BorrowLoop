// Overlap-free polling timer for the chat thread (US-9 AC3).
// No WebSockets or services: one timer, re-armed only after the previous poll
// settles, so a slow response can never cause overlapping requests.

/** New messages must show within 5 seconds (AC3): a 3 s interval plus the request time stays inside it. */
export const CHAT_POLL_INTERVAL_MS = 3000;

export type Poller = { start(): void; stop(): void };

export function createPoller(options: {
  intervalMs: number;
  poll: () => Promise<void>;
  setTimer?: (callback: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}): Poller {
  const setTimer = options.setTimer ?? ((callback, ms) => setTimeout(callback, ms));
  const clearTimer = options.clearTimer ?? ((handle) => clearTimeout(handle as ReturnType<typeof setTimeout>));
  let running = false;
  let timer: unknown;

  async function tick(): Promise<void> {
    timer = undefined;
    try {
      await options.poll();
    } catch {
      // A failed poll never stops polling.
    }
    if (running) {
      timer = setTimer(() => void tick(), options.intervalMs);
    }
  }

  return {
    start() {
      if (running) return;
      running = true;
      void tick();
    },
    stop() {
      running = false;
      if (timer !== undefined) {
        clearTimer(timer);
        timer = undefined;
      }
    },
  };
}
