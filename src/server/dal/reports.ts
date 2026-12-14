import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import { CommunityRole, ItemStatus, ModerationAction, ReportStatus } from "@/generated/prisma/enums";
import type { ModerationDecisionInput, ReportInput } from "@/lib/moderation/moderation";
import type { AuthenticatedUser } from "@/server/auth/guards";
import { getDb } from "@/server/db/client";
import { prismaModerationNotifier, type ModerationNotifier } from "@/server/notifications/moderation-notifier";

type ReportsDb = Pick<PrismaClient, "report" | "item" | "moderationDecision" | "$transaction">;

/** An open report as shown in the admin queue. Never the reporter's identity. */
export type OpenReport = {
  id: string;
  reason: string;
  note: string | null;
  createdAt: Date;
  listing: { id: string; title: string; photo: { url: string } | null };
};

/** Items of `communityId` that `user` administers. */
function adminItemScope(user: AuthenticatedUser, communityId: string) {
  return {
    communityId,
    community: { memberships: { some: { userId: user.id, role: CommunityRole.ADMIN } } },
  };
}

/**
 * A member reports a PUBLISHED listing in their own community (AC1).
 *
 * - The item lookup is scoped in the query: id, community, PUBLISHED, not the
 *   reporter's own listing, and a membership for the session user. Anything
 *   else (other community, non-member, draft, archived) is "not_found".
 * - The reporter is always `user.id`; status is always OPEN. Only the reason
 *   and note come from the validated input.
 * - A reporter with an open report on the listing gets "already_reported". The
 *   check is a fast path; the unique `openKey` makes it atomic, so concurrent
 *   submits create exactly one report and the rest get "already_reported".
 */
export async function createReport(
  user: AuthenticatedUser,
  input: { communityId: string; itemId: string; report: ReportInput },
  getClient: () => ReportsDb = getDb,
): Promise<"created" | "already_reported" | "not_found"> {
  try {
    return await createReportOnce(user, input, getClient);
  } catch (error) {
    // Two concurrent submits both passed the check below; the unique `openKey`
    // let only one insert through. The loser is a repeat report.
    if (isUniqueViolation(error)) {
      return "already_reported";
    }
    throw error;
  }
}

/** Prisma's unique-constraint error (P2002), without importing the runtime class. */
function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "P2002";
}

async function createReportOnce(
  user: AuthenticatedUser,
  input: { communityId: string; itemId: string; report: ReportInput },
  getClient: () => ReportsDb,
): Promise<"created" | "already_reported" | "not_found"> {
  return getClient().$transaction(async (tx) => {
    const item = await tx.item.findFirst({
      where: {
        id: input.itemId,
        communityId: input.communityId,
        status: ItemStatus.PUBLISHED,
        ownerId: { not: user.id },
        community: { memberships: { some: { userId: user.id } } },
      },
      select: { id: true },
    });
    if (!item) {
      return "not_found" as const;
    }

    const open = await tx.report.count({
      where: { reporterId: user.id, itemId: item.id, status: ReportStatus.OPEN },
    });
    if (open > 0) {
      return "already_reported" as const;
    }

    await tx.report.create({
      data: {
        reporterId: user.id,
        itemId: item.id,
        reason: input.report.reason,
        details: input.report.note,
        status: ReportStatus.OPEN,
        // Unique while open (cleared when the report closes): at most one open
        // report per reporter and listing, enforced by the database.
        openKey: `${user.id}:${item.id}`,
      },
    });
    return "created" as const;
  });
}

/**
 * Open reports for the community, oldest first, for an admin of it (AC2).
 * Scoped in the query to that community's ADMIN membership for the session
 * user, so anyone else gets []. The reporter is never selected.
 */
export async function listOpenReports(
  user: AuthenticatedUser,
  communityId: string,
  getClient: () => ReportsDb = getDb,
): Promise<OpenReport[]> {
  const rows = await getClient().report.findMany({
    where: { status: ReportStatus.OPEN, item: adminItemScope(user, communityId) },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: {
      id: true,
      reason: true,
      details: true,
      createdAt: true,
      item: {
        select: { id: true, title: true, photos: { where: { position: 0 }, take: 1, select: { url: true } } },
      },
    },
  });

  return rows.flatMap((row) =>
    row.item
      ? [
          {
            id: row.id,
            reason: row.reason,
            note: row.details,
            createdAt: row.createdAt,
            listing: { id: row.item.id, title: row.item.title, photo: row.item.photos[0] ?? null },
          },
        ]
      : [],
  );
}

