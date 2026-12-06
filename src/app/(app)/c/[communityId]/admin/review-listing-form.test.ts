// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReviewListingState } from "@/app/(app)/c/[communityId]/admin/actions";

// US-2 review form in a browser-like DOM, so a real form submission runs the
// action through React. The Server Action itself is mocked.

const { reviewListingActionMock } = vi.hoisted(() => ({
  reviewListingActionMock: vi.fn<(previous: ReviewListingState, formData: FormData) => Promise<ReviewListingState>>(),
}));

vi.mock("@/app/(app)/c/[communityId]/admin/actions", () => ({ reviewListingAction: reviewListingActionMock }));

import { ReviewListingForm } from "@/app/(app)/c/[communityId]/admin/review-listing-form";

const ERROR_MESSAGE = "We couldn't save that decision. Refresh the page and try again.";

function renderForm() {
  render(createElement(ReviewListingForm, { communityId: "clx0community0001", itemId: "clx0item00000001", title: "Drill" }));
  return {
    reason: screen.getByLabelText(/^Reason/) as HTMLSelectElement,
    note: screen.getByLabelText(/^Note to the lender/) as HTMLTextAreaElement,
    reject: screen.getByRole("button", { name: "Reject Drill" }),
  };
}

beforeEach(() => {
  reviewListingActionMock.mockReset();
  reviewListingActionMock.mockResolvedValue({ status: "error", message: ERROR_MESSAGE });
});

afterEach(() => {
  cleanup();
});

describe("ReviewListingForm after a failed decision", () => {
  it("shows the error and keeps the chosen reason and the typed note", async () => {
    const { reason, note, reject } = renderForm();
    fireEvent.change(reason, { target: { value: "OTHER" } });
    fireEvent.change(note, { target: { value: "Listed twice; please keep the other one." } });

    await act(async () => {
      fireEvent.click(reject);
    });

    expect(reviewListingActionMock).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("alert").textContent).toBe(ERROR_MESSAGE);
    expect(reason.value).toBe("OTHER");
    expect(note.value).toBe("Listed twice; please keep the other one.");
  });

  it("sends the chosen reason, the note and the clicked decision", async () => {
    const { reason, note, reject } = renderForm();
    fireEvent.change(reason, { target: { value: "PHOTO_UNCLEAR" } });
    fireEvent.change(note, { target: { value: "Too dark." } });

    await act(async () => {
      fireEvent.click(reject);
    });

    const formData = reviewListingActionMock.mock.calls[0]?.[1];
    expect(formData?.get("reason")).toBe("PHOTO_UNCLEAR");
    expect(formData?.get("note")).toBe("Too dark.");
    expect(formData?.get("decision")).toBe("reject");
    expect(formData?.get("itemId")).toBe("clx0item00000001");
  });
});
