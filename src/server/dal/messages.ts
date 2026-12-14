import "server-only";
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import type { AuthenticatedUser } from "@/server/auth/guards";
import { getDb } from "@/server/db/client";
import { lockMembership } from "@/server/dal/loans";
import { chatStateOf, isChatWritable } from "@/server/domain/chat";
import type { LoanState } from "@/server/domain/loan-lifecycle";

// Loan chat data access (US-9 #22).
//
// The conversation is keyed by the BorrowRequest id. A request exists while
// it's pending and stays the loan's request (Loan.requestId) after approval,
// so one thread covers the whole lifecycle.
//
// Authorization is in every query: the request must be in `communityId`, the
// viewer must be its borrower or the item's owner, and must still be a member
// of that community. Community admins get no special access. Every denial
// gives the same answer, so nothing reveals whether a request exists.
//
// Concurrency (posting): one READ COMMITTED transaction locks the request row
// FOR UPDATE and its loan row FOR SHARE (the rows pickup, return, cancel,
// decline and approve update), then reads the state through the query API and
// inserts. A status change that committed first is seen by that read; one
// that's still running waits for the lock until the message is committed.
// Locking the request row exclusively also serializes posts to one
// conversation, and each message gets a `createdAt` strictly later than the
// conversation's previous one, taken after the lock is held. So commit order
// equals (createdAt, id) order: the polling cursor can't skip a message that
// commits late, and the read marker never has two messages on one timestamp.
// Prisma's query API has no row-locking reads, so the locks are parameterized
// `Prisma.sql` templates (bind parameters only). Their results aren't used:
// the reads below decide.

export type MessagesDb = Pick<PrismaClient, "$transaction" | "borrowRequest" | "message" | "conversationRead">;

/** A message as a participant sees it. The sender's ID is never exposed, only `mine`. */
export type ChatMessage = { id: string; mine: boolean; senderName: string | null; body: string; createdAt: Date };

export type ChatScope = { communityId: string; requestId: string };

/** `forbidden`: not a participant of that request in that community, or no longer a member. One answer for every denial. */
export type ListMessagesResult =
  | {
      status: "ok";
      messages: ChatMessage[];
      state: LoanState;
      writable: boolean;
      itemTitle: string;
      otherPartyName: string | null;
    }
  | { status: "forbidden" };

export type PostMessageResult =
  | { status: "ok"; message: ChatMessage }
  | { status: "forbidden" }
  | { status: "read_only" };

/** The most messages one read returns; the newest ones when there's no cursor. */
const PAGE_SIZE = 200;

/** The request filter shared by every chat query: this community, a participant, a current member. */
function participantWhere(userId: string, communityId: string): Prisma.BorrowRequestWhereInput {
  return {
    AND: [
      { OR: [{ borrowerId: userId }, { item: { ownerId: userId } }] },
      { item: { communityId, community: { memberships: { some: { userId } } } } },
    ],
  };
}

const requestSelect = {
  id: true,
  status: true,
  borrowerId: true,
  borrower: { select: { name: true } },
  item: { select: { title: true, ownerId: true, owner: { select: { name: true } } } },
  loan: { select: { status: true } },
} satisfies Prisma.BorrowRequestSelect;

type RequestRow = Prisma.BorrowRequestGetPayload<{ select: typeof requestSelect }>;

async function findParticipantRequest(
  db: Pick<MessagesDb, "borrowRequest">,
  userId: string,
  scope: ChatScope,
): Promise<RequestRow | null> {
  return db.borrowRequest.findFirst({
    where: { id: scope.requestId, ...participantWhere(userId, scope.communityId) },
    select: requestSelect,
  });
}

function stateOf(request: RequestRow): LoanState {
  return chatStateOf({ requestStatus: request.status, loanStatus: request.loan?.status ?? null });
}

const messageSelect = {
  id: true,
  senderId: true,
  body: true,
  createdAt: true,
  sender: { select: { name: true } },
} satisfies Prisma.MessageSelect;

type MessageRow = Prisma.MessageGetPayload<{ select: typeof messageSelect }>;

function toChatMessage(row: MessageRow, userId: string): ChatMessage {
  return { id: row.id, mine: row.senderId === userId, senderName: row.sender.name, body: row.body, createdAt: row.createdAt };
}

/** Messages oldest first; with `after` (a message ID in this conversation), only newer ones. Does not mark anything read. */
export async function listMessages(
  user: AuthenticatedUser,
  input: ChatScope & { after?: string },
  getClient: () => MessagesDb = getDb,
): Promise<ListMessagesResult> {
  const db = getClient();
  const request = await findParticipantRequest(db, user.id, input);
  if (!request) {
    return { status: "forbidden" };
  }

  // A cursor must belong to this conversation; otherwise it's ignored.
  const cursor = input.after
    ? await db.message.findFirst({
        where: { id: input.after, requestId: request.id },
        select: { id: true, createdAt: true },
      })
    : null;

  const rows = cursor
    ? await db.message.findMany({
        where: {
          requestId: request.id,
          OR: [{ createdAt: { gt: cursor.createdAt } }, { createdAt: cursor.createdAt, id: { gt: cursor.id } }],
        },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        take: PAGE_SIZE,
        select: messageSelect,
      })
    : (
        await db.message.findMany({
          where: { requestId: request.id },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: PAGE_SIZE,
          select: messageSelect,
        })
      ).reverse();

  const state = stateOf(request);
  const lenderIsViewer = request.item.ownerId === user.id;
  return {
    status: "ok",
    messages: rows.map((row) => toChatMessage(row, user.id)),
    state,
    writable: isChatWritable(state),
    itemTitle: request.item.title,
    otherPartyName: lenderIsViewer ? request.borrower.name : request.item.owner.name,
  };
}

