/** The password lock travels inside the settings file. It stops casual edits; it does not hide settings. */
export interface SettingsLock {
  salt: string;
  digest: string;
}
export const MIN_PASSWORD_LENGTH = 6;
export async function passwordDigest(password: string, salt: string): Promise<string> {
  const bytes = new TextEncoder().encode(`${salt}:${password}`);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}
export function validLock(value: unknown): value is SettingsLock {
  return (
    typeof value === "object" &&
    value !== null &&
    "salt" in value &&
    "digest" in value &&
    typeof value.salt === "string" &&
    /^[a-f0-9]{64}$/.test(String(value.digest))
  );
}
export async function makeLock(password: string): Promise<SettingsLock> {
  const salt = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
  return { salt, digest: await passwordDigest(password, salt) };
}
export const opensLock = async (lock: SettingsLock, password: string): Promise<boolean> =>
  (await passwordDigest(password, lock.salt)) === lock.digest;
