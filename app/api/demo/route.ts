import { randomBytes } from "node:crypto";
import { createUser, saveProfile, startSession } from "@/lib/auth";
import { route } from "@/lib/http";

/** A fresh guest account each time, so people trying the live link never share a cart. */
export const POST = route(async () => {
  const tag = randomBytes(6).toString("hex");
  const id = await createUser("Guest", `guest-${tag}@demo.twiggy.test`, randomBytes(24).toString("base64url"));
  await saveProfile(id, {
    city: "Bengaluru", address: "12 Residency Road, Bengaluru", diet: "veg", allergens: ["peanut"], budget: 500, spice: "medium",
  });
  await startSession(id);
  return Response.json({ ok: true });
});
