import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  getUnreadCounts,
  listMessages,
  markConversationRead,
  postMessage,
  type MessagesDb,
} from "@/server/dal/messages";

// US-9 (#22) at the data-access layer, with NO database: the Prisma delegates
// are replaced by a small in-memory fake that really evaluates `where` clauses
// (AND/OR/NOT, scalar operators, relation `some`/`is`). So these tests check
// what the queries let through, not how they are spelled.
//
// Limit of this fake: it does not interpret raw SQL. `$queryRaw` throws, so if
// the implementation locks rows with raw SQL, the posting tests here need the
// parent's decision (the lock itself is covered by prisma/loan-chat.test.ts).

type Row = Record<string, unknown>;
type TableName = "users" | "communities" | "memberships" | "items" | "requests" | "loans" | "messages" | "reads";
type Relation = { table: TableName; local: string; foreign: string; many?: boolean };
type Tables = Record<TableName, Row[]>;

const RELATIONS: Partial<Record<TableName, Record<string, Relation>>> = {
  requests: {
    item: { table: "items", local: "itemId", foreign: "id" },
    borrower: { table: "users", local: "borrowerId", foreign: "id" },
    loan: { table: "loans", local: "id", foreign: "requestId" },
    messages: { table: "messages", local: "id", foreign: "requestId", many: true },
    chatReads: { table: "reads", local: "id", foreign: "requestId", many: true },
  },
  items: {
    community: { table: "communities", local: "communityId", foreign: "id" },
    owner: { table: "users", local: "ownerId", foreign: "id" },
  },
  communities: { memberships: { table: "memberships", local: "id", foreign: "communityId", many: true } },
  memberships: {
    user: { table: "users", local: "userId", foreign: "id" },
    community: { table: "communities", local: "communityId", foreign: "id" },
  },
  messages: {
    sender: { table: "users", local: "senderId", foreign: "id" },
    request: { table: "requests", local: "requestId", foreign: "id" },
  },
  reads: {
    user: { table: "users", local: "userId", foreign: "id" },
    request: { table: "requests", local: "requestId", foreign: "id" },
  },
};

const RELATION_DEPTH = 4;

function isRow(value: unknown): value is Row {
  return typeof value === "object" && value !== null && !Array.isArray(value) && !(value instanceof Date);
}

function same(a: unknown, b: unknown): boolean {
  if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime();
  return a === b;
}

function compare(a: unknown, b: unknown): number {
  const x = a instanceof Date ? a.getTime() : (a as string | number);
  const y = b instanceof Date ? b.getTime() : (b as string | number);
  return x < y ? -1 : x > y ? 1 : 0;
}

function matchScalar(value: unknown, cond: unknown): boolean {
  if (cond === null) return value === null || value === undefined;
  if (!isRow(cond)) return same(value, cond);
  return Object.entries(cond).every(([op, arg]) => {
    switch (op) {
      case "equals":
        return same(value, arg);
      case "in":
        return (arg as unknown[]).some((candidate) => same(value, candidate));
      case "notIn":
        return !(arg as unknown[]).some((candidate) => same(value, candidate));
      case "not":
        return !matchScalar(value, arg);
      case "gt":
        return value != null && compare(value, arg) > 0;
      case "gte":
        return value != null && compare(value, arg) >= 0;
      case "lt":
        return value != null && compare(value, arg) < 0;
      case "lte":
        return value != null && compare(value, arg) <= 0;
      default:
        throw new Error(`fake: unsupported operator ${op}`);
    }
  });
}

