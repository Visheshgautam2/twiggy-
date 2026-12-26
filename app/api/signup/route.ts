import { createUser, startSession } from "@/lib/auth";
import { AppError } from "@/lib/errors";
import { body, route } from "@/lib/http";
import { caller, enforceLimit } from "@/lib/limits";

export const POST = route(async (req: Request) => {
  const b = await body(req);
  const name = String(b.name ?? "").trim();
  const email = String(b.email ?? "").trim().toLowerCase();
  const password = String(b.password ?? "");
  if (!name || name.length > 60) throw new AppError("Enter your name.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) throw new AppError("Enter a full email address, such as asha@example.com.");
  if (password.length < 8 || password.length > 200) throw new AppError("Use a password with at least 8 characters.");
  await enforceLimit(`signup:${caller(req)}`, 20, 3600, "Too many new accounts from here. Try again in an hour.");
  await startSession(await createUser(name, email, password));
  return Response.json({ ok: true });
});
