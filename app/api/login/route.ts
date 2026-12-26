import { findUser, startSession } from "@/lib/auth";
import { body, route } from "@/lib/http";
import { caller, enforceLimit } from "@/lib/limits";
import { ensureTestLogin } from "@/lib/test-logins";

const WAIT = "Too many login attempts. Wait 15 minutes and try again.";

export const POST = route(async (req: Request) => {
  const b = await body(req);
  const email = String(b.email ?? "").trim().toLowerCase().slice(0, 200);
  const from = caller(req);
  // Counted per caller, so a stranger's wrong guesses cannot lock the owner out.
  await enforceLimit(`login:${from}`, 60, 900, WAIT);
  await enforceLimit(`login:${from}:${email}`, 10, 900, WAIT);
  await ensureTestLogin(email);
  await startSession(await findUser(email, String(b.password ?? "").slice(0, 200)));
  return Response.json({ ok: true });
});
