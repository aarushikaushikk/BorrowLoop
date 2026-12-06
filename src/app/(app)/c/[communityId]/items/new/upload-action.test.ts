import { beforeEach, describe, expect, it, vi } from "vitest";
import { ItemCategory, ItemCondition, ItemStatus } from "@/generated/prisma/enums";
import { MAX_UPLOAD_BYTES } from "@/lib/validation/listing";
import type { CommunityAccessResult } from "@/server/auth/guards";

const { getCommunityAccessMock, uploadImageMock, createDraftListingMock } = vi.hoisted(() => ({
  getCommunityAccessMock: vi.fn<
    (input: { params: unknown; level: "member" | "admin"; callbackPath: string }) => Promise<{
      user: { id: string; name: string | null; image: string | null };
      access: CommunityAccessResult;
    }>
  >(),
  uploadImageMock: vi.fn(),
  createDraftListingMock: vi.fn(),
}));

vi.mock("server-only", () => ({}));
// The existing US-1 guard: session (requireUser) plus membership check.
vi.mock("@/server/auth/community-access", () => ({ getCommunityAccess: getCommunityAccessMock }));
vi.mock("@/lib/cloudinary", () => ({ uploadImage: uploadImageMock }));
vi.mock("@/server/dal/listing-drafts", () => ({ createDraftListing: createDraftListingMock }));

import { uploadPhotoAction, type UploadPhotoState } from "./actions";

// US-2 photo step (AC1, AC2). The real validateUpload runs inside the action;
// only I/O (session, Cloudinary, database) is mocked. No AI module is mocked,
// because the action must not use one.

const SESSION_USER = { id: "session-user-id", name: "Member", image: null };
const COMMUNITY_ID = "clx0community0001";
const DRAFT_ID = "draft-1";
const IDLE: UploadPhotoState = { status: "idle" };
const GENERIC_ERROR = { status: "error", message: "We couldn't process that photo. Refresh the page and try again." };

const PNG_BYTES = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);
const GIF_BYTES = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");

const UPLOADED = {
  url: "https://res.cloudinary.com/demo/image/upload/v1/borrowloop/items/drill.png",
  publicId: "borrowloop/items/drill",
  width: 1,
  height: 1,
};

/** The draft's fields until the lender fills in the details step. */
const PLACEHOLDER_FIELDS = {
  title: "",
  description: "",
  category: ItemCategory.OTHER,
  condition: ItemCondition.GOOD,
};

function photoFile(bytes: Uint8Array, name = "drill.png", type = "image/png"): File {
  return new File([Uint8Array.from(bytes)], name, { type });
}

function paddedPng(size: number): Uint8Array {
  const out = new Uint8Array(size);
  out.set(PNG_BYTES);
  return out;
}

function form(fields: Record<string, string | Blob>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.append(name, value);
  return data;
}

function validForm(extra: Record<string, string | Blob> = {}): FormData {
  return form({ communityId: COMMUNITY_ID, photo: photoFile(PNG_BYTES), ...extra });
}

function expectNoWork() {
  expect(uploadImageMock).not.toHaveBeenCalled();
  expect(createDraftListingMock).not.toHaveBeenCalled();
}

beforeEach(() => {
  getCommunityAccessMock.mockReset();
  uploadImageMock.mockReset();
  createDraftListingMock.mockReset();

  getCommunityAccessMock.mockResolvedValue({
    user: SESSION_USER,
    access: { decision: "allow", communityId: COMMUNITY_ID },
  });
  uploadImageMock.mockResolvedValue(UPLOADED);
  createDraftListingMock.mockResolvedValue({ id: DRAFT_ID });
});

describe("uploadPhotoAction access", () => {
  it("redirects a signed-out user to sign-in before doing anything else", async () => {
    getCommunityAccessMock.mockRejectedValue(new Error("NEXT_REDIRECT:/sign-in"));

    await expect(uploadPhotoAction(IDLE, validForm())).rejects.toThrow("NEXT_REDIRECT");
    expect(getCommunityAccessMock).toHaveBeenCalledTimes(1);
    expectNoWork();
  });

  it("checks membership through the US-1 guard with only the submitted communityId", async () => {
    await uploadPhotoAction(IDLE, validForm({ userId: "attacker-id", role: "ADMIN" }));

    expect(getCommunityAccessMock).toHaveBeenCalledWith(
      expect.objectContaining({ params: { communityId: COMMUNITY_ID }, level: "member" }),
    );
  });

  it.each<[string, CommunityAccessResult]>([
    ["a non-member of the community", { decision: "not_found" }],
    ["an invalid or unknown communityId", { decision: "not_found" }],
  ])("returns the generic error for %s, with no upload and no draft", async (_label, access) => {
    getCommunityAccessMock.mockResolvedValue({ user: SESSION_USER, access });

    await expect(uploadPhotoAction(IDLE, validForm())).resolves.toStrictEqual(GENERIC_ERROR);
    expectNoWork();
  });
});

