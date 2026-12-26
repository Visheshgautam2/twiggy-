import { findUser, startSession } from "@/lib/auth";
import { body, route } from "@/lib/http";

export const POST = route(async (req: Request) => {
  const b = await body(req);
  await startSession(await findUser(String(b.email ?? "").trim().toLowerCase(), String(b.password ?? "")));
  return Response.json({ ok: true });
});
