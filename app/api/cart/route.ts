import { requireUser } from "@/lib/auth";
import { AppError } from "@/lib/errors";
import { body, route } from "@/lib/http";
import { addToCart } from "@/lib/shop";

/** op "add" adds to what is there, "set" fixes the quantity, "swap" replaces a dish, "fresh" starts a new cart. */
export const POST = route(async (req: Request) => {
  const user = await requireUser();
  const b = await body(req);
  const dish = String(b.dishId ?? "");
  const qty = Number(b.qty ?? 1);
  switch (b.op) {
    case "add": return Response.json(await addToCart(user, dish, qty));
    case "set": return Response.json(await addToCart(user, dish, qty, { set: true }));
    case "swap": return Response.json(await addToCart(user, dish, qty, { set: true, replace: String(b.replace) }));
    case "fresh": return Response.json(await addToCart(user, dish, qty, { replace: "all" }));
    default: throw new AppError("Unknown cart change.");
  }
});
