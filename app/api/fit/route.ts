import { requireUser } from "@/lib/auth";
import { body, route } from "@/lib/http";
import { readLimits } from "@/lib/profile-input";
import { fit } from "@/lib/search";

export const POST = route(async (req: Request) => {
  await requireUser();
  return Response.json(fit(readLimits(await body(req))));
});
