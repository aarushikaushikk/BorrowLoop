import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import type { AuthenticatedUser } from "@/server/auth/guards";
import { getDb } from "@/server/db/client";
import type { DayRange } from "@/server/domain/booking";
import { prismaNotifier, type Notifier } from "@/server/notifications/notifier";

// US-4 AC3 (#10): open requests ("wanted" posts) and who hears about them.
//
// RED stub: types and signatures only. The behavior arrives in the GREEN step.

/** The Prisma surface open requests use. Writes run in one interactive transaction. */
export type OpenRequestDb = Pick<PrismaClient, "$transaction" | "openRequest">;

/** How many open requests the search page shows at most. */
export const OPEN_REQUESTS_LIMIT = 50;

export type CreateOpenRequestInput = {
  communityId: string;
  description: string;
  range: DayRange | null;
};

/** One open request as members of its community see it. Never an email. */
export type OpenRequestView = {
  id: string;
  description: string;
  startDate: Date | null;
  endDate: Date | null;
  requesterName: string | null;
  /** Whether the session user posted it (they may close it). */
  mine: boolean;
  createdAt: Date;
};

/**
 * Posts an open request by `user` in `communityId` and notifies every other
 * member of that community, in one transaction. "not_found" (nothing
 * written) unless `user` is a member there.
 */
export async function createOpenRequest(
  user: AuthenticatedUser,
  input: CreateOpenRequestInput,
  getClient: () => OpenRequestDb = getDb,
  notifier: Notifier = prismaNotifier,
): Promise<{ id: string } | "not_found"> {
  void user;
  void input;
  void getClient;
  void notifier;
  throw new Error("not implemented");
}

/** The community's OPEN, unexpired requests for a member, newest first; `[]` for anyone else. */
export async function listOpenRequests(
  user: AuthenticatedUser,
  communityId: string,
  now: Date,
  getClient: () => OpenRequestDb = getDb,
): Promise<OpenRequestView[]> {
  void user;
  void communityId;
  void now;
  void getClient;
  throw new Error("not implemented");
}

/** Closes `user`'s own OPEN request in `communityId`; "not_found" otherwise. */
export async function closeOpenRequest(
  user: AuthenticatedUser,
  input: { communityId: string; openRequestId: string },
  getClient: () => OpenRequestDb = getDb,
): Promise<"closed" | "not_found"> {
  void user;
  void input;
  void getClient;
  throw new Error("not implemented");
}
