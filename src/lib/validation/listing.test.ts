import { describe, expect, it } from "vitest";
import { DESCRIPTION_MAX, MAX_UPLOAD_BYTES, isPhotoTooLarge, listingFieldsSchema } from "./listing";

// US-2: browser-side size check, for UX only. validateUpload on the server stays
// authoritative. The boundary matches it: exactly MAX_UPLOAD_BYTES is too large,
// because photos must be strictly under 5 MB.

describe("isPhotoTooLarge", () => {
  it.each([
    ["0 bytes", 0, false],
    ["MAX_UPLOAD_BYTES - 1", MAX_UPLOAD_BYTES - 1, false],
    ["exactly MAX_UPLOAD_BYTES", MAX_UPLOAD_BYTES, true],
    ["MAX_UPLOAD_BYTES + 1", MAX_UPLOAD_BYTES + 1, true],
  ])("%s (%i bytes) → %s", (_label, size, expected) => {
    expect(isPhotoTooLarge(size)).toBe(expected);
  });
});

// Browsers count a description's line breaks as one character for maxLength,
// but submit them as CRLF. The limit must count them the way the lender saw it.
describe("listingFieldsSchema description line breaks", () => {
  const fields = { title: "Drill", category: "TOOLS", condition: "GOOD" };

  it("counts a CRLF line break as one character, and stores it as LF", () => {
    const half = DESCRIPTION_MAX / 2;
    const description = `${"a".repeat(half)}\r\n${"b".repeat(half - 1)}`;

    const result = listingFieldsSchema.safeParse({ ...fields, description });

    expect(result.success).toBe(true);
    expect(result.data?.description).toBe(`${"a".repeat(half)}\n${"b".repeat(half - 1)}`);
  });

  it("still rejects a description over the limit once line breaks are counted as one", () => {
    const half = DESCRIPTION_MAX / 2;
    const description = `${"a".repeat(half)}\r\n${"b".repeat(half)}`;

    expect(listingFieldsSchema.safeParse({ ...fields, description }).success).toBe(false);
  });
});
