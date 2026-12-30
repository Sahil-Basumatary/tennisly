import { afterEach, describe, expect, it, vi } from "vitest";
import { getScoresFeed } from "@/services/catalogue";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("replay catalogue", () => {
  it("reports an empty result without marking the feed unavailable", async () => {
    const fetch = vi.fn(async () => Response.json([]));
    vi.stubGlobal("fetch", fetch);

    await expect(getScoresFeed("final")).resolves.not.toHaveProperty("unavailable");
    expect(fetch).toHaveBeenCalledWith(
      expect.stringContaining("status=COMPLETED"),
      expect.objectContaining({ cache: "no-store" }),
    );
  });

  it("marks the feed unavailable on an upstream 503", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 503 })));

    await expect(getScoresFeed("final")).resolves.toMatchObject({
      items: [],
      unavailable: true,
    });
  });
});
