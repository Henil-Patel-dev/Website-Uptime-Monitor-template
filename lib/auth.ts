import crypto from "node:crypto";
import { cookies } from "next/headers";
import type { UserSession } from "./types";

/**
 * Authentication helpers supporting:
 * 1. Sign In with Vercel (OAuth PKCE)
 * 2. Off-Vercel Admin passphrase login (ADMIN_SECRET) + optional PUBLIC_DEMO read-only mode
 * 3. BYPASS_AUTH=true for local development
 */

const SESSION_COOKIE = "uptime_session";
const SESSION_MAX_AGE = 60 * 60 * 24 * 30; // 30 days

function getSigningSecret(): string | null {
  return process.env.ADMIN_SECRET || process.env.CRON_SECRET || process.env.VERCEL_APP_CLIENT_SECRET || null;
}

function signPayload(payloadB64: string, secret: string): string {
  return crypto.createHmac("sha256", secret).update(payloadB64).digest("hex");
}

function encodeCookie(user: UserSession): string {
  const payloadB64 = Buffer.from(JSON.stringify(user)).toString("base64url");
  const secret = getSigningSecret();
  if (!secret) return payloadB64;
  return `${payloadB64}.${signPayload(payloadB64, secret)}`;
}

function decodeCookie(raw: string): UserSession | null {
  const secret = getSigningSecret();
  const dotIdx = raw.indexOf(".");
  if (secret) {
    if (dotIdx === -1) return null;
    const payloadB64 = raw.slice(0, dotIdx);
    const sigHex = raw.slice(dotIdx + 1);
    const expected = signPayload(payloadB64, secret);
    const a = Buffer.from(sigHex, "utf8");
    const b = Buffer.from(expected, "utf8");
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    try {
      return JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf-8")) as UserSession;
    } catch {
      return null;
    }
  }

  try {
    const b64 = dotIdx === -1 ? raw : raw.slice(0, dotIdx);
    return JSON.parse(Buffer.from(b64, "base64url").toString("utf-8")) as UserSession;
  } catch {
    return null;
  }
}

export function verifyAdminSecret(candidate: string): boolean {
  const configured = process.env.ADMIN_SECRET;
  if (!configured || !candidate) return false;
  const a = Buffer.from(candidate, "utf8");
  const b = Buffer.from(configured, "utf8");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function getAllowedEmails(): string[] {
  const raw = process.env.ALLOWED_EMAILS ?? "";
  return raw
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

export function isEmailAllowed(email: string): boolean {
  const allowed = getAllowedEmails();
  if (allowed.length === 0) return true;
  return allowed.includes(email.toLowerCase());
}

export async function setSession(user: UserSession): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE, encodeCookie({ ...user, isAdmin: user.isAdmin ?? true }), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: SESSION_MAX_AGE,
    path: "/",
  });
}

export async function getSession(): Promise<UserSession | null> {
  if (process.env.BYPASS_AUTH === "true") {
    return {
      email: process.env.ALLOWED_EMAILS?.split(",")[0]?.trim() ?? "dev@localhost",
      name: "Dev User",
      avatar_url: null,
      isAdmin: true,
    };
  }

  const cookieStore = await cookies();
  const cookie = cookieStore.get(SESSION_COOKIE);
  if (cookie?.value) {
    const parsed = decodeCookie(cookie.value);
    if (parsed) return { ...parsed, isAdmin: parsed.isAdmin ?? true };
  }

  if (process.env.PUBLIC_DEMO === "true") {
    return {
      email: "viewer@demo.local",
      name: "Public Demo",
      avatar_url: null,
      isAdmin: false,
    };
  }

  return null;
}

export async function requireAdminSession(): Promise<UserSession | null> {
  const session = await getSession();
  if (!session || session.isAdmin === false) {
    return null;
  }
  return session;
}

export async function clearSession(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.delete(SESSION_COOKIE);
}

export async function requireAuth(): Promise<UserSession> {
  const session = await getSession();
  if (!session) {
    throw new Error("UNAUTHORIZED");
  }
  return session;
}
