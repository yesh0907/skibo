import type { Identity } from "../shared/room";

const COOKIE_NAME = "skibov2_identity";
export async function hashCredential(value: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

export async function getIdentity(
  request: Request,
  db: D1Database,
): Promise<Identity | null> {
  const credential = request.headers
    .get("cookie")
    ?.split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${COOKIE_NAME}=`))
    ?.slice(COOKIE_NAME.length + 1);
  if (!credential || credential.length > 100) return null;
  return db
    .prepare(
      "SELECT id, display_name AS displayName FROM players WHERE credential_hash = ?",
    )
    .bind(await hashCredential(credential))
    .first<Identity>();
}

export function identityCookie(credential: string, url: URL): string {
  return `${COOKIE_NAME}=${credential}; HttpOnly; SameSite=Strict; Path=/; Max-Age=31536000${url.protocol === "https:" ? "; Secure" : ""}`;
}