describe("uploadPhotoAction file validation", () => {
  it.each<[string, () => FormData, RegExp]>([
    ["a GIF", () => validForm({ photo: photoFile(GIF_BYTES, "drill.gif", "image/gif") }), /JPEG.*PNG|PNG.*JPEG/],
    ["a file of exactly 5 MB", () => validForm({ photo: photoFile(paddedPng(MAX_UPLOAD_BYTES)) }), /5 MB/],
    ["an empty file", () => validForm({ photo: photoFile(new Uint8Array(0)) }), /JPEG.*PNG|PNG.*JPEG/],
    ["a missing photo field", () => form({ communityId: COMMUNITY_ID }), /JPEG.*PNG|PNG.*JPEG/],
    ["text instead of a file", () => form({ communityId: COMMUNITY_ID, photo: "not a file" }), /JPEG.*PNG|PNG.*JPEG/],
  ])("rejects %s with the validation message, without uploading", async (_label, makeForm, message) => {
    const state = await uploadPhotoAction(IDLE, makeForm());

    expect(state).toStrictEqual({ status: "error", message: expect.stringMatching(message) });
    expectNoWork();
  });
});

describe("uploadPhotoAction with a valid photo", () => {
  it("uploads the photo, creates the draft with placeholder fields, and returns only the draft id", async () => {
    const state = await uploadPhotoAction(IDLE, validForm());

    expect(uploadImageMock).toHaveBeenCalledTimes(1);
    const uploaded = uploadImageMock.mock.calls[0]?.[0] as Buffer;
    expect(Buffer.isBuffer(uploaded) && uploaded.equals(PNG_BYTES)).toBe(true);
    expect(createDraftListingMock).toHaveBeenCalledTimes(1);
    expect(createDraftListingMock).toHaveBeenCalledWith(
      { id: SESSION_USER.id },
      { communityId: COMMUNITY_ID, ...PLACEHOLDER_FIELDS, photo: UPLOADED },
    );
    expect(createDraftListingMock.mock.calls[0]?.[1]).not.toHaveProperty("flagReason");
    expect(state).toEqual({ status: "ready", draftId: DRAFT_ID });
  });

  it("ignores status, flagReason, ownerId and listing fields sent with the photo", async () => {
    await uploadPhotoAction(
      IDLE,
      validForm({ flagReason: "", status: ItemStatus.PUBLISHED, ownerId: "attacker-id", title: "Injected" }),
    );

    expect(createDraftListingMock).toHaveBeenCalledWith(
      { id: SESSION_USER.id },
      { communityId: COMMUNITY_ID, ...PLACEHOLDER_FIELDS, photo: UPLOADED },
    );
  });

  it("never imports an AI module", async () => {
    // @ts-expect-error -- the AI module was deleted in US-2 v2; tsc fails here if it comes back.
    await expect(import("@/server/ai/listing-suggestion")).rejects.toThrow();
  });
});

describe("uploadPhotoAction errors", () => {
  it("hides upload errors behind the generic message and creates no draft", async () => {
    uploadImageMock.mockRejectedValue(new Error("Cloudinary upload failed: Invalid API key cloudinary-secret-marker"));

    const state = await uploadPhotoAction(IDLE, validForm());

    expect(state).toStrictEqual(GENERIC_ERROR);
    expect(JSON.stringify(state)).not.toMatch(/Cloudinary|cloudinary-secret-marker/);
    expect(createDraftListingMock).not.toHaveBeenCalled();
  });

  it("hides database errors behind the generic message", async () => {
    createDraftListingMock.mockRejectedValue(new Error('connect ECONNREFUSED 10.0.0.5:5432 password="secret"'));

    const state = await uploadPhotoAction(IDLE, validForm());

    expect(state).toStrictEqual(GENERIC_ERROR);
    expect(JSON.stringify(state)).not.toMatch(/ECONNREFUSED|secret|5432/);
  });

  it("returns the generic message when the draft layer finds no membership", async () => {
    createDraftListingMock.mockResolvedValue("not_found");

    await expect(uploadPhotoAction(IDLE, validForm())).resolves.toStrictEqual(GENERIC_ERROR);
  });
});