function createFake() {
  const base = new Date("2030-06-11T09:00:00.000Z");
  let tables: Tables = {
    users: [],
    communities: [],
    memberships: [],
    items: [],
    requests: [],
    loans: [],
    messages: [],
    reads: [],
  };
  const log: { model: string; op: string; inTx: boolean }[] = [];
  const hooks: { onTransactionStart?: () => void } = {};
  let txDepth = 0;
  let nextId = 1;

  function related(table: TableName, row: Row, rel: Relation): Row[] {
    return tables[rel.table].filter((candidate) => same(candidate[rel.foreign], row[rel.local]));
  }

  function withRelations(table: TableName, row: Row, depth: number): Row {
    const out: Row = { ...row };
    if (depth <= 0) return out;
    for (const [name, rel] of Object.entries(RELATIONS[table] ?? {})) {
      const found = related(table, row, rel).map((r) => withRelations(rel.table, r, depth - 1));
      out[name] = rel.many ? found : (found[0] ?? null);
    }
    return out;
  }

  function matches(table: TableName, row: Row, where: unknown): boolean {
    if (!isRow(where)) return true;
    return Object.entries(where).every(([key, cond]) => {
      if (cond === undefined) return true;
      if (key === "AND") return (Array.isArray(cond) ? cond : [cond]).every((w) => matches(table, row, w));
      if (key === "OR") return (cond as unknown[]).some((w) => matches(table, row, w));
      if (key === "NOT") return !(Array.isArray(cond) ? cond : [cond]).some((w) => matches(table, row, w));
      if (key === "requestId_userId") {
        const compound = cond as Row;
        return same(row.requestId, compound.requestId) && same(row.userId, compound.userId);
      }
      const rel = RELATIONS[table]?.[key];
      if (rel) {
        const found = related(table, row, rel);
        if (rel.many) {
          const filter = cond as Row;
          if (filter.some !== undefined) return found.some((r) => matches(rel.table, r, filter.some));
          if (filter.none !== undefined) return !found.some((r) => matches(rel.table, r, filter.none));
          if (filter.every !== undefined) return found.every((r) => matches(rel.table, r, filter.every));
          return true;
        }
        if (cond === null) return found.length === 0;
        const filter = cond as Row;
        if ("is" in filter) {
          return filter.is === null ? found.length === 0 : found.length > 0 && matches(rel.table, found[0]!, filter.is);
        }
        if ("isNot" in filter) return !(found.length > 0 && matches(rel.table, found[0]!, filter.isNot));
        return found.length > 0 && matches(rel.table, found[0]!, cond);
      }
      return matchScalar(row[key], cond);
    });
  }

  function query(table: TableName, op: string, args: Row = {}): Row[] {
    log.push({ model: table, op, inTx: txDepth > 0 });
    let rows = tables[table].filter((row) => matches(table, row, args.where));
    const orderBy = ([] as unknown[]).concat(args.orderBy ?? []);
    if (orderBy.length > 0) {
      rows = [...rows].sort((a, b) => {
        for (const order of orderBy as Row[]) {
          for (const [field, dir] of Object.entries(order)) {
            const c = compare(a[field], b[field]);
            if (c !== 0) return dir === "desc" ? -c : c;
          }
        }
        return 0;
      });
    }
    if (isRow(args.cursor)) {
      const [[field, value]] = Object.entries(args.cursor) as [[string, unknown]];
      const index = rows.findIndex((row) => same(row[field], value));
      rows = index === -1 ? [] : rows.slice(index);
    }
    if (typeof args.skip === "number") rows = rows.slice(args.skip);
    if (typeof args.take === "number") rows = args.take < 0 ? rows.slice(args.take) : rows.slice(0, args.take);
    return rows.map((row) => withRelations(table, row, RELATION_DEPTH));
  }

  function resolveConnects(data: Row): Row {
    const out: Row = {};
    for (const [key, value] of Object.entries(data)) {
      if (isRow(value) && isRow(value.connect)) {
        out[`${key}Id`] = value.connect.id;
      } else {
        out[key] = value;
      }
    }
    return out;
  }

  function insert(table: TableName, op: string, data: Row): Row {
    log.push({ model: table, op, inTx: txDepth > 0 });
    const row: Row = { id: `gen${nextId++}`, ...resolveConnects(data) };
    if (table === "messages" && !(row.createdAt instanceof Date)) {
      row.createdAt = new Date(base.getTime() + 1_000_000 + nextId * 1000);
    }
    tables[table].push(row);
    return withRelations(table, row, RELATION_DEPTH);
  }

  function update(table: TableName, op: string, where: unknown, data: Row): number {
    log.push({ model: table, op, inTx: txDepth > 0 });
    const targets = tables[table].filter((row) => matches(table, row, where));
    for (const row of targets) Object.assign(row, data);
    return targets.length;
  }

  function delegate(table: TableName) {
    const first = (op: string) => async (args?: Row) => query(table, op, args)[0] ?? null;
    const firstOrThrow = (op: string) => async (args?: Row) => {
      const row = query(table, op, args)[0];
      if (!row) throw new Error("fake: record not found");
      return row;
    };
    return {
      findMany: async (args?: Row) => query(table, "findMany", args),
      findFirst: first("findFirst"),
      findUnique: first("findUnique"),
      findFirstOrThrow: firstOrThrow("findFirstOrThrow"),
      findUniqueOrThrow: firstOrThrow("findUniqueOrThrow"),
      count: async (args?: Row) => query(table, "count", args).length,
      create: async (args: Row) => insert(table, "create", args.data as Row),
      createMany: async (args: Row) => {
        const rows = args.data as Row[];
        rows.forEach((data) => insert(table, "create", data));
        return { count: rows.length };
      },
      update: async (args: Row) => {
        update(table, "update", args.where, args.data as Row);
        return query(table, "update", { where: args.where })[0] ?? null;
      },
      updateMany: async (args: Row) => ({ count: update(table, "updateMany", args.where, args.data as Row) }),
      upsert: async (args: Row) => {
        const existing = query(table, "upsert", { where: args.where })[0];
        if (existing) {
          update(table, "update", args.where, args.update as Row);
          return query(table, "upsert", { where: args.where })[0];
        }
        return insert(table, "create", args.create as Row);
      },
      groupBy: async (args: Row) => {
        const by = args.by as string[];
        const rows = query(table, "groupBy", { where: args.where });
        const groups = new Map<string, Row[]>();
        for (const row of rows) {
          const key = JSON.stringify(by.map((field) => row[field]));
          groups.set(key, [...(groups.get(key) ?? []), row]);
        }
        return [...groups.values()].map((members) => ({
          ...Object.fromEntries(by.map((field) => [field, members[0]![field]])),
          _count: { _all: members.length, id: members.length },
        }));
      },
    };
  }

  const client = {
    borrowRequest: delegate("requests"),
    message: delegate("messages"),
    conversationRead: delegate("reads"),
    // Row locks (`SELECT ... FOR SHARE`) are raw SQL. The fake can't interpret
    // them and returns nothing: authorization never depends on their result
    // (the delegate reads decide), and the locking itself is covered by
    // prisma/loan-chat.test.ts.
    $queryRaw: async () => [],
    $transaction: async (fn: (tx: unknown) => Promise<unknown>) => {
      const snapshot = structuredClone(tables);
      hooks.onTransactionStart?.();
      txDepth += 1;
      try {
        return await fn(client);
      } catch (error) {
        tables = snapshot;
        throw error;
      } finally {
        txDepth -= 1;
      }
    },
  };

  const rows = {
    get tables() {
      return tables;
    },
  };

  return { db: client as unknown as MessagesDb, rows, log, hooks, base };
}

