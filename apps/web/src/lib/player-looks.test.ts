import { expect, it } from "vitest";
import { playerLook } from "@/lib/player-looks";

it("styles a known player whatever accents the feed uses", () => {
  const look = playerLook("Nikola Bartůňková", "female", "home");
  expect(look).toEqual(playerLook("Nikola Bartunkova", "female", "away"));
  expect(look).toMatchObject({ headwear: "headband", heightMetres: 1.84 });
});

it("keeps an unstyled player consistent and dressed for their side", () => {
  const home = playerLook("Someone New", "male", "home");
  const away = playerLook("Someone New", "male", "away");
  expect(playerLook("Someone New", "male", "home")).toEqual(home);
  expect(away.hair).toBe(home.hair);
  expect(away.top).not.toEqual(home.top);
  expect(["short", "crop", "swept"]).toContain(home.hair);
});
