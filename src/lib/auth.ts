/**
 * GAD'S PORTFOLIO - authentication, sessions and tokens.
 * Server-only. Every owner operation is authorized here, never in the UI.
 */
import { cookies } from "next/headers";
import bcrypt from "bcryptjs";
import crypto from "node:crypto";
import { prisma } from "./db";

export const SESSION_COOKIE = "gad_session";
const SESSION_DAYS = 30;

export type SessionUser = {
  id: string;
  email: string;
  name: string | null;
  role: "OWNER" | "VISITOR";
  emailVerified: boolean;
  personalizationOptOut: boolean;
  createdAt: Date;
};

const USER_SELECT = {
  id: true,
  email: true,
  name: true,
  role: true,
  emailVerified: true,
  personalizationOptOut: true,
  createdAt: true,
} as const;

function appSecret(): string {
  const value = process.env.AUTH_SECRET;
  if (value && value.length >= 24) return value;
  if (process.env.NODE_ENV === "production") {
    throw new Error("AUTH_SECRET is missing or too short. Configure a long random value in Vercel.");
  }
  return "gad-project-development-only-secret-do-not-use-in-production";
}

export function sha256(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function hmac(value: string): string {
  return crypto.createHmac("sha256", appSecret()).update(value).digest("hex");
}

export function normalizeEmail(value: unknown): string {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) && email.length <= 254;
}

/* ------------------------------- passwords ------------------------------- */

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 12);
}

export async function verifyPassword(password: string, hash: string | null): Promise<boolean> {
  if (!hash) return false;
  return bcrypt.compare(password, hash);
}

/* ------------------------------- sessions -------------------------------- */

export async function createSession(userId: string): Promise<string> {
  const token = crypto.randomBytes(48).toString("hex");
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86400000);
  await prisma.session.create({ data: { tokenHash: sha256(token), userId, expiresAt } });
  const store = await cookies();
  store.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });
  // Opportunistic cleanup of this user's expired sessions.
  await prisma.session.deleteMany({ where: { userId, expiresAt: { lt: new Date() } } });
  return token;
}

export async function destroySession(): Promise<void> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (token) {
    await prisma.session.deleteMany({ where: { tokenHash: sha256(token) } }).catch(() => undefined);
  }
  store.set(SESSION_COOKIE, "", { httpOnly: true, path: "/", maxAge: 0, sameSite: "lax", secure: process.env.NODE_ENV === "production" });
}

export async function getCurrentUser(): Promise<SessionUser | null> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  try {
    const session = await prisma.session.findUnique({
      where: { tokenHash: sha256(token) },
      select: { expiresAt: true, user: { select: USER_SELECT } },
    });
    if (!session || session.expiresAt < new Date()) return null;
    return session.user as SessionUser;
  } catch {
    return null;
  }
}

export async function requireOwner(): Promise<SessionUser | null> {
  const user = await getCurrentUser();
  return user && user.role === "OWNER" ? user : null;
}

export async function requireViewer(): Promise<SessionUser | null> {
  return getCurrentUser();
}

/* --------------------------- secure download links ------------------------ */

export async function createDownloadToken(): Promise<{ token: string; hash: string }> {
  const token = crypto.randomBytes(32).toString("hex");
  return { token, hash: sha256(token) };
}

export function hashDownloadToken(token: string): string {
  return sha256(token);
}

/**
 * Signed, expiring download link token. The raw token is never stored;
 * it can be regenerated from the request id + expiry and checked statelessly.
 */
export function createDownloadLinkToken(requestId: string, expiresAt: Date): string {
  const payload = Buffer.from(`${requestId}.${expiresAt.getTime()}`, "utf8").toString("base64url");
  const signature = hmac(`download:${payload}`);
  return `${payload}.${signature}`;
}

export function verifyDownloadLinkToken(token: string): { requestId: string; expiresAt: number } | null {
  const [payload, signature] = token.split(".");
  if (!payload || !signature) return null;
  const expected = hmac(`download:${payload}`);
  const given = Buffer.from(signature);
  const wanted = Buffer.from(expected);
  if (given.length !== wanted.length || !crypto.timingSafeEqual(given, wanted)) return null;
  const decoded = Buffer.from(payload, "base64url").toString("utf8");
  const separator = decoded.lastIndexOf(".");
  if (separator < 0) return null;
  const requestId = decoded.slice(0, separator);
  const expiresAt = Number(decoded.slice(separator + 1));
  if (!requestId || !Number.isFinite(expiresAt) || expiresAt < Date.now()) return null;
  return { requestId, expiresAt };
}

/* --------------------------- abuse protection ---------------------------- */

const buckets = new Map<string, { count: number; reset: number }>();

export function rateLimit(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const bucket = buckets.get(key);
  if (!bucket || bucket.reset < now) {
    buckets.set(key, { count: 1, reset: now + windowMs });
    return true;
  }
  if (bucket.count >= limit) return false;
  bucket.count += 1;
  return true;
}

export function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  return forwarded ? forwarded.split(",")[0].trim() : request.headers.get("x-real-ip") || "unknown";
}

export function assertSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true; // same-origin form posts may omit it; cookies are SameSite=Lax.
  try {
    const originHost = new URL(origin).host;
    const requestHost = request.headers.get("x-forwarded-host") || request.headers.get("host") || new URL(request.url).host;
    return originHost === requestHost;
  } catch {
    return false;
  }
}

export function safeUser(user: SessionUser | null) {
  if (!user) return null;
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    emailVerified: user.emailVerified,
    personalizationOptOut: user.personalizationOptOut,
  };
}