// ---------- The world ----------
//   alpha: lena (owns "Drill", lender), bob (borrower), cara (outsider member), dave (ADMIN)
//   beta:  eve
//   request r1: bob borrows "Drill" in alpha

const LENA = { id: "lena" };
const BOB = { id: "bob" };
const CARA = { id: "cara" };
const DAVE = { id: "dave" };
const EVE = { id: "eve" };
const SCOPE = { communityId: "alpha", requestId: "r1" };

type RequestStatus = "PENDING" | "APPROVED" | "DECLINED" | "CANCELLED";
type LoanStatus = "ACTIVE" | "PICKED_UP" | "OVERDUE" | "RETURNED" | "CANCELLED";

function createWorld(requestStatus: RequestStatus = "PENDING", loanStatus: LoanStatus | null = null) {
  const fake = createFake();
  const t = fake.rows.tables;
  t.users.push(
    ...[
      ["lena", "Lena"],
      ["bob", "Bob"],
      ["cara", "Cara"],
      ["dave", "Dave"],
      ["eve", "Eve"],
    ].map(([id, name]) => ({ id, name })),
  );
  t.communities.push({ id: "alpha" }, { id: "beta" });
  t.memberships.push(
    { id: "m-lena", userId: "lena", communityId: "alpha", role: "MEMBER" },
    { id: "m-bob", userId: "bob", communityId: "alpha", role: "MEMBER" },
    { id: "m-cara", userId: "cara", communityId: "alpha", role: "MEMBER" },
    { id: "m-dave", userId: "dave", communityId: "alpha", role: "ADMIN" },
    { id: "m-eve", userId: "eve", communityId: "beta", role: "MEMBER" },
  );
  t.items.push({ id: "i1", communityId: "alpha", ownerId: "lena", title: "Drill" });
  t.requests.push({ id: "r1", itemId: "i1", borrowerId: "bob", status: requestStatus });
  if (loanStatus) {
    t.loans.push({ id: "l1", requestId: "r1", itemId: "i1", borrowerId: "bob", lenderId: "lena", status: loanStatus });
  }

  let seq = 0;
  function say(senderId: string, body: string, requestId = "r1") {
    seq += 1;
    const row = { id: `msg${String(seq).padStart(2, "0")}`, requestId, senderId, body, createdAt: new Date(fake.base.getTime() + seq * 1000) };
    t.messages.push(row);
    return row;
  }

  function setState(request: RequestStatus, loan: LoanStatus | null) {
    const r = t.requests.find((row) => row.id === "r1")!;
    r.status = request;
    t.loans = t.loans.filter((row) => row.requestId !== "r1");
    if (loan) {
      t.loans.push({ id: "l1", requestId: "r1", itemId: "i1", borrowerId: "bob", lenderId: "lena", status: loan });
    }
  }

  const getClient = () => fake.db;
  return { ...fake, t, say, setState, getClient };
}

