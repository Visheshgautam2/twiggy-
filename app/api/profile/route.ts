import { requireUser, saveProfile } from "@/lib/auth";
import { body, route } from "@/lib/http";
import { readProfile } from "@/lib/profile-input";

export const PUT = route(async (req: Request) => {
  const user = await requireUser();
  await saveProfile(user, readProfile(await body(req)));
  return Response.json({ ok: true });
});