/** Posts `body` (already validated by Zod) as `user`. The sender is the session user; the lifecycle is re-checked inside the transaction. */
export async function postMessage(
  user: AuthenticatedUser,
  input: ChatScope & { body: string },
  getClient: () => MessagesDb = getDb,
): Promise<PostMessageResult> {
  return getClient().$transaction(async (tx): Promise<PostMessageResult> => {
    // Block concurrent status changes until this message is committed.
    await tx.$queryRaw(Prisma.sql`
      SELECT r."id"
      FROM "BorrowRequest" r
      WHERE r."id" = ${input.requestId}
      FOR UPDATE OF r
    `);
    await tx.$queryRaw(Prisma.sql`
      SELECT l."id"
      FROM "Loan" l
      WHERE l."requestId" = ${input.requestId}
      FOR SHARE OF l
    `);

    // A removal waits for this message to commit, or is seen by the read below.
    await lockMembership(tx, user.id, input.communityId);

    const request = await findParticipantRequest(tx, user.id, input);
    if (!request) {
      return { status: "forbidden" };
    }
    if (!isChatWritable(stateOf(request))) {
      return { status: "read_only" };
    }

    // Strictly after the conversation's latest message, whatever the clock does.
    const latest = await tx.message.findFirst({
      where: { requestId: request.id },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { createdAt: true },
    });
    const createdAt = new Date(Math.max(Date.now(), (latest?.createdAt.getTime() ?? 0) + 1));

    const row = await tx.message.create({
      data: { requestId: request.id, senderId: user.id, body: input.body, createdAt },
      select: messageSelect,
    });
    return { status: "ok", message: toChatMessage(row, user.id) };
  });
}

/** Marks the caller's own read marker up to `messageId` (a message of this conversation). Never moves it backwards, never touches the other participant's marker. */
export async function markConversationRead(
  user: AuthenticatedUser,
  input: ChatScope & { messageId: string },
  getClient: () => MessagesDb = getDb,
): Promise<"ok" | "forbidden"> {
  const db = getClient();
  const request = await findParticipantRequest(db, user.id, input);
  if (!request) {
    return "forbidden";
  }
  const message = await db.message.findFirst({
    where: { id: input.messageId, requestId: request.id },
    select: { createdAt: true },
  });
  if (!message) {
    return "forbidden";
  }

  // Only ever the caller's own row, and only forwards: the conditional update
  // can't be overtaken by a racing, older mark.
  const advance = () =>
    db.conversationRead.updateMany({
      where: { requestId: request.id, userId: user.id, lastReadAt: { lt: message.createdAt } },
      data: { lastReadAt: message.createdAt },
    });
  const { count } = await advance();
  if (count === 0) {
    const existing = await db.conversationRead.findUnique({
      where: { requestId_userId: { requestId: request.id, userId: user.id } },
      select: { id: true },
    });
    if (!existing) {
      try {
        await db.conversationRead.create({
          data: { requestId: request.id, userId: user.id, lastReadAt: message.createdAt },
        });
      } catch (error) {
        // A concurrent first mark created the row: advance it instead.
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
          await advance();
        } else {
          throw error;
        }
      }
    }
  }
  return "ok";
}

/** Unread counts per request ID, for the caller only: messages from the other participant newer than the caller's read marker. Requests the caller can't access get no entry; requests with none unread map to 0. */
export async function getUnreadCounts(
  user: AuthenticatedUser,
  communityId: string,
  requestIds: readonly string[],
  getClient: () => Pick<MessagesDb, "borrowRequest" | "message" | "conversationRead"> = getDb,
): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  if (requestIds.length === 0) {
    return counts;
  }
  const db = getClient();

  const accessible = await db.borrowRequest.findMany({
    where: { id: { in: [...requestIds] }, ...participantWhere(user.id, communityId) },
    select: { id: true, chatReads: { where: { userId: user.id }, select: { userId: true, lastReadAt: true } } },
  });
  if (accessible.length === 0) {
    return counts;
  }

  const markers = new Map(
    accessible.map((request) => [request.id, request.chatReads.find((read) => read.userId === user.id)?.lastReadAt]),
  );
  for (const request of accessible) {
    counts.set(request.id, 0);
  }

  const grouped = await db.message.groupBy({
    by: ["requestId"],
    where: {
      OR: accessible.map((request) => {
        const marker = markers.get(request.id);
        return {
          requestId: request.id,
          senderId: { not: user.id },
          ...(marker ? { createdAt: { gt: marker } } : {}),
        };
      }),
    },
    _count: { _all: true },
  });
  for (const group of grouped) {
    counts.set(group.requestId, group._count._all);
  }
  return counts;
}