function messagesOf(world: ReturnType<typeof createWorld>, requestId = "r1") {
  return world.t.messages.filter((m) => m.requestId === requestId);
}

const FORBIDDEN = { status: "forbidden" } as const;

// A viewer who must never get anything: not a participant, wrong community,
// no longer a member, or unknown.
const DENIED: { label: string; user: { id: string }; scope: typeof SCOPE; setup?: (w: ReturnType<typeof createWorld>) => void }[] = [
  { label: "an outsider who is a member of the same community", user: CARA, scope: SCOPE },
  { label: "a community admin who is not a participant", user: DAVE, scope: SCOPE },
  { label: "a member of another community", user: EVE, scope: SCOPE },
  { label: "a user who does not exist", user: { id: "ghost" }, scope: SCOPE },
  { label: "a participant naming another community", user: BOB, scope: { communityId: "beta", requestId: "r1" } },
  { label: "the lender naming another community", user: LENA, scope: { communityId: "beta", requestId: "r1" } },
  { label: "a participant asking for an unknown request", user: BOB, scope: { communityId: "alpha", requestId: "nope" } },
  {
    label: "the borrower after leaving the community",
    user: BOB,
    scope: SCOPE,
    setup: (w) => {
      w.t.memberships = w.t.memberships.filter((m) => m.userId !== "bob");
    },
  },
  {
    label: "the lender after leaving the community",
    user: LENA,
    scope: SCOPE,
    setup: (w) => {
      w.t.memberships = w.t.memberships.filter((m) => m.userId !== "lena");
    },
  },
];

let world: ReturnType<typeof createWorld>;

beforeEach(() => {
  world = createWorld();
});

// ---------- listMessages ----------

