import { describe, expect, it } from "vitest";
import { mergeMessages } from "@/lib/chat/merge-messages";

const m = (id: string, createdAt: string) => ({ id, createdAt });

describe("mergeMessages (polling, AC3; review F1)", () => {
  it("appends new messages", () => {
    const merged = mergeMessages([m("a", "2030-01-01T00:00:01.000Z")], [m("b", "2030-01-01T00:00:02.000Z")]);

    expect(merged.map((x) => x.id)).toEqual(["a", "b"]);
  });

  it("never shows a message twice (a just-posted message comes back from the next poll)", () => {
    const current = [m("a", "2030-01-01T00:00:01.000Z")];

    expect(mergeMessages(current, [m("a", "2030-01-01T00:00:01.000Z")])).toBe(current);
  });

  it("puts a message that arrives by poll before the user's own newer post", () => {
    const mine = m("mine", "2030-01-01T00:00:05.000Z");

    const merged = mergeMessages([m("a", "2030-01-01T00:00:01.000Z"), mine], [m("theirs", "2030-01-01T00:00:04.000Z")]);

    expect(merged.map((x) => x.id)).toEqual(["a", "theirs", "mine"]);
  });

  it("orders equal timestamps by id, like the server", () => {
    const merged = mergeMessages([m("b", "2030-01-01T00:00:01.000Z")], [m("a", "2030-01-01T00:00:01.000Z")]);

    expect(merged.map((x) => x.id)).toEqual(["a", "b"]);
  });
});
