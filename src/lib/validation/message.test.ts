import { describe, expect, it } from "vitest";
import { MESSAGE_MAX_LENGTH, parseMarkReadInput, parseMessageInput, parseMessagesQuery } from "@/lib/validation/message";

// US-9 (#22) AC4: a message must be 1-1,000 characters (after trimming);
// empty or longer messages are rejected. Client-supplied identity or state is
// never accepted.

describe("MESSAGE_MAX_LENGTH", () => {
  it("is 1,000", () => {
    expect(MESSAGE_MAX_LENGTH).toBe(1000);
  });
});

describe("parseMessageInput (AC4)", () => {
  it("accepts a normal message", () => {
    expect(parseMessageInput({ body: "Can I pick it up at 5?" })).toEqual({ body: "Can I pick it up at 5?" });
  });

  it("trims surrounding whitespace from the stored body", () => {
    expect(parseMessageInput({ body: "  \n hello \t " })).toEqual({ body: "hello" });
  });

  it("keeps whitespace inside the message", () => {
    expect(parseMessageInput({ body: "line one\n\nline  two" })).toEqual({ body: "line one\n\nline  two" });
  });

  it("accepts exactly 1 character", () => {
    expect(parseMessageInput({ body: "a" })).toEqual({ body: "a" });
  });

  it("accepts exactly 1,000 characters", () => {
    const body = "a".repeat(1000);
    expect(parseMessageInput({ body })).toEqual({ body });
  });

  it("rejects 1,001 characters", () => {
    expect(parseMessageInput({ body: "a".repeat(1001) })).toBeNull();
  });

  it("counts length after trimming: 1,000 characters padded with whitespace is accepted", () => {
    const core = "a".repeat(1000);
    expect(parseMessageInput({ body: `   ${core}\n  ` })).toEqual({ body: core });
  });

  it("counts length after trimming: 1,001 characters padded with whitespace is rejected", () => {
    expect(parseMessageInput({ body: `  ${"a".repeat(1001)}  ` })).toBeNull();
  });

  it.each([["empty", ""], ["spaces only", "     "], ["whitespace only", " \n\t \r\n "]])(
    "rejects a body that is %s",
    (_label, body) => {
      expect(parseMessageInput({ body })).toBeNull();
    },
  );

  it("keeps markup as plain text, unchanged", () => {
    expect(parseMessageInput({ body: "<b>hi</b> <script>x</script>" })).toEqual({
      body: "<b>hi</b> <script>x</script>",
    });
  });

  it.each([
    ["senderId", { senderId: "other-user" }],
    ["userId", { userId: "other-user" }],
    ["status", { status: "APPROVED" }],
    ["requestId", { requestId: "other-request" }],
    ["communityId", { communityId: "other-community" }],
    ["an unknown field", { extra: 1 }],
  ])("rejects a body carrying %s", (_label, extra) => {
    expect(parseMessageInput({ body: "hello", ...extra })).toBeNull();
  });

  it.each([
    ["missing body", {}],
    ["a number body", { body: 5 }],
    ["a null body", { body: null }],
    ["an array body", { body: ["hi"] }],
    ["an object body", { body: { text: "hi" } }],
    ["null input", null],
    ["undefined input", undefined],
    ["a string input", "hello"],
    ["an array input", [{ body: "hello" }]],
  ])("rejects %s", (_label, input) => {
    expect(parseMessageInput(input)).toBeNull();
  });
});

describe("parseMessagesQuery", () => {
  it("accepts no cursor", () => {
    expect(parseMessagesQuery({})).toEqual({});
  });

  it("accepts a message ID cursor", () => {
    expect(parseMessagesQuery({ after: "clx9_AB-12" })).toEqual({ after: "clx9_AB-12" });
  });

  it("accepts a 64-character ID and rejects a 65-character one", () => {
    expect(parseMessagesQuery({ after: "a".repeat(64) })).toEqual({ after: "a".repeat(64) });
    expect(parseMessagesQuery({ after: "a".repeat(65) })).toBeNull();
  });

  it.each([["empty", ""], ["a space", "a b"], ["a slash", "a/b"], ["a quote", "a'b"], ["markup", "<x>"]])(
    "rejects a cursor with %s",
    (_label, after) => {
      expect(parseMessagesQuery({ after })).toBeNull();
    },
  );

  it("rejects a non-string cursor", () => {
    expect(parseMessagesQuery({ after: 5 })).toBeNull();
  });

  it.each([["userId"], ["communityId"], ["limit"]])("rejects an unknown parameter %s", (key) => {
    expect(parseMessagesQuery({ after: "m1", [key]: "x" })).toBeNull();
  });
});

describe("parseMarkReadInput", () => {
  it("accepts a message ID", () => {
    expect(parseMarkReadInput({ messageId: "clx9_AB-12" })).toEqual({ messageId: "clx9_AB-12" });
  });

  it.each([["missing", {}], ["empty", { messageId: "" }], ["not a string", { messageId: 7 }], ["malformed", { messageId: "a b" }], ["too long", { messageId: "a".repeat(65) }]])(
    "rejects a messageId that is %s",
    (_label, input) => {
      expect(parseMarkReadInput(input)).toBeNull();
    },
  );

  it.each([["userId"], ["requestId"], ["lastReadAt"]])("rejects an unknown field %s", (key) => {
    expect(parseMarkReadInput({ messageId: "m1", [key]: "x" })).toBeNull();
  });

  it.each([[null], [undefined], ["m1"], [["m1"]]])("rejects non-object input %j", (input) => {
    expect(parseMarkReadInput(input)).toBeNull();
  });
});