describe("listMessages", () => {
  it("AC1: a borrower on a pending request sees the thread, oldest first, with their own messages marked", async () => {
    world.say("bob", "Is it free Friday?");
    world.say("lena", "Yes");

    const result = await listMessages(BOB, SCOPE, world.getClient);

    expect(result).toEqual({
      status: "ok",
      messages: [
        { id: "msg01", mine: true, senderName: "Bob", body: "Is it free Friday?", createdAt: expect.any(Date) },
        { id: "msg02", mine: false, senderName: "Lena", body: "Yes", createdAt: expect.any(Date) },
      ],
      state: "REQUESTED",
      writable: true,
      itemTitle: "Drill",
      otherPartyName: "Lena",
    });
  });

  it("AC1: the lender sees the same thread from their side", async () => {
    world.say("bob", "Hello");

    const result = await listMessages(LENA, SCOPE, world.getClient);

    expect(result).toMatchObject({
      status: "ok",
      messages: [{ id: "msg01", mine: false, senderName: "Bob" }],
      otherPartyName: "Bob",
      state: "REQUESTED",
    });
  });

  it("AC1: the same thread continues after approval", async () => {
    world.say("bob", "Before approval");
    world.setState("APPROVED", "ACTIVE");
    world.say("lena", "After approval");

    const result = await listMessages(BOB, SCOPE, world.getClient);

    expect(result).toMatchObject({ status: "ok", state: "APPROVED", writable: true });
    expect(result.status === "ok" && result.messages.map((m) => m.body)).toEqual(["Before approval", "After approval"]);
  });

  it("never exposes a sender ID", async () => {
    world.say("bob", "Hello");

    const result = await listMessages(LENA, SCOPE, world.getClient);

    expect(JSON.stringify(result)).not.toContain('"senderId"');
    expect(JSON.stringify(result)).not.toContain('"bob"');
  });

  it("AC3: with a cursor, returns only messages after it", async () => {
    world.say("bob", "one");
    const second = world.say("lena", "two");
    world.say("bob", "three");

    const result = await listMessages(LENA, { ...SCOPE, after: second.id }, world.getClient);

    expect(result.status === "ok" && result.messages.map((m) => m.body)).toEqual(["three"]);
  });

  it("AC3: with the cursor at the newest message, returns nothing new", async () => {
    const only = world.say("bob", "one");

    const result = await listMessages(LENA, { ...SCOPE, after: only.id }, world.getClient);

    expect(result).toMatchObject({ status: "ok", messages: [] });
  });

  it("does not mark anything read", async () => {
    world.say("bob", "one");

    await listMessages(LENA, SCOPE, world.getClient);

    expect(world.t.reads).toEqual([]);
  });

  it("does not show messages of another request", async () => {
    world.t.requests.push({ id: "r2", itemId: "i1", borrowerId: "cara", status: "PENDING" });
    world.say("cara", "private to r2", "r2");
    world.say("bob", "in r1");

    const result = await listMessages(BOB, SCOPE, world.getClient);

    expect(result.status === "ok" && result.messages.map((m) => m.body)).toEqual(["in r1"]);
  });

  describe("AC2: one answer for every denial", () => {
    it.each(DENIED)("denies $label", async ({ user, scope, setup }) => {
      world.say("bob", "secret plans");
      setup?.(world);

      const result = await listMessages(user, scope, world.getClient);

      expect(result).toEqual(FORBIDDEN);
    });
  });

  describe("AC5: lifecycle state", () => {
    it.each<[string, RequestStatus, LoanStatus | null, string, boolean]>([
      ["a pending request", "PENDING", null, "REQUESTED", true],
      ["an approved request with an active loan", "APPROVED", "ACTIVE", "APPROVED", true],
      ["a picked up loan", "APPROVED", "PICKED_UP", "PICKED_UP", true],
      ["a legacy overdue loan", "APPROVED", "OVERDUE", "PICKED_UP", true],
      ["a declined request", "DECLINED", null, "DECLINED", false],
      ["a cancelled request", "CANCELLED", null, "CANCELLED", false],
      ["a returned loan", "APPROVED", "RETURNED", "RETURNED", false],
      ["a cancelled loan", "APPROVED", "CANCELLED", "CANCELLED", false],
    ])("reports %s as %s", async (_label, requestStatus, loanStatus, state, writable) => {
      world.setState(requestStatus, loanStatus);
      world.say("bob", "history");

      const result = await listMessages(BOB, SCOPE, world.getClient);

      expect(result).toMatchObject({ status: "ok", state, writable });
      expect(result.status === "ok" && result.messages).toHaveLength(1);
    });
  });
});

// ---------- postMessage ----------