/**
 * An admin dismisses or removes (archives) the listing behind an open report
 * (AC3-AC5), in one transaction.
 *
 * 1. A conditional `updateMany` on the report, scoped to its id, OPEN, the
 *    community and an ADMIN membership for the session user. A member,
 *    non-member, other community's admin, demoted admin, or an already-decided
 *    report matches nothing: "not_found". Decisions are final and races safe.
 * 2. The item and its owner are read from the database, never from input.
 * 3. One append-only ModerationDecision row records admin (session), decision,
 *    reason, note and time. Nothing here updates or deletes such a row.
 * 4. Remove: the PUBLISHED listing becomes ARCHIVED. The Item's initial-review
 *    audit fields (reviewedById, reviewedAt, reviewReason, reviewNote) are not
 *    touched. Other open reports on the listing are closed the same way, each
 *    with its own decision row, only if still open when claimed. Loans and
 *    requests are untouched.
 * 5. The lender is notified once, through the injected notifier, inside the
 *    transaction. If it throws, everything rolls back.
 */
export async function decideReport(
  user: AuthenticatedUser,
  input: { communityId: string; reportId: string; decision: ModerationDecisionInput },
  getClient: () => ReportsDb = getDb,
  notifier: ModerationNotifier = prismaModerationNotifier,
): Promise<"decided" | "not_found"> {
  const { decision } = input;
  const removing = decision.decision === "remove";
  const action = removing ? ModerationAction.REMOVE : ModerationAction.DISMISS;
  const closedStatus = removing ? ReportStatus.ACTIONED : ReportStatus.DISMISSED;

  return getClient().$transaction(async (tx) => {
    const resolvedAt = new Date();
    const { count } = await tx.report.updateMany({
      where: { id: input.reportId, status: ReportStatus.OPEN, item: adminItemScope(user, input.communityId) },
      data: { status: closedStatus, resolvedAt, openKey: null },
    });
    if (count === 0) {
      return "not_found" as const;
    }

    const report = await tx.report.findUniqueOrThrow({
      where: { id: input.reportId },
      select: { itemId: true, item: { select: { ownerId: true } } },
    });
    const itemId = report.itemId;
    const ownerId = report.item?.ownerId;
    if (!itemId || !ownerId) {
      throw new Error("Reported listing no longer exists");
    }

    const record = (reportId: string) =>
      tx.moderationDecision.create({
        data: {
          communityId: input.communityId,
          itemId,
          reportId,
          adminId: user.id,
          decision: action,
          reason: decision.reason,
          note: decision.note,
        },
        select: { id: true },
      });

    const primary = await record(input.reportId);

    // False when the listing was already taken down (a concurrent removal or
    // rejection): the report still closes and the decision is still recorded,
    // but the lender isn't told "removed" a second time.
    let listingChanged = !removing;
    if (removing) {
      const archived = await tx.item.updateMany({
        where: { id: itemId, communityId: input.communityId, status: ItemStatus.PUBLISHED },
        data: { status: ItemStatus.ARCHIVED },
      });
      listingChanged = archived.count > 0;

      const siblings = await tx.report.findMany({
        where: { itemId, status: ReportStatus.OPEN, id: { not: input.reportId } },
        select: { id: true },
      });
      for (const sibling of siblings) {
        // Claim each one; a concurrent decision on it wins and we skip it.
        const claimed = await tx.report.updateMany({
          where: { id: sibling.id, status: ReportStatus.OPEN },
          data: { status: ReportStatus.ACTIONED, resolvedAt, openKey: null },
        });
        if (claimed.count > 0) {
          await record(sibling.id);
        }
      }
    }

    if (!listingChanged) {
      return "decided" as const;
    }
    await notifier.decided(tx, {
      recipientId: ownerId,
      communityId: input.communityId,
      itemId,
      moderationDecisionId: primary.id,
      outcome: removing ? "removed" : "dismissed",
    });
    return "decided" as const;
  });
}
