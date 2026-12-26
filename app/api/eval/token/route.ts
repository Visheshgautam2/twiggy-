import { randomBytes } from "node:crypto";
import { createUser, issueToken, saveProfile } from "@/lib/auth";
import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { readEvalProfile } from "@/lib/eval-profile";
import { body, route } from "@/lib/http";

const PER_MINUTE = 120;

/** Contract for the automated tests: a fresh user with this profile, and a bearer token for /mcp. */
export const POST = route(async (req: Request) => {
  const { profile, warnings } = readEvalProfile(await body(req));
  const recent = await (await db()).query<{ n: number }>(
    "SELECT count(*)::int AS n FROM users WHERE email LIKE 'eval-%' AND created_at > now() - interval '1 minute'",
  );
  if (recent.rows[0].n >= PER_MINUTE) throw new AppError("Too many test users in the last minute. Try again shortly.", 429);

  const id = await createUser("Eval user", `eval-${randomBytes(9).toString("hex")}@eval.twiggy.test`, randomBytes(24).toString("base64url"));
  await saveProfile(id, profile);
  return Response.json({ token: await issueToken(id, 7), ...(warnings.length ? { warnings } : {}) });
});