describe("postMessage", () => {
  it("AC1: stores the message from the session user and returns it as theirs", async () => {
    const result = await postMessage(BOB, { ...SCOPE, body: "Can I borrow it?" }, world.getClient);

    expect(result).toEqual({
      status: "ok",
      message: { id: expect.any(String), mine: true, senderName: "Bob", body: "Can I borrow it?", createdAt: expect.any(Date) },
    });
    expect(messagesOf(world)).toEqual([
      expect.objectContaining({ requestId: "r1", senderId: "bob", body: "Can I borrow it?" }),
    ]);
  });

  it("AC1: the lender can post too", async () => {
    const result = await postMessage(LENA, { ...SCOPE, body: "Sure" }, world.getClient);

    expect(result).toMatchObject({ status: "ok", message: { mine: true, senderName: "Lena" } });
    expect(messagesOf(world)[0]).toMatchObject({ senderId: "lena" });
  });

  it("takes the sender from the session user, never from the input", async () => {
    const input = { ...SCOPE, body: "Hi", senderId: "lena" };

    await postMessage(BOB, input, world.getClient);

    expect(messagesOf(world)).toEqual([expect.objectContaining({ senderId: "bob" })]);
  });

  it("the message appears in the other party's next list (AC3)", async () => {
    const posted = await postMessage(BOB, { ...SCOPE, body: "Ping" }, world.getClient);

    const result = await listMessages(LENA, SCOPE, world.getClient);

    expect(result.status === "ok" && result.messages.map((m) => m.body)).toEqual(["Ping"]);
    expect(posted.status === "ok" && result.status === "ok" && result.messages[0]?.id).toBe(
      posted.status === "ok" ? posted.message.id : "",
    );
  });

  it("checks the lifecycle and writes inside one transaction", async () => {
    await postMessage(BOB, { ...SCOPE, body: "Hi" }, world.getClient);

    expect(world.log).toContainEqual({ model: "requests", op: expect.stringMatching(/^find/), inTx: true });
    expect(world.log).toContainEqual({ model: "messages", op: "create", inTx: true });
  });

  describe("AC2: one answer for every denial", () => {
    it.each(DENIED)("denies $label and stores nothing", async ({ user, scope, setup }) => {
      setup?.(world);

      const result = await postMessage(user, { ...scope, body: "let me in" }, world.getClient);

      expect(result).toEqual(FORBIDDEN);
      expect(world.t.messages).toEqual([]);
    });
  });

  describe("AC5: read-only threads", () => {
    it.each<[string, RequestStatus, LoanStatus | null]>([
      ["a declined request", "DECLINED", null],
      ["a cancelled request", "CANCELLED", null],
      ["a returned loan", "APPROVED", "RETURNED"],
      ["a cancelled loan", "APPROVED", "CANCELLED"],
    ])("refuses a post on %s and stores nothing", async (_label, requestStatus, loanStatus) => {
      world.setState(requestStatus, loanStatus);

      for (const user of [BOB, LENA]) {
        const result = await postMessage(user, { ...SCOPE, body: "too late" }, world.getClient);
        expect(result).toEqual({ status: "read_only" });
      }
      expect(world.t.messages).toEqual([]);
    });

    it.each<[string, RequestStatus, LoanStatus | null]>([
      ["a pending request", "PENDING", null],
      ["an approved request", "APPROVED", "ACTIVE"],
      ["a picked up loan", "APPROVED", "PICKED_UP"],
      ["a legacy overdue loan", "APPROVED", "OVERDUE"],
    ])("allows a post on %s", async (_label, requestStatus, loanStatus) => {
      world.setState(requestStatus, loanStatus);

      const result = await postMessage(BOB, { ...SCOPE, body: "Still open" }, world.getClient);

      expect(result.status).toBe("ok");
      expect(messagesOf(world)).toHaveLength(1);
    });

    it("answers forbidden, not read-only, to an outsider on a closed thread (no state leak)", async () => {
      world.setState("APPROVED", "RETURNED");

      const result = await postMessage(CARA, { ...SCOPE, body: "hi" }, world.getClient);

      expect(result).toEqual(FORBIDDEN);
    });

    it("refuses a post when the loan is returned between the caller's earlier read and the post", async () => {
      world.setState("APPROVED", "PICKED_UP");
      world.hooks.onTransactionStart = () => world.setState("APPROVED", "RETURNED");

      const result = await postMessage(BOB, { ...SCOPE, body: "racing" }, world.getClient);

      expect(result).toEqual({ status: "read_only" });
      expect(world.t.messages).toEqual([]);
    });

    it("refuses a post when a pending request is cancelled between the read and the post", async () => {
      world.hooks.onTransactionStart = () => world.setState("CANCELLED", null);

      const result = await postMessage(BOB, { ...SCOPE, body: "racing" }, world.getClient);

      expect(result).toEqual({ status: "read_only" });
      expect(world.t.messages).toEqual([]);
    });
  });
});

// ---------- markConversationRead + getUnreadCounts ----------

