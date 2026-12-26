import { getProfile, requireUser } from "@/lib/auth";
import { CUISINES } from "@/lib/catalog";
import { AppError } from "@/lib/errors";
import { body, route } from "@/lib/http";
import { search } from "@/lib/search";
import type { Diet, Query } from "@/lib/types";

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : undefined);

/** Reruns a chat search with the sliders' new limits. */
export const POST = route(async (req: Request) => {
  const user = await requireUser();
  const b = await body(req);
  if (b.cuisine !== undefined && !CUISINES.includes(String(b.cuisine))) throw new AppError("That cuisine is not on Twiggy.");
  const q: Query = {
    dishes: strings(b.dishes), cuisine: b.cuisine as string | undefined,
    restaurantId: typeof b.restaurantId === "string" ? b.restaurantId : undefined,
    maxPrice: num(b.maxPrice), maxEta: num(b.maxEta), minSpice: num(b.minSpice), maxSpice: num(b.maxSpice),
    avoid: strings(b.avoid), diet: (["veg", "jain", "eggetarian", "nonveg"] as Diet[]).find((d) => d === b.diet),
    qty: num(b.qty), label: typeof b.label === "string" ? b.label.slice(0, 60) : undefined,
    sort: b.sort === "price" || b.sort === "eta" ? b.sort : undefined,
  };
  return Response.json(search(await getProfile(user), q));
});
