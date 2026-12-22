import { expect, it } from "vitest";
import { passwordDigest, validLock } from "@/lib/settings-lock";
it("only the correct password has the stored digest", async () => {
  const digest = await passwordDigest("test only password", "test salt");
  expect(await passwordDigest("test only password", "test salt")).toBe(digest);
  expect(await passwordDigest("wrong password", "test salt")).not.toBe(digest);
  expect(validLock({ salt: "test salt", digest })).toBe(true);
  expect(validLock({ salt: "test salt", digest: "invalid" })).toBe(false);
});
