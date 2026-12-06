import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CommunitySubpageLink } from "@/app/(app)/c/[communityId]/community-subpage-link";

// A nav link to a page of the current community (US-2). It only builds a URL
// from the route params; the page it links to checks access.

async function renderFor(params: unknown, subpath: "" | "/my-listings", label: string): Promise<string> {
  const element = await CommunitySubpageLink({ params: Promise.resolve(params), subpath, label });
  return element ? renderToStaticMarkup(element) : "";
}

describe("CommunitySubpageLink", () => {
  it("links to a page of the community with the given label", async () => {
    const html = await renderFor({ communityId: "clx0community0001" }, "/my-listings", "My listings");

    expect(html).toMatch(/<a[^>]*href="\/c\/clx0community0001\/my-listings"[^>]*>My listings<\/a>/);
  });

  it("links to the community page itself for an empty subpath", async () => {
    const html = await renderFor({ communityId: "clx0community0001" }, "", "← Back to the community");

    expect(html).toMatch(/<a[^>]*href="\/c\/clx0community0001"[^>]*>← Back to the community<\/a>/);
  });

  it("renders the label as text, not HTML", async () => {
    const html = await renderFor({ communityId: "clx0community0001" }, "", "<b>Back</b>");

    expect(html).toContain("&lt;b&gt;Back&lt;/b&gt;");
  });

  it.each([
    ["an invalid community ID", { communityId: "bad id/../admin" }],
    ["extra route params", { communityId: "clx0community0001", userId: "attacker-id" }],
    ["no community ID", {}],
  ])("renders nothing for %s", async (_label, params) => {
    await expect(renderFor(params, "/my-listings", "My listings")).resolves.toBe("");
  });
});