describe("getUnreadCounts (AC6)", () => {
  it("counts every message from the other participant when there is no marker", async () => {
    world.say("bob", "one");
    world.say("bob", "two");

    const counts = await getUnreadCounts(LENA, "alpha", ["r1"], world.getClient);

    expect(counts.get("r1")).toBe(2);
  });

  it("excludes the caller's own messages", async () => {
    world.say("bob", "mine");
    world.say("lena", "theirs");
    world.say("bob", "mine again");

    expect((await getUnreadCounts(BOB, "alpha", ["r1"], world.getClient)).get("r1")).toBe(1);
    expect((await getUnreadCounts(LENA, "alpha", ["r1"], world.getClient)).get("r1")).toBe(2);
  });

  it("maps a thread with nothing unread to 0", async () => {
    world.say("bob", "mine");

    const counts = await getUnreadCounts(BOB, "alpha", ["r1"], world.getClient);

    expect(counts.get("r1")).toBe(0);
  });

  it("counts only messages newer than the caller's marker", async () => {
    world.say("bob", "one");
    const second = world.say("bob", "two");
    world.say("bob", "three");
    await markConversationRead(LENA, { ...SCOPE, messageId: second.id }, world.getClient);

    const counts = await getUnreadCounts(LENA, "alpha", ["r1"], world.getClient);

    expect(counts.get("r1")).toBe(1);
  });

  it("keeps each participant's count independent", async () => {
    world.say("bob", "to lena");
    const toBob = world.say("lena", "to bob");
    await markConversationRead(BOB, { ...SCOPE, messageId: toBob.id }, world.getClient);

    expect((await getUnreadCounts(BOB, "alpha", ["r1"], world.getClient)).get("r1")).toBe(0);
    expect((await getUnreadCounts(LENA, "alpha", ["r1"], world.getClient)).get("r1")).toBe(1);
  });

  it("counts each request separately", async () => {
    world.t.items.push({ id: "i2", communityId: "alpha", ownerId: "lena", title: "Saw" });
    world.t.requests.push({ id: "r2", itemId: "i2", borrowerId: "bob", status: "PENDING" });
    world.say("bob", "a");
    world.say("bob", "b", "r2");
    world.say("bob", "c", "r2");
    world.say("bob", "d", "r2");

    const counts = await getUnreadCounts(LENA, "alpha", ["r1", "r2"], world.getClient);

    expect(counts.get("r1")).toBe(1);
    expect(counts.get("r2")).toBe(3);
  });

  it.each([
    ["an outsider in the same community", CARA, "alpha"],
    ["a community admin who is not a participant", DAVE, "alpha"],
    ["a member of another community", EVE, "alpha"],
    ["a participant naming another community", LENA, "beta"],
  ])("gives %s no entry", async (_label, user, communityId) => {
    world.say("bob", "secret");

    const counts = await getUnreadCounts(user, communityId, ["r1"], world.getClient);

    expect(counts.has("r1")).toBe(false);
  });

  it("gives no entry for an unknown request and still answers the others", async () => {
    world.say("bob", "one");

    const counts = await getUnreadCounts(LENA, "alpha", ["r1", "nope"], world.getClient);

    expect(counts.has("nope")).toBe(false);
    expect(counts.get("r1")).toBe(1);
  });

  it("counts closed threads too", async () => {
    world.setState("APPROVED", "RETURNED");
    world.say("bob", "thanks!");

    const counts = await getUnreadCounts(LENA, "alpha", ["r1"], world.getClient);

    expect(counts.get("r1")).toBe(1);
  });
});

describe("markConversationRead (AC6)", () => {
  it("stores the caller's own marker and nobody else's", async () => {
    const message = world.say("lena", "hello");

    const result = await markConversationRead(BOB, { ...SCOPE, messageId: message.id }, world.getClient);

    expect(result).toBe("ok");
    expect(world.t.reads).toEqual([expect.objectContaining({ requestId: "r1", userId: "bob" })]);
  });

  it("leaves the other participant's marker untouched", async () => {
    const first = world.say("bob", "one");
    const second = world.say("lena", "two");
    await markConversationRead(LENA, { ...SCOPE, messageId: first.id }, world.getClient);
    const lenaMarker = world.t.reads.find((r) => r.userId === "lena")?.lastReadAt;

    await markConversationRead(BOB, { ...SCOPE, messageId: second.id }, world.getClient);

    expect(world.t.reads.find((r) => r.userId === "lena")?.lastReadAt).toEqual(lenaMarker);
    expect(world.t.reads.filter((r) => r.userId === "lena")).toHaveLength(1);
  });

  it("marks the thread read up to the message, no further", async () => {
    world.say("bob", "one");
    const second = world.say("bob", "two");
    world.say("bob", "three");

    await markConversationRead(LENA, { ...SCOPE, messageId: second.id }, world.getClient);

    expect((await getUnreadCounts(LENA, "alpha", ["r1"], world.getClient)).get("r1")).toBe(1);
  });

  it("never moves the marker backwards", async () => {
    const first = world.say("bob", "one");
    const second = world.say("bob", "two");
    world.say("bob", "three");
    await markConversationRead(LENA, { ...SCOPE, messageId: second.id }, world.getClient);

    const result = await markConversationRead(LENA, { ...SCOPE, messageId: first.id }, world.getClient);

    expect(result).toBe("ok");
    expect((await getUnreadCounts(LENA, "alpha", ["r1"], world.getClient)).get("r1")).toBe(1);
    expect(world.t.reads.filter((r) => r.userId === "lena")).toHaveLength(1);
  });

  it("moves the marker forward on a later call", async () => {
    const first = world.say("bob", "one");
    const second = world.say("bob", "two");
    await markConversationRead(LENA, { ...SCOPE, messageId: first.id }, world.getClient);

    await markConversationRead(LENA, { ...SCOPE, messageId: second.id }, world.getClient);

    expect((await getUnreadCounts(LENA, "alpha", ["r1"], world.getClient)).get("r1")).toBe(0);
  });

  it("refuses a message that belongs to another conversation and changes nothing", async () => {
    world.t.requests.push({ id: "r2", itemId: "i1", borrowerId: "cara", status: "PENDING" });
    world.say("bob", "mine");
    const foreign = world.say("cara", "somebody else's thread", "r2");

    const result = await markConversationRead(LENA, { ...SCOPE, messageId: foreign.id }, world.getClient);

    expect(result).toBe("forbidden");
    expect(world.t.reads).toEqual([]);
  });

  it("refuses an unknown message and changes nothing", async () => {
    const result = await markConversationRead(LENA, { ...SCOPE, messageId: "nope" }, world.getClient);

    expect(result).toBe("forbidden");
    expect(world.t.reads).toEqual([]);
  });

  describe("AC2: one answer for every denial", () => {
    it.each(DENIED)("denies $label and writes no marker", async ({ user, scope, setup }) => {
      const message = world.say("bob", "hello");
      setup?.(world);

      const result = await markConversationRead(user, { ...scope, messageId: message.id }, world.getClient);

      expect(result).toBe("forbidden");
      expect(world.t.reads).toEqual([]);
    });
  });
});

