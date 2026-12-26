import { createHash } from "node:crypto";
import { db } from "./db";
import { AppError } from "./errors";

/**
 * Counts one use of `key` and says whether it is still within `max` per window.
 * The count lives in the database, because each serverless copy of the app has its own memory.
 */
export async function withinLimit(key: string, max: number, seconds: number): Promise<boolean> {
  const { rows } = await (await db()).query<{ uses: number }>(
    `INSERT INTO limits (key, uses, resets_at) VALUES ($1, 1, now() + $2::int * interval '1 second')
     ON CONFLICT (key) DO UPDATE SET
       uses = CASE WHEN limits.resets_at <= now() THEN 1 ELSE limits.uses + 1 END,
       resets_at = CASE WHEN limits.resets_at <= now() THEN EXCLUDED.resets_at ELSE limits.resets_at END
     RETURNING uses`, [key, seconds],
  );
  if (Math.random() < 0.01) await (await db()).query("DELETE FROM limits WHERE resets_at < now()");
  return rows[0].uses <= max;
}

export async function enforceLimit(key: string, max: number, seconds: number, message: string) {
  if (!(await withinLimit(key, max, seconds))) throw new AppError(message, 429);
}

/** Who is calling, as a short hash, so no address is stored. Vercel sets this header itself. */
export function caller(req: Request): string {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local";
  return createHash("sha256").update(ip).digest("hex").slice(0, 16);
}
