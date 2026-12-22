/** Device-only editing deterrent, not authentication or a way to hide settings. */
export const SETTINGS_LOCK_KEY = "field-settings.lock.v1";
export async function passwordDigest(password: string, salt: string): Promise<string> {
  const bytes = new TextEncoder().encode(`${salt}:${password}`);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}
export function validLock(value: unknown): value is { salt: string; digest: string } {
  return (
    typeof value === "object" &&
    value !== null &&
    "salt" in value &&
    "digest" in value &&
    typeof value.salt === "string" &&
    /^[a-f0-9]{64}$/.test(String(value.digest))
  );
}
