"use server";

import { z } from "zod";
import { ItemCategory, ItemCondition } from "@/generated/prisma/enums";
import { COMMUNITIES_PATH } from "@/lib/auth/routes";
import { uploadImage } from "@/lib/cloudinary";
import { DESCRIPTION_MAX, listingFieldsSchema, TITLE_MAX } from "@/lib/validation/listing";
import { getCommunityAccess } from "@/server/auth/community-access";
import { createDraftListing, submitDraftListing } from "@/server/dal/listing-drafts";
import { UPLOAD_TYPE_ERROR, validateUpload } from "@/server/images/validate-upload";

/** The result shown by the photo step of the new-listing form. */
export type UploadPhotoState =
  | { status: "idle" }
  | { status: "error"; message: string }
  | { status: "ready"; draftId: string };

const UPLOAD_FAILED_MESSAGE = "We couldn't process that photo. Refresh the page and try again.";

/** Draft fields until the lender fills in the details step. */
const PLACEHOLDER_FIELDS = {
  title: "",
  description: "",
  category: ItemCategory.OTHER,
  condition: ItemCondition.GOOD,
};

/**
 * Validates an uploaded photo, stores it in Cloudinary, and saves a DRAFT
 * listing with placeholder fields for the signed-in member.
 *
 * Server Actions are public POST endpoints, so this checks everything itself:
 * 1. Session and membership through the US-1 guard (`getCommunityAccess`).
 *    Signed-out callers are redirected; only `communityId` is read from the
 *    form for it, and non-members get the generic error.
 * 2. The photo is validated by content before anything leaves the server.
 * 3. Only the photo is read from the form; no listing fields, status or owner.
 * Unexpected errors return one generic message, never internal details.
 */
export async function uploadPhotoAction(
  _previousState: UploadPhotoState,
  formData: FormData,
): Promise<UploadPhotoState> {
  const { user, access } = await getCommunityAccess({
    params: { communityId: formData.get("communityId") },
    level: "member",
    callbackPath: COMMUNITIES_PATH,
  });
  if (access.decision !== "allow") {
    return { status: "error", message: UPLOAD_FAILED_MESSAGE };
  }

  const photo = formData.get("photo");
  if (!(photo instanceof File)) {
    return { status: "error", message: UPLOAD_TYPE_ERROR };
  }
  const validation = await validateUpload(photo);
  if (!validation.ok) {
    return { status: "error", message: validation.error };
  }

  try {
    const uploaded = await uploadImage(Buffer.from(await photo.arrayBuffer()));
    const draft = await createDraftListing(
      { id: user.id },
      { communityId: access.communityId, ...PLACEHOLDER_FIELDS, photo: uploaded },
    );
    if (draft === "not_found") {
      return { status: "error", message: UPLOAD_FAILED_MESSAGE };
    }
    return { status: "ready", draftId: draft.id };
  } catch {
    return { status: "error", message: UPLOAD_FAILED_MESSAGE };
  }
}

/** Form fields that can carry a validation error on the save step. */
export type SaveListingField = "draftId" | "title" | "description" | "category" | "condition";

/** The result shown by the save step. "saved" means held for admin review. */
export type SaveListingState =
  | { status: "idle" }
  | { status: "error"; message: string; fieldErrors?: Partial<Record<SaveListingField, string>> }
  | { status: "saved" };

const SAVE_FAILED_MESSAGE = "We couldn't save your listing. Refresh the page and try again.";
const FIX_FIELDS_MESSAGE = "Please fix the highlighted fields.";

/** User-facing messages per field, so Zod's internal wording never reaches the page. */
const FIELD_ERROR_MESSAGES: Record<SaveListingField, string> = {
  draftId: "This draft is no longer valid. Refresh the page and try again.",
  title: `Enter a title of 1 to ${TITLE_MAX} characters.`,
  description: `Enter a description of 1 to ${DESCRIPTION_MAX} characters.`,
  category: "Choose a category from the list.",
  condition: "Choose a condition from the list.",
};

/** Narrows a Zod issue path segment to a field the save form can highlight. */
function isSaveListingField(value: unknown): value is SaveListingField {
  return typeof value === "string" && Object.hasOwn(FIELD_ERROR_MESSAGES, value);
}

/** The save form: the shared listing fields plus the draft being saved. */
const saveListingSchema = listingFieldsSchema.extend({
  draftId: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
});

/**
 * Saves the lender's edited fields to their draft and holds it for admin
 * review.
 *
 * - Session and membership go through the US-1 guard first, as in
 *   `uploadPhotoAction`.
 * - Only the five named fields are read from the form. `status`, `flagReason`,
 *   `ownerId` and the like are never read; the data layer derives the owner
 *   from the session and always sets PENDING_REVIEW.
 * - A draft that doesn't match (another user's, already submitted, or a
 *   removed member's) and any unexpected error both return the same generic
 *   message, so the reply never reveals whether a draft exists.
 */
export async function saveListingAction(
  _previousState: SaveListingState,
  formData: FormData,
): Promise<SaveListingState> {
  const { user, access } = await getCommunityAccess({
    params: { communityId: formData.get("communityId") },
    level: "member",
    callbackPath: COMMUNITIES_PATH,
  });
  if (access.decision !== "allow") {
    return { status: "error", message: SAVE_FAILED_MESSAGE };
  }

  const parsed = saveListingSchema.safeParse({
    draftId: formData.get("draftId"),
    title: formData.get("title"),
    description: formData.get("description"),
    category: formData.get("category"),
    condition: formData.get("condition"),
  });
  if (!parsed.success) {
    const fieldErrors: Partial<Record<SaveListingField, string>> = {};
    for (const issue of parsed.error.issues) {
      const field = issue.path[0];
      if (isSaveListingField(field)) {
        fieldErrors[field] = FIELD_ERROR_MESSAGES[field];
      }
    }
    return { status: "error", message: FIX_FIELDS_MESSAGE, fieldErrors };
  }

  const { draftId, ...fields } = parsed.data;
  try {
    const result = await submitDraftListing({ id: user.id }, { itemId: draftId, ...fields });
    if (result === "not_found") {
      return { status: "error", message: SAVE_FAILED_MESSAGE };
    }
    return { status: "saved" };
  } catch {
    return { status: "error", message: SAVE_FAILED_MESSAGE };
  }
}
