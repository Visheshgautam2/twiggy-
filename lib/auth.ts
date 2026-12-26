import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { cookies } from "next/headers";
import { db } from "./db";
import { AppError } from "./errors";
import type { Diet, Profile, SpiceComfort } from "./types";

const scryptAsync = promisify(scrypt) as (pw: string, salt: string, len: number) => Promise<Buffer>;
const COOKIE = "twiggy_session";
const DAYS = 14;

const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");

async function hashPassword(pw: string) {
  const salt = randomBytes(16).toString("hex");
  return `${salt}:${(await scryptAsync(pw, salt, 64)).toString("hex")}`;
}

async function checkPassword(pw: string, stored: string) {
  const [salt, hash] = stored.split(":");
  return timingSafeEqual(await scryptAsync(pw, salt, 64), Buffer.from(hash, "hex"));
}

export async function createUser(name: string, email: string, password: string): Promise<string> {
  const id = randomUUID();
  const hash = await hashPassword(password);
  await (await db()).tx(async (sql) => {
    const made = await sql.query(
      "INSERT INTO users (id, email, password_hash, name) VALUES ($1, $2, $3, $4) ON CONFLICT (email) DO NOTHING RETURNING id",
      [id, email, hash, name],
    );
    if (!made.rows.length) throw new AppError("That email already has an account. Log in instead.", 409);
    await sql.query("INSERT INTO profiles (user_id) VALUES ($1)", [id]);
    await sql.query("INSERT INTO carts (user_id) VALUES ($1)", [id]);
    await sql.query("INSERT INTO chats (user_id) VALUES ($1)", [id]);
  });
  return id;
}

// Checked when the email is unknown, so both failures take the same time.
const DUMMY = `${"0".repeat(32)}:${"0".repeat(128)}`;

export async function findUser(email: string, password: string): Promise<string> {
  const { rows } = await (await db()).query<{ id: string; password_hash: string }>(
    "SELECT id, password_hash FROM users WHERE email = $1", [email],
  );
  const ok = await checkPassword(password, rows[0]?.password_hash ?? DUMMY);
  if (!rows[0] || !ok) throw new AppError("That email and password don't match. Check both and try again.", 401);
  return rows[0].id;
}

/** Creates a token for this user. Only its hash is stored. Used for cookies and MCP bearer tokens. */
export async function issueToken(userId: string, days: number): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  await (await db()).query(
    "INSERT INTO tokens (token_hash, user_id, expires_at) VALUES ($1, $2, now() + $3::int * interval '1 day')",
    [hashToken(token), userId, days],
  );
  return token;
}

/** The user a token belongs to, or null when it is unknown or expired. */
export async function readToken(token: string): Promise<{ userId: string; expiresAt: Date } | null> {
  const { rows } = await (await db()).query<{ user_id: string; expires_at: Date }>(
    "SELECT user_id, expires_at FROM tokens WHERE token_hash = $1 AND expires_at > now()", [hashToken(token)],
  );
  return rows[0] ? { userId: rows[0].user_id, expiresAt: new Date(rows[0].expires_at) } : null;
}

export async function startSession(userId: string) {
  const token = await issueToken(userId, DAYS);
  (await cookies()).set(COOKIE, token, {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production" && !process.env.ALLOW_HTTP,
    path: "/", maxAge: DAYS * 86400,
  });
}

export async function endSession() {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) await (await db()).query("DELETE FROM tokens WHERE token_hash = $1", [hashToken(token)]);
  jar.delete(COOKIE);
}

/** The signed-in user's id, or null. */
export async function currentUser(): Promise<string | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  return token ? ((await readToken(token))?.userId ?? null) : null;
}

export async function requireUser(): Promise<string> {
  const id = await currentUser();
  if (!id) throw new AppError("Log in to continue.", 401);
  return id;
}

export async function getProfile(userId: string): Promise<Profile> {
  const { rows } = await (await db()).query<{
    name: string; city: string; address: string; diet: Diet; allergens: string[]; budget: number;
    spice: SpiceComfort; ready: boolean;
  }>(
    `SELECT u.name, p.city, p.address, p.diet, p.allergens, p.budget, p.spice, p.ready
     FROM profiles p JOIN users u ON u.id = p.user_id WHERE p.user_id = $1`, [userId],
  );
  return rows[0];
}

export async function saveProfile(userId: string, p: Omit<Profile, "name" | "ready">) {
  await (await db()).query(
    `UPDATE profiles SET city = $2, address = $3, diet = $4, allergens = $5::jsonb, budget = $6, spice = $7, ready = true
     WHERE user_id = $1`,
    [userId, p.city, p.address, p.diet, JSON.stringify(p.allergens), p.budget, p.spice],
  );
  // A preview shows the address and was checked against the old limits, so it no longer counts.
  await (await db()).query("UPDATE carts SET version = version + 1 WHERE user_id = $1", [userId]);
}
