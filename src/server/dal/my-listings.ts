import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import { ItemStatus } from "@/generated/prisma/enums";
import { REVIEW_REASON_CODES, type ReviewReasonCode } from "@/lib/items/review-reasons";
import type { AuthenticatedUser } from "@/server/auth/guards";
import { getDb } from "@/server/db/client";

/** The Prisma delegates "My listings" uses. */
type MyListingsDb = Pick<PrismaClient, "item">;

/** One of the lender's own listings, as shown on "My listings". */
export type MyListing = {
  id: string;
  title: string;
  state: "awaiting_review" | "live" | "not_approved";
  submittedAt: Date | null;
  reviewReason: ReviewReasonCode | null;
  reviewNote: string | null;
};

/** The statuses "My listings" shows, and how each reads to the lender. DRAFT isn't submitted yet. */
const STATE_FOR_STATUS = {
  [ItemStatus.PENDING_REVIEW]: "awaiting_review",
  [ItemStatus.PUBLISHED]: "live",
  [ItemStatus.ARCHIVED]: "not_approved",
} as const;

type ShownStatus = keyof typeof STATE_FOR_STATUS;

const SHOWN_STATUSES: ShownStatus[] = [ItemStatus.PENDING_REVIEW, ItemStatus.PUBLISHED, ItemStatus.ARCHIVED];

function isShownStatus(status: ItemStatus): status is ShownStatus {
  return Object.hasOwn(STATE_FOR_STATUS, status);
}

/** A stored reason from the fixed list, or null for anything else (such as older codes). */
function toReviewReason(value: string | null): ReviewReasonCode | null {
  return REVIEW_REASON_CODES.find((code) => code === value) ?? null;
}

/**
 * Lists `user`'s own submitted listings in a community: awaiting review,
 * live, or not approved. Returns [] when `user` isn't a member.
 *
 * - Scoped in the query: `ownerId` is the session user, the item is in
 *   `communityId`, and that community has a membership for `user.id`. Other
 *   members' listings and the user's listings elsewhere never match.
 * - Drafts are left out; they haven't been submitted.
 * - Newest submission first; listings with no `submittedAt` come last, then
 *   by creation time.
 */
export async function listMyListings(
  user: AuthenticatedUser,
  communityId: string,
  getClient: () => MyListingsDb = getDb,
): Promise<MyListing[]> {
  const rows = await getClient().item.findMany({
    where: {
      ownerId: user.id,
      communityId,
      status: { in: SHOWN_STATUSES },
      community: { memberships: { some: { userId: user.id } } },
    },
    orderBy: [{ submittedAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
    select: { id: true, title: true, status: true, submittedAt: true, reviewReason: true, reviewNote: true },
  });

  return rows.flatMap((row) =>
    isShownStatus(row.status)
      ? [
          {
            id: row.id,
            title: row.title,
            state: STATE_FOR_STATUS[row.status],
            submittedAt: row.submittedAt,
            reviewReason: toReviewReason(row.reviewReason),
            reviewNote: row.reviewNote,
          },
        ]
      : [],
  );
}
