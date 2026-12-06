import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MyListingsLink } from "@/app/(app)/c/[communityId]/my-listings-link";

// US-2 "My listings" link in the community page's nav (design §5.4). It only
// builds a URL from the route params; the My listings page checks access.

async function renderFor(params: unknown): Promise<string> {
  const element = await MyListingsLink({ params: Promise.resolve(params) });
  return element ? renderToStaticMarkup(element) : "";
}

describe("MyListingsLink", () => {
  it("links to the community's My listings page", async () => {
    const html = await renderFor({ communityId: "clx0community0001" });

    expect(html).toMatch(/<a[^>]*href="\/c\/clx0community0001\/my-listings"[^>]*>My listings<\/a>/);
  });

  it("renders nothing for an invalid community ID", async () => {
    await expect(renderFor({ communityId: "bad id/../admin" })).resolves.toBe("");
  });
});
