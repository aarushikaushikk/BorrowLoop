// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { StrictMode, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MarkNotificationsReadResult } from "@/app/(app)/notifications/actions";

// #57: marks notifications read once the page is open in the browser, never
// while rendering on the server (a render can happen on prefetch). The Server
// Action itself is mocked.

const { markReadActionMock } = vi.hoisted(() => ({
  markReadActionMock: vi.fn<(upTo: unknown) => Promise<MarkNotificationsReadResult>>(),
}));

vi.mock("@/app/(app)/notifications/actions", () => ({ markNotificationsReadAction: markReadActionMock }));

import { MarkNotificationsRead } from "@/app/(app)/notifications/mark-notifications-read";

const UP_TO = "2026-12-08T11:00:00.000Z";

beforeEach(() => {
  markReadActionMock.mockReset();
  markReadActionMock.mockResolvedValue({ status: "done" });
});

afterEach(() => {
  cleanup();
});

describe("MarkNotificationsRead", () => {
  it("calls the action once with the given time after mounting", async () => {
    await act(async () => {
      render(createElement(MarkNotificationsRead, { upTo: UP_TO }));
    });

    expect(markReadActionMock).toHaveBeenCalledTimes(1);
    expect(markReadActionMock).toHaveBeenCalledWith(UP_TO);
  });

  it("calls it only once in StrictMode, where effects run twice", async () => {
    await act(async () => {
      render(createElement(StrictMode, null, createElement(MarkNotificationsRead, { upTo: UP_TO })));
    });

    expect(markReadActionMock).toHaveBeenCalledTimes(1);
  });

  it("doesn't call it again when re-rendered with the same time", async () => {
    let rerender: ReturnType<typeof render>["rerender"] = () => {};
    await act(async () => {
      ({ rerender } = render(createElement(MarkNotificationsRead, { upTo: UP_TO })));
    });
    await act(async () => {
      rerender(createElement(MarkNotificationsRead, { upTo: UP_TO }));
    });

    expect(markReadActionMock).toHaveBeenCalledTimes(1);
  });

  it("renders nothing visible", async () => {
    let container: HTMLElement = document.createElement("div");
    await act(async () => {
      ({ container } = render(createElement(MarkNotificationsRead, { upTo: UP_TO })));
    });

    expect(container.innerHTML).toBe("");
  });
});
