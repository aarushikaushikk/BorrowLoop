// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SaveListingState, UploadPhotoState } from "@/app/(app)/c/[communityId]/items/new/actions";

// US-2 new-listing form in a browser-like DOM, so real form submissions run the
// actions through React. Both Server Actions are mocked.

const { uploadPhotoActionMock, saveListingActionMock } = vi.hoisted(() => ({
  uploadPhotoActionMock: vi.fn<(previous: UploadPhotoState, formData: FormData) => Promise<UploadPhotoState>>(),
  saveListingActionMock: vi.fn<(previous: SaveListingState, formData: FormData) => Promise<SaveListingState>>(),
}));

vi.mock("@/app/(app)/c/[communityId]/items/new/actions", () => ({
  uploadPhotoAction: uploadPhotoActionMock,
  saveListingAction: saveListingActionMock,
}));

import { NewListingForm } from "@/app/(app)/c/[communityId]/items/new/new-listing-form";

const SAVE_ERROR = "We couldn't save your listing. Refresh the page and try again.";

/** Renders the form and gets past the photo step to the details step. */
async function renderDetailsStep() {
  render(createElement(NewListingForm, { communityId: "clx0community0001" }));
  const photoForm = screen.getByLabelText(/^Photo of the item/).closest("form");
  if (!photoForm) throw new Error("fixture: the photo input should be inside a form");
  await act(async () => {
    fireEvent.submit(photoForm);
  });
  return {
    title: screen.getByLabelText("Title") as HTMLInputElement,
    description: screen.getByLabelText("Description") as HTMLTextAreaElement,
    category: screen.getByLabelText("Category") as HTMLSelectElement,
    condition: screen.getByLabelText("Condition") as HTMLSelectElement,
    save: screen.getByRole("button", { name: "Save listing" }),
  };
}

beforeEach(() => {
  uploadPhotoActionMock.mockReset();
  saveListingActionMock.mockReset();
  uploadPhotoActionMock.mockResolvedValue({ status: "ready", draftId: "clx0draft000001" });
  saveListingActionMock.mockResolvedValue({ status: "error", message: SAVE_ERROR });
});

afterEach(() => {
  cleanup();
});

// The values chosen are never a dropdown's first option: a reset falls back to
// the first enabled option, which would make a reset look like a kept value.
describe("NewListingForm details step after a failed save", () => {
  it("shows the error and keeps every field the lender filled in, including both dropdowns", async () => {
    const fields = await renderDetailsStep();
    fireEvent.change(fields.title, { target: { value: "Cordless drill" } });
    fireEvent.change(fields.description, { target: { value: "18V with two batteries." } });
    fireEvent.change(fields.category, { target: { value: "OUTDOOR" } });
    fireEvent.change(fields.condition, { target: { value: "LIKE_NEW" } });

    await act(async () => {
      fireEvent.click(fields.save);
    });

    expect(saveListingActionMock).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("alert").textContent).toBe(SAVE_ERROR);
    expect(fields.title.value).toBe("Cordless drill");
    expect(fields.description.value).toBe("18V with two batteries.");
    expect(fields.category.value).toBe("OUTDOOR");
    expect(fields.condition.value).toBe("LIKE_NEW");
  });

  it("sends the draft id and the lender's fields", async () => {
    const fields = await renderDetailsStep();
    fireEvent.change(fields.title, { target: { value: "Cordless drill" } });
    fireEvent.change(fields.description, { target: { value: "18V with two batteries." } });
    fireEvent.change(fields.category, { target: { value: "OUTDOOR" } });
    fireEvent.change(fields.condition, { target: { value: "LIKE_NEW" } });

    await act(async () => {
      fireEvent.click(fields.save);
    });

    const formData = saveListingActionMock.mock.calls[0]?.[1];
    expect(formData?.get("draftId")).toBe("clx0draft000001");
    expect(formData?.get("communityId")).toBe("clx0community0001");
    expect(formData?.get("title")).toBe("Cordless drill");
    expect(formData?.get("description")).toBe("18V with two batteries.");
    expect(formData?.get("category")).toBe("OUTDOOR");
    expect(formData?.get("condition")).toBe("LIKE_NEW");
  });
});
