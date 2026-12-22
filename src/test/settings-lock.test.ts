import { expect, it } from "vitest";
import { makeLock, opensLock, passwordDigest, validLock } from "@/lib/settings-lock";
it("only the correct password has the stored digest", async () => {
  const digest = await passwordDigest("test only password", "test salt");
  expect(await passwordDigest("test only password", "test salt")).toBe(digest);
  expect(await passwordDigest("wrong password", "test salt")).not.toBe(digest);
  expect(validLock({ salt: "test salt", digest })).toBe(true);
  expect(validLock({ salt: "test salt", digest: "invalid" })).toBe(false);
});
it("a new lock opens only with its own password", async () => {
  const lock = await makeLock("test only password");
  expect(await opensLock(lock, "test only password")).toBe(true);
  expect(await opensLock(lock, "Test only password")).toBe(false);
});
