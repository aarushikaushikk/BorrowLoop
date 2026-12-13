import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { BorrowRequestStatus, LoanStatus } from "@/generated/prisma/enums";
import { Prisma } from "@/generated/prisma/client";
import { createPrismaClient } from "@/lib/prisma";
import { parseMessageInput } from "@/lib/validation/message";

vi.mock("server-only", () => ({}));

import { approveLoanRequest } from "@/server/dal/loan-requests";
import { transitionLoan } from "@/server/dal/loans";
import { getUnreadCounts, listMessages, markConversationRead, postMessage } from "@/server/dal/messages";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;

// US-9 (#22) loan chat against the isolated test database. Runs only when
// TEST_DATABASE_URL is set; never point it at Neon or any shared database.
//
// The thread belongs to the BorrowRequest, so it exists while the request is
// pending and continues after approval. Participants are the request's
// borrower and the item's owner; admins get no automatic access. Every denial
// answers the same way.

const RUN = `us9-${randomUUID().slice(0, 8)}`;

type Ref = { id: string };

function d(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

function sleep(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms));
}

describe.skipIf(!testDatabaseUrl)("loan chat (test database)", () => {
  const db = testDatabaseUrl ? createPrismaClient(testDatabaseUrl) : null!;
  const getClient = () => db;

  // Fixtures, recreated for every test:
  //   lena: MEMBER of Alpha; owns `drill` (PUBLISHED) in Alpha (the lender)
  //   bob:  MEMBER of Alpha (the borrower)
  //   cara: MEMBER of Alpha, not a participant
  //   dave: ADMIN of Alpha, not a participant
  //   eve:  MEMBER of Beta only
  let lena: Ref, bob: Ref, cara: Ref, dave: Ref, eve: Ref;
  let alpha: Ref, beta: Ref;
  let drill: Ref;

  async function cleanUp() {
    // Loans restrict deleting their request, item and users, so they go first.
    await db.loan.deleteMany({
      where: {
        OR: [
          { item: { community: { slug: { startsWith: RUN } } } },
          { borrower: { email: { startsWith: RUN } } },
          { lender: { email: { startsWith: RUN } } },
        ],
      },
    });
    await db.community.deleteMany({ where: { slug: { startsWith: RUN } } });
    await db.user.deleteMany({ where: { email: { startsWith: RUN } } });
  }

  beforeEach(async () => {
    await cleanUp();
    const user = (name: string) =>
      db.user.create({ data: { email: `${RUN}-${name}@example.test`, name }, select: { id: true } });
    [lena, bob, cara, dave, eve] = await Promise.all([user("Lena"), user("Bob"), user("Cara"), user("Dave"), user("Eve")]);
    alpha = await db.community.create({ data: { name: "Alpha", slug: `${RUN}-alpha` }, select: { id: true } });
    beta = await db.community.create({ data: { name: "Beta", slug: `${RUN}-beta` }, select: { id: true } });
    await db.membership.createMany({
      data: [
        { userId: lena.id, communityId: alpha.id, role: "MEMBER" },
        { userId: bob.id, communityId: alpha.id, role: "MEMBER" },
        { userId: cara.id, communityId: alpha.id, role: "MEMBER" },
        { userId: dave.id, communityId: alpha.id, role: "ADMIN" },
        { userId: eve.id, communityId: beta.id, role: "MEMBER" },
      ],
    });
    drill = await db.item.create({
      data: {
        ownerId: lena.id,
        communityId: alpha.id,
        title: "Drill",
        description: "Drill for testing",
        category: "TOOLS",
        condition: "GOOD",
        status: "PUBLISHED",
      },
      select: { id: true },
    });
  });

  afterAll(async () => {
    if (!testDatabaseUrl) return;
    await cleanUp();
    await db.$disconnect();
  });

  // ---------- Fixture helpers ----------

  /** bob's request for `drill`, with an optional loan in `loanStatus` (the request is then APPROVED). */
  async function requestWith(status: BorrowRequestStatus, loanStatus?: LoanStatus) {
    const request = await db.borrowRequest.create({
      data: { itemId: drill.id, borrowerId: bob.id, startDate: d("2030-06-10"), endDate: d("2030-06-12"), status },
      select: { id: true },
    });
    let loanId: string | null = null;
    if (loanStatus) {
      const loan = await db.loan.create({
        data: {
          requestId: request.id,
          itemId: drill.id,
          borrowerId: bob.id,
          lenderId: lena.id,
          startDate: d("2030-06-10"),
          endDate: d("2030-06-12"),
          status: loanStatus,
        },
        select: { id: true },
      });
      loanId = loan.id;
    }
    return { id: request.id, loanId };
  }

  /** A stored message with an explicit time, so ordering never depends on the clock. */
  function seed(requestId: string, sender: Ref, body: string, second: number) {
    return db.message.create({
      data: { requestId, senderId: sender.id, body, createdAt: new Date(Date.UTC(2030, 5, 11, 9, 0, second)) },
      select: { id: true, createdAt: true },
    });
  }

  const scope = (request: Ref, communityId: string = alpha.id) => ({ communityId, requestId: request.id });
  const storedMessages = (requestId: string) => db.message.findMany({ where: { requestId }, orderBy: { createdAt: "asc" } });

  // ---------- AC1: a thread on a pending or approved request ----------

  describe("AC1: the thread", () => {
    it("lets both parties open and post to a thread on a pending request", async () => {
      const request = await requestWith("PENDING");

      const posted = await postMessage(bob, { ...scope(request), body: "Is Friday free?" }, getClient);
      const reply = await postMessage(lena, { ...scope(request), body: "Yes" }, getClient);

      expect(posted.status).toBe("ok");
      expect(reply.status).toBe("ok");
      for (const user of [bob, lena]) {
        const result = await listMessages(user, scope(request), getClient);
        expect(result).toMatchObject({ status: "ok", state: "REQUESTED", writable: true, itemTitle: "Drill" });
        expect(result.status === "ok" && result.messages.map((m) => m.body)).toEqual(["Is Friday free?", "Yes"]);
      }
    });

    it("shows each party the other's name and marks only their own messages as theirs", async () => {
      const request = await requestWith("PENDING");
      await postMessage(bob, { ...scope(request), body: "hi" }, getClient);

      const asBob = await listMessages(bob, scope(request), getClient);
      const asLena = await listMessages(lena, scope(request), getClient);

      expect(asBob).toMatchObject({ otherPartyName: "Lena", messages: [{ mine: true, senderName: "Bob" }] });
      expect(asLena).toMatchObject({ otherPartyName: "Bob", messages: [{ mine: false, senderName: "Bob" }] });
    });

    it("continues the SAME thread after the lender approves the request", async () => {
      const request = await requestWith("PENDING");
      await postMessage(bob, { ...scope(request), body: "Before approval" }, getClient);

      const approved = await approveLoanRequest(lena, scope(request), getClient);
      await postMessage(lena, { ...scope(request), body: "After approval" }, getClient);

      expect(approved).toBe("approved");
      for (const user of [bob, lena]) {
        const result = await listMessages(user, scope(request), getClient);
        expect(result).toMatchObject({ status: "ok", state: "APPROVED", writable: true });
        expect(result.status === "ok" && result.messages.map((m) => m.body)).toEqual([
          "Before approval",
          "After approval",
        ]);
      }
    });

    it("returns only messages after a cursor and does not mark anything read", async () => {
      const request = await requestWith("PENDING");
      await seed(request.id, bob, "one", 1);
      const second = await seed(request.id, bob, "two", 2);
      await seed(request.id, bob, "three", 3);

      const result = await listMessages(lena, { ...scope(request), after: second.id }, getClient);

      expect(result.status === "ok" && result.messages.map((m) => m.body)).toEqual(["three"]);
      expect(await db.conversationRead.count({ where: { requestId: request.id } })).toBe(0);
    });

    it("keeps threads of different requests apart", async () => {
      const first = await requestWith("PENDING");
      const second = await requestWith("PENDING");
      await postMessage(bob, { ...scope(first), body: "for the first" }, getClient);

      const result = await listMessages(lena, scope(second), getClient);

      expect(result).toMatchObject({ status: "ok", messages: [] });
    });
  });

  // ---------- AC2: participants only ----------

  describe("AC2: only the borrower and the lender", () => {
    const outsiders: [string, () => Ref, () => string][] = [
      ["a member of the same community", () => cara, () => alpha.id],
      ["a community admin", () => dave, () => alpha.id],
      ["a member of another community", () => eve, () => alpha.id],
      ["a member of another community naming their own community", () => eve, () => beta.id],
    ];

    it.each(outsiders)("denies %s every operation and writes nothing", async (_label, who, communityId) => {
      const request = await requestWith("PENDING");
      const message = await seed(request.id, bob, "private", 1);
      const input = { communityId: communityId(), requestId: request.id };

      expect(await listMessages(who(), input, getClient)).toEqual({ status: "forbidden" });
      expect(await postMessage(who(), { ...input, body: "intruder" }, getClient)).toEqual({ status: "forbidden" });
      expect(await markConversationRead(who(), { ...input, messageId: message.id }, getClient)).toBe("forbidden");
      expect((await getUnreadCounts(who(), input.communityId, [request.id], getClient)).has(request.id)).toBe(false);
      expect(await db.message.count({ where: { requestId: request.id } })).toBe(1);
      expect(await db.conversationRead.count({ where: { requestId: request.id } })).toBe(0);
    });

    it("gives a participant the same denial when they name another community", async () => {
      const request = await requestWith("PENDING");

      expect(await listMessages(bob, scope(request, beta.id), getClient)).toEqual({ status: "forbidden" });
      expect(await postMessage(lena, { ...scope(request, beta.id), body: "x" }, getClient)).toEqual({
        status: "forbidden",
      });
    });

    it("gives an unknown request the same denial as a real one the caller may not see", async () => {
      const real = await requestWith("PENDING");

      const unknown = await listMessages(bob, { communityId: alpha.id, requestId: "no-such-request" }, getClient);
      const hidden = await listMessages(cara, scope(real), getClient);

      expect(unknown).toEqual(hidden);
      expect(unknown).toEqual({ status: "forbidden" });
    });

    it("denies the borrower once they are no longer a member of the community", async () => {
      const request = await requestWith("PENDING");
      await db.membership.deleteMany({ where: { userId: bob.id, communityId: alpha.id } });

      expect(await listMessages(bob, scope(request), getClient)).toEqual({ status: "forbidden" });
      expect(await postMessage(bob, { ...scope(request), body: "x" }, getClient)).toEqual({ status: "forbidden" });
    });

    it("denies the lender once they are no longer a member of the community", async () => {
      const request = await requestWith("PENDING");
      await db.membership.deleteMany({ where: { userId: lena.id, communityId: alpha.id } });

      expect(await listMessages(lena, scope(request), getClient)).toEqual({ status: "forbidden" });
      expect(await postMessage(lena, { ...scope(request), body: "x" }, getClient)).toEqual({ status: "forbidden" });
    });

    it("keeps denying an outsider after the request is approved", async () => {
      const request = await requestWith("PENDING");
      await approveLoanRequest(lena, scope(request), getClient);

      expect(await listMessages(cara, scope(request), getClient)).toEqual({ status: "forbidden" });
      expect(await listMessages(dave, scope(request), getClient)).toEqual({ status: "forbidden" });
    });
  });

  // ---------- AC4: stored message ----------

  describe("AC4: what is stored", () => {
    it("persists the trimmed body, from the session user, in the right thread", async () => {
      const request = await requestWith("PENDING");
      const parsed = parseMessageInput({ body: "   See you at 5 \n" });

      const result = await postMessage(bob, { ...scope(request), body: parsed?.body ?? "" }, getClient);

      expect(result.status).toBe("ok");
      expect(await storedMessages(request.id)).toEqual([
        expect.objectContaining({ body: "See you at 5", senderId: bob.id, requestId: request.id }),
      ]);
    });

    it("persists a 1,000-character message in full", async () => {
      const request = await requestWith("PENDING");
      const body = "a".repeat(1000);

      await postMessage(bob, { ...scope(request), body }, getClient);

      expect((await storedMessages(request.id))[0]?.body).toBe(body);
    });

    it("takes the sender from the session user even if the input names someone else", async () => {
      const request = await requestWith("PENDING");
      const input = { ...scope(request), body: "hi", senderId: lena.id };

      await postMessage(bob, input, getClient);

      expect((await storedMessages(request.id))[0]?.senderId).toBe(bob.id);
    });

    it("stores markup as plain text, unchanged", async () => {
      const request = await requestWith("PENDING");

      await postMessage(bob, { ...scope(request), body: "<img src=x onerror=alert(1)>" }, getClient);

      expect((await storedMessages(request.id))[0]?.body).toBe("<img src=x onerror=alert(1)>");
    });
  });

  // ---------- AC5: read-only when closed ----------

  describe("AC5: closed threads are read-only but readable", () => {
    const closed: [string, BorrowRequestStatus, LoanStatus | undefined, string][] = [
      ["a declined request", "DECLINED", undefined, "DECLINED"],
      ["a cancelled request", "CANCELLED", undefined, "CANCELLED"],
      ["a returned loan", "APPROVED", "RETURNED", "RETURNED"],
      ["a cancelled loan", "APPROVED", "CANCELLED", "CANCELLED"],
    ];

    it.each(closed)("%s: both parties can read, nobody can post", async (_label, status, loanStatus, state) => {
      const request = await requestWith(status, loanStatus);
      await seed(request.id, bob, "history", 1);

      for (const user of [bob, lena]) {
        const result = await listMessages(user, scope(request), getClient);
        expect(result).toMatchObject({ status: "ok", state, writable: false });
        expect(result.status === "ok" && result.messages).toHaveLength(1);

        expect(await postMessage(user, { ...scope(request), body: "too late" }, getClient)).toEqual({
          status: "read_only",
        });
      }
      expect(await db.message.count({ where: { requestId: request.id } })).toBe(1);
    });

    it.each<[string, LoanStatus, string]>([
      ["an approved loan", "ACTIVE", "APPROVED"],
      ["a picked up loan", "PICKED_UP", "PICKED_UP"],
      ["a legacy overdue loan", "OVERDUE", "PICKED_UP"],
    ])("%s stays writable", async (_label, loanStatus, state) => {
      const request = await requestWith("APPROVED", loanStatus);

      const result = await postMessage(bob, { ...scope(request), body: "still open" }, getClient);
      const listing = await listMessages(lena, scope(request), getClient);

      expect(result.status).toBe("ok");
      expect(listing).toMatchObject({ status: "ok", state, writable: true });
    });

    it("closes the thread when the lender confirms the return through the real lifecycle", async () => {
      const request = await requestWith("PENDING");
      await approveLoanRequest(lena, scope(request), getClient);
      const loan = await db.loan.findUniqueOrThrow({ where: { requestId: request.id }, select: { id: true } });
      await transitionLoan(lena, { communityId: alpha.id, loanId: loan.id, action: "confirmPickup" }, new Date(), getClient);
      expect((await postMessage(bob, { ...scope(request), body: "on my way" }, getClient)).status).toBe("ok");

      await transitionLoan(lena, { communityId: alpha.id, loanId: loan.id, action: "confirmReturn" }, new Date(), getClient);

      expect(await postMessage(bob, { ...scope(request), body: "thanks" }, getClient)).toEqual({ status: "read_only" });
      expect(await listMessages(bob, scope(request), getClient)).toMatchObject({ state: "RETURNED", writable: false });
    });

    it("an outsider gets the same denial on a closed thread, not read-only", async () => {
      const request = await requestWith("APPROVED", "RETURNED");

      expect(await postMessage(cara, { ...scope(request), body: "hi" }, getClient)).toEqual({ status: "forbidden" });
    });

    describe("concurrency", () => {
      it("never posts into a thread whose return was already committed (waits for the lock, then sees it closed)", async () => {
        const request = await requestWith("APPROVED", "PICKED_UP");
        const loan = await db.loan.findUniqueOrThrow({ where: { requestId: request.id }, select: { id: true } });

        let locked!: () => void;
        const lockHeld = new Promise<void>((resolve) => (locked = resolve));

        // A competing transaction locks the request and loan rows, marks the loan returned, and commits late.
        const returning = db.$transaction(async (tx) => {
          await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "BorrowRequest" WHERE "id" = ${request.id} FOR UPDATE`);
          await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "Loan" WHERE "id" = ${loan.id} FOR UPDATE`);
          await tx.loan.update({ where: { id: loan.id }, data: { status: "RETURNED", returnedAt: new Date() } });
          locked();
          await sleep(400);
        });

        await lockHeld;
        const posting = postMessage(bob, { ...scope(request), body: "racing the return" }, getClient);
        await returning;
        const result = await posting;

        expect(result).toEqual({ status: "read_only" });
        expect(await db.message.count({ where: { requestId: request.id } })).toBe(0);
      });

      it("keeps a thread consistent when posts race the return many times", async () => {
        for (let round = 0; round < 5; round += 1) {
          const request = await requestWith("APPROVED", "PICKED_UP");
          const loan = await db.loan.findUniqueOrThrow({ where: { requestId: request.id }, select: { id: true } });

          const [posted] = await Promise.all([
            postMessage(bob, { ...scope(request), body: `round ${round}` }, getClient),
            transitionLoan(lena, { communityId: alpha.id, loanId: loan.id, action: "confirmReturn" }, new Date(), getClient),
          ]);

          const stored = await db.message.count({ where: { requestId: request.id } });
          expect(["ok", "read_only"]).toContain(posted.status);
          expect(stored).toBe(posted.status === "ok" ? 1 : 0);
          expect((await db.loan.findUniqueOrThrow({ where: { id: loan.id } })).status).toBe("RETURNED");
          expect(await postMessage(bob, { ...scope(request), body: "after" }, getClient)).toEqual({
            status: "read_only",
          });
        }
      });
    });
  });

  // ---------- AC6: unread counts ----------

  describe("AC6: unread counts", () => {
    it("counts the other participant's messages and excludes the caller's own", async () => {
      const request = await requestWith("PENDING");
      await seed(request.id, bob, "b1", 1);
      await seed(request.id, bob, "b2", 2);
      await seed(request.id, lena, "l1", 3);

      expect((await getUnreadCounts(lena, alpha.id, [request.id], getClient)).get(request.id)).toBe(2);
      expect((await getUnreadCounts(bob, alpha.id, [request.id], getClient)).get(request.id)).toBe(1);
    });

    it("maps a thread with nothing unread to 0", async () => {
      const request = await requestWith("PENDING");
      await seed(request.id, bob, "mine", 1);

      expect((await getUnreadCounts(bob, alpha.id, [request.id], getClient)).get(request.id)).toBe(0);
    });

    it("counts several requests at once, separately", async () => {
      const first = await requestWith("PENDING");
      const second = await requestWith("APPROVED", "ACTIVE");
      await seed(first.id, bob, "a", 1);
      await seed(second.id, bob, "b", 2);
      await seed(second.id, bob, "c", 3);

      const counts = await getUnreadCounts(lena, alpha.id, [first.id, second.id], getClient);

      expect(counts.get(first.id)).toBe(1);
      expect(counts.get(second.id)).toBe(2);
    });

    it("counts only messages newer than the caller's marker", async () => {
      const request = await requestWith("PENDING");
      await seed(request.id, bob, "one", 1);
      const second = await seed(request.id, bob, "two", 2);
      await seed(request.id, bob, "three", 3);

      expect(await markConversationRead(lena, { ...scope(request), messageId: second.id }, getClient)).toBe("ok");

      expect((await getUnreadCounts(lena, alpha.id, [request.id], getClient)).get(request.id)).toBe(1);
    });

    it("stores only the caller's own marker and leaves the other participant's alone", async () => {
      const request = await requestWith("PENDING");
      const first = await seed(request.id, bob, "one", 1);
      const second = await seed(request.id, lena, "two", 2);
      await markConversationRead(lena, { ...scope(request), messageId: first.id }, getClient);
      const lenaBefore = await db.conversationRead.findUniqueOrThrow({
        where: { requestId_userId: { requestId: request.id, userId: lena.id } },
      });

      await markConversationRead(bob, { ...scope(request), messageId: second.id }, getClient);

      const rows = await db.conversationRead.findMany({ where: { requestId: request.id } });
      expect(rows.map((r) => r.userId).sort()).toEqual([bob.id, lena.id].sort());
      expect(rows.find((r) => r.userId === lena.id)?.lastReadAt).toEqual(lenaBefore.lastReadAt);
      expect((await getUnreadCounts(bob, alpha.id, [request.id], getClient)).get(request.id)).toBe(0);
    });

    it("never moves the marker backwards", async () => {
      const request = await requestWith("PENDING");
      const first = await seed(request.id, bob, "one", 1);
      const second = await seed(request.id, bob, "two", 2);
      await seed(request.id, bob, "three", 3);
      await markConversationRead(lena, { ...scope(request), messageId: second.id }, getClient);
      const marker = await db.conversationRead.findUniqueOrThrow({
        where: { requestId_userId: { requestId: request.id, userId: lena.id } },
      });

      const result = await markConversationRead(lena, { ...scope(request), messageId: first.id }, getClient);

      expect(result).toBe("ok");
      const after = await db.conversationRead.findUniqueOrThrow({
        where: { requestId_userId: { requestId: request.id, userId: lena.id } },
      });
      expect(after.lastReadAt.getTime()).toBe(marker.lastReadAt.getTime());
      expect((await getUnreadCounts(lena, alpha.id, [request.id], getClient)).get(request.id)).toBe(1);
    });

    it("moves the marker forward on a later call", async () => {
      const request = await requestWith("PENDING");
      const first = await seed(request.id, bob, "one", 1);
      const second = await seed(request.id, bob, "two", 2);
      await markConversationRead(lena, { ...scope(request), messageId: first.id }, getClient);

      await markConversationRead(lena, { ...scope(request), messageId: second.id }, getClient);

      expect((await getUnreadCounts(lena, alpha.id, [request.id], getClient)).get(request.id)).toBe(0);
      expect(await db.conversationRead.count({ where: { requestId: request.id, userId: lena.id } })).toBe(1);
    });

    it("refuses a message from another conversation and writes no marker", async () => {
      const mine = await requestWith("PENDING");
      const other = await requestWith("PENDING");
      const foreign = await seed(other.id, bob, "elsewhere", 1);

      const result = await markConversationRead(lena, { ...scope(mine), messageId: foreign.id }, getClient);

      expect(result).toBe("forbidden");
      expect(await db.conversationRead.count({ where: { userId: lena.id } })).toBe(0);
    });

    it("refuses a message ID that does not exist and writes no marker", async () => {
      const request = await requestWith("PENDING");

      const result = await markConversationRead(lena, { ...scope(request), messageId: "no-such-message" }, getClient);

      expect(result).toBe("forbidden");
      expect(await db.conversationRead.count({ where: { requestId: request.id } })).toBe(0);
    });

    it("gives outsiders and other-community members no entry", async () => {
      const request = await requestWith("PENDING");
      await seed(request.id, bob, "secret", 1);

      for (const [user, communityId] of [
        [cara, alpha.id],
        [dave, alpha.id],
        [eve, alpha.id],
        [eve, beta.id],
        [lena, beta.id],
      ] as [Ref, string][]) {
        expect((await getUnreadCounts(user, communityId, [request.id], getClient)).has(request.id)).toBe(false);
      }
    });

    it("still reads and counts closed threads", async () => {
      const request = await requestWith("APPROVED", "RETURNED");
      const message = await seed(request.id, bob, "thanks!", 1);

      expect((await getUnreadCounts(lena, alpha.id, [request.id], getClient)).get(request.id)).toBe(1);
      expect(await markConversationRead(lena, { ...scope(request), messageId: message.id }, getClient)).toBe("ok");
      expect((await getUnreadCounts(lena, alpha.id, [request.id], getClient)).get(request.id)).toBe(0);
    });
  });
});
