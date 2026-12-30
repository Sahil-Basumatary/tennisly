import { describe, expect, it } from "vitest";
import { parseCommonsPhotoUrl } from "@/lib/commons-photo";

const PATH = "/wikipedia/commons/thumb/5/57/Maria.jpg/330px-Maria.jpg";

describe("commons photo allowlist", () => {
  it("accepts both Wikimedia hosts and settles on one without tracking params", () => {
    for (const host of ["upload", "thumb"]) {
      expect(parseCommonsPhotoUrl(`https://${host}.wikimedia.org${PATH}?utm_source=en`)?.toString())
        .toBe(`https://upload.wikimedia.org${PATH}`);
    }
  });

  it("rejects anything that could reach another server", () => {
    for (const url of [
      `http://thumb.wikimedia.org${PATH}`,
      `https://thumb.wikimedia.org.evil.com${PATH}`,
      `https://user@thumb.wikimedia.org${PATH}`,
      `https://thumb.wikimedia.org:8443${PATH}`,
      "https://thumb.wikimedia.org/wikipedia/commons/a.svg",
    ]) expect(parseCommonsPhotoUrl(url)).toBeNull();
  });
});