// ---------- Regression tests for the security review (F1, F4) ----------

describe("posting order (review F1: out-of-order polling cursor)", () => {
  it("gives a new message a createdAt strictly after the conversation's latest, even if the clock is behind", async () => {
    const newest = world.say("lena", "from the future");
    vi.useFakeTimers({ now: new Date(newest.createdAt.getTime() - 60_000) });
    try {
      const result = await postMessage(BOB, { ...SCOPE, body: "behind the clock" }, world.getClient);

      expect(result.status).toBe("ok");
      const stored = messagesOf(world).find((m) => m.body === "behind the clock");
      expect((stored?.createdAt as Date).getTime()).toBeGreaterThan(newest.createdAt.getTime());
    } finally {
      vi.useRealTimers();
    }
  });

  it("gives two posts in the same millisecond different, increasing timestamps", async () => {
    vi.useFakeTimers({ now: new Date("2031-01-01T00:00:00.000Z") });
    try {
      await postMessage(BOB, { ...SCOPE, body: "first" }, world.getClient);
      await postMessage(LENA, { ...SCOPE, body: "second" }, world.getClient);

      const [first, second] = messagesOf(world);
      expect((second!.createdAt as Date).getTime()).toBeGreaterThan((first!.createdAt as Date).getTime());
    } finally {
      vi.useRealTimers();
    }
  });

  it("delivers a message posted after the viewer's cursor, however the clock moved", async () => {
    const seen = world.say("bob", "already shown");
    vi.useFakeTimers({ now: new Date(seen.createdAt.getTime() - 60_000) });
    try {
      await postMessage(LENA, { ...SCOPE, body: "late" }, world.getClient);
    } finally {
      vi.useRealTimers();
    }

    const result = await listMessages(BOB, { ...SCOPE, after: seen.id }, world.getClient);

    expect(result.status === "ok" && result.messages.map((m) => m.body)).toEqual(["late"]);
  });

  it("serializes posts to one conversation by locking the request row FOR UPDATE", async () => {
    const raw = vi.spyOn(world.db as unknown as { $queryRaw: (query: unknown) => Promise<unknown[]> }, "$queryRaw");

    await postMessage(BOB, { ...SCOPE, body: "locked" }, world.getClient);

    const statements = raw.mock.calls.map(([query]) => String((query as { sql?: string }).sql ?? ""));
    expect(statements.some((sql) => sql.includes('"BorrowRequest"') && sql.includes("FOR UPDATE"))).toBe(true);
    expect(statements.some((sql) => sql.includes('"Loan"') && sql.includes("FOR SHARE"))).toBe(true);
  });
});

describe("read marker precision (review F4)", () => {
  it("counts the second of two quick messages as unread after the first is marked read", async () => {
    vi.useFakeTimers({ now: new Date("2031-01-01T00:00:00.000Z") });
    try {
      const first = await postMessage(BOB, { ...SCOPE, body: "one" }, world.getClient);
      await postMessage(BOB, { ...SCOPE, body: "two" }, world.getClient);
      if (first.status !== "ok") throw new Error("setup failed");

      await markConversationRead(LENA, { ...SCOPE, messageId: first.message.id }, world.getClient);

      expect((await getUnreadCounts(LENA, "alpha", ["r1"], world.getClient)).get("r1")).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
