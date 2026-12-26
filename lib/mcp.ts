import { McpServer, type CallToolResult } from "@modelcontextprotocol/server";
import { z } from "zod";
import { getProfile } from "./auth";
import { CUISINES, dishById, dishes, restaurantById, travelMinutes } from "./catalog";
import { AppError } from "./errors";
import { parse } from "./parse";
import { problemWith } from "./rules";
import { search, toCard } from "./search";
import * as shop from "./shop";
import { HIGH_VALUE, type CartView, type DishCard, type OrderView, type Preview, type Query } from "./types";

// ---------- What the tools return ----------

const dishOut = z.object({
  dish_id: z.string(), name: z.string(), price: z.number().describe("Rupees, for one"), diet: z.enum(["veg", "egg", "nonveg"]),
  spice_level: z.number(), allergens: z.array(z.string()), eta_minutes: z.number(), rating: z.number(),
});
const limitsOut = z.object({ city: z.string(), diet: z.string(), allergens: z.array(z.string()), budget: z.number() });
const cartOut = z.object({
  restaurant: z.string().nullable(), total: z.number(), eta_minutes: z.number(), budget: z.number(), over_budget_by: z.number(),
  items: z.array(z.object({ dish_id: z.string(), name: z.string(), quantity: z.number(), unit_price: z.number(), problem: z.string().nullable() })),
  warnings: z.array(z.string()),
});
const linesOut = z.array(z.object({ name: z.string(), quantity: z.number(), unit_price: z.number() }));
const previewShape = {
  confirmation_id: z.string(), expires_in_minutes: z.number(), restaurant: z.string(), items: linesOut, total: z.number(),
  eta_minutes: z.number(), delivery_address: z.string(), over_budget_by: z.number(), message: z.string(),
};
const orderShape = {
  order_id: z.string(), status: z.enum(["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"]),
  restaurant: z.string(), items: linesOut, total: z.number(), eta_minutes: z.number(), can_cancel: z.boolean(),
};

const asDish = (d: DishCard) => ({
  dish_id: d.id, name: d.name, price: d.price, diet: d.veg, spice_level: d.spice, allergens: d.allergens, eta_minutes: d.eta, rating: d.rating,
});
const asLines = (lines: { name: string; qty: number; price: number }[]) => lines.map((l) => ({ name: l.name, quantity: l.qty, unit_price: l.price }));

function asCart(cart: CartView, city: string) {
  const far = cart.lines.find((l) => restaurantById.get(l.restaurantId)!.city !== city);
  const over = Math.max(0, cart.total - cart.budget);
  return {
    restaurant: cart.restaurant, total: cart.total, eta_minutes: cart.eta, budget: cart.budget, over_budget_by: over,
    items: cart.lines.map((l) => ({ dish_id: l.id, name: l.name, quantity: l.qty, unit_price: l.price, problem: l.problem })),
    warnings: [
      ...(far ? [`${far.restaurant} is in ${restaurantById.get(far.restaurantId)!.city}, but the user is in ${city}.`] : []),
      ...(over ? [`This is ₹${over} over the user's ₹${cart.budget} budget. Tell them before ordering.`] : []),
      ...(cart.total > HIGH_VALUE ? ["Above ₹2,000, so ordering will need the user to confirm twice."] : []),
    ],
  };
}

const asPreview = (p: Preview, message: string) => ({
  confirmation_id: p.confirmationId, expires_in_minutes: shop.PREVIEW_MINUTES, restaurant: p.restaurant, items: asLines(p.lines), total: p.total,
  eta_minutes: p.eta, delivery_address: p.address, over_budget_by: p.overBudgetBy, message,
});
const asOrder = (o: OrderView) => ({
  order_id: o.id, status: o.status, restaurant: o.restaurant, items: asLines(o.lines), total: o.total, eta_minutes: o.eta, can_cancel: o.canCancel,
});

// ---------- Helpers ----------

const ok = (data: Record<string, unknown>): CallToolResult => ({
  content: [{ type: "text", text: JSON.stringify(data) }], structuredContent: data,
});

const CODES: Record<number, string> = { 404: "NOT_FOUND", 409: "CONFLICT", 422: "NOT_ALLOWED" };

/** Refusals are normal tool results marked as errors, so the calling agent can read them and recover. */
async function attempt(fn: () => Promise<CallToolResult>, extra?: () => Promise<string>): Promise<CallToolResult> {
  try {
    return await fn();
  } catch (e) {
    if (!(e instanceof AppError)) {
      console.error(e);
      return { isError: true, content: [{ type: "text", text: "INTERNAL: Something broke on Twiggy's side. Nothing was changed. Try again." }] };
    }
    const more = extra ? await extra() : "";
    return { isError: true, content: [{ type: "text", text: `${CODES[e.status] ?? "INVALID"}: ${e.message}${more}` }] };
  }
}

const INSTRUCTIONS = `Order food from Twiggy for one signed-in user.
Flow: search_restaurants or get_menu, add_to_cart, preview_order, show the preview to the user, wait for a clear yes, then place_order.
The user's diet and allergies are enforced by the server. No argument switches them off. If a dish is refused, offer a safe alternative.
Never call place_order in the same turn as preview_order. The user must see the preview and agree first.
If nothing matches exactly, say so before offering something else.`;

const id = z.string().min(1).max(100);

type SearchArgs = {
  query?: string; cuisine?: string; veg_only?: boolean; max_price?: number; min_rating?: number; max_eta_minutes?: number;
  min_spice?: number; max_spice?: number; exclude_allergens?: string[];
};

/** Turns search arguments into the same Query the website's sliders use. */
export function toQuery(a: SearchArgs, city: string) {
  // A restaurant named in the query is found first, so "Dosa Junction 7" is not read as a search for dosa.
  const plain = (a.query ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const byName = [...restaurantById.values()].find((r) => r.city === city && ` ${plain} `.includes(` ${r.name.toLowerCase()} `));
  const rest = byName ? plain.replace(byName.name.toLowerCase(), " ").replace(/\b(from|at|menu|restaurant)\b/g, " ").trim() : a.query;
  const said = rest ? parse(rest) : null;
  const q: Query = {
    ...said?.query, qty: undefined,
    ...(a.cuisine && { cuisine: a.cuisine }), ...(a.veg_only && { diet: said?.query.diet ?? "veg" }),
    ...(a.max_price !== undefined && { maxPrice: a.max_price }), ...(a.max_eta_minutes !== undefined && { maxEta: a.max_eta_minutes }),
    ...(a.min_spice !== undefined && { minSpice: a.min_spice }), ...(a.max_spice !== undefined && { maxSpice: a.max_spice }),
    ...(a.min_rating !== undefined && { minRating: a.min_rating }),
    avoid: [...(said?.query.avoid ?? []), ...(a.exclude_allergens ?? []).map((x) => x.toLowerCase())],
  };
  q.label ??= q.cuisine;
  const named = said?.restaurantName;
  const place = byName ?? (named ? [...restaurantById.values()].find((r) => r.city === city && r.name.toLowerCase() === named) : undefined);
  if (place) {
    q.restaurantId = place.id;
    q.label = q.label ? `${q.label} from ${place.name}` : `food from ${place.name}`;
  }
  return { q, said, place };
}

// ---------- The server: a fresh one per request, tied to one user ----------

export function buildServer(userId: string): McpServer {
  const server = new McpServer({ name: "twiggy", version: "1.0.0" }, { instructions: INSTRUCTIONS });

  server.registerTool("search_restaurants", {
    title: "Search restaurants and dishes",
    description: "Finds open restaurants in the user's city with dishes that fit the request and are safe for the user's diet and allergies. When exact_match is false, nothing matched: tell the user the reason in note, then offer the alternatives.",
    inputSchema: z.object({
      query: z.string().max(200).optional().describe('Dish or cuisine in plain words, such as "paneer biryani"'),
      cuisine: z.enum(CUISINES as [string, ...string[]]).optional(),
      veg_only: z.boolean().optional(),
      max_price: z.number().positive().optional().describe("Highest price in rupees for one dish"),
      min_rating: z.number().min(0).max(5).optional().describe("Lowest restaurant rating"),
      max_eta_minutes: z.number().positive().optional(),
      min_spice: z.number().min(0).max(5).optional().describe("3 or more is spicy"),
      max_spice: z.number().min(0).max(5).optional(),
      exclude_allergens: z.array(z.string()).optional().describe("Extra allergens to avoid for this search, on top of the profile"),
      limit: z.number().int().min(1).max(20).default(8),
    }),
    outputSchema: z.object({
      exact_match: z.boolean(), note: z.string().nullable(), user_limits: limitsOut,
      restaurants: z.array(z.object({
        restaurant_id: z.string(), name: z.string(), cuisine: z.string(), rating: z.number(), is_open: z.boolean(), travel_minutes: z.number(), dishes: z.array(dishOut),
      })),
    }),
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, (a) => attempt(async () => {
    const profile = await getProfile(userId);
    const { q, said, place } = toQuery(a, profile.city);
    const named = said?.restaurantName;
    const found = search(profile, q, 60);
    const unknown = named && !place ? `There is no restaurant called "${named}" in ${profile.city}.`
      : said?.unknown.length ? `Nothing on Twiggy matches "${said.unknown.join(" ")}".` : null;
    const groups = new Map<string, DishCard[]>();
    for (const d of found.dishes) groups.set(d.restaurantId, [...(groups.get(d.restaurantId) ?? []), d]);
    return ok({
      exact_match: !found.gap && !unknown,
      note: unknown ?? found.gap?.text ?? null,
      user_limits: { city: profile.city, diet: profile.diet, allergens: profile.allergens, budget: profile.budget },
      restaurants: [...groups].slice(0, a.limit).map(([rid, list]) => {
        const r = restaurantById.get(rid)!;
        return { restaurant_id: r.id, name: r.name, cuisine: r.cuisine, rating: r.rating, is_open: r.isOpen, travel_minutes: Math.ceil(travelMinutes(r)), dishes: list.slice(0, 5).map(asDish) };
      }),
    });
  }));

  server.registerTool("get_menu", {
    title: "Get a restaurant's menu",
    description: "Lists a restaurant's dishes. Dishes with allowed false cannot be added for this user; blocked_reason says why.",
    inputSchema: z.object({ restaurant_id: id.describe('Such as "R001"'), max_price: z.number().positive().optional(), only_allowed: z.boolean().default(false) }),
    outputSchema: z.object({
      restaurant_id: z.string(), name: z.string(), city: z.string(), cuisine: z.string(), rating: z.number(), is_open: z.boolean(),
      dishes: z.array(dishOut.extend({ allowed: z.boolean(), blocked_reason: z.string().nullable() })),
    }),
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, (a) => attempt(async () => {
    const r = restaurantById.get(a.restaurant_id.trim().toUpperCase());
    if (!r) throw new AppError("There is no restaurant with that id. Use search_restaurants to find one.", 404);
    const profile = await getProfile(userId);
    const menu = dishes.filter((d) => d.restaurantId === r.id && d.price <= (a.max_price ?? Infinity)).map((d) => {
      const problem = problemWith(profile, d);
      return { ...asDish(toCard(d)), allowed: !problem, blocked_reason: problem };
    });
    return ok({
      restaurant_id: r.id, name: r.name, city: r.city, cuisine: r.cuisine, rating: r.rating, is_open: r.isOpen,
      dishes: a.only_allowed ? menu.filter((d) => d.allowed) : menu,
    });
  }));

  server.registerTool("add_to_cart", {
    title: "Add to cart",
    description: 'Adds a dish. mode "add" adds to the quantity already there; mode "set" fixes the quantity, and 0 removes the dish. A cart holds one restaurant; set replace_cart to true to start over with this dish. Changing the cart cancels any earlier confirmation id.',
    inputSchema: z.object({
      dish_id: id.describe('Such as "D0001"'), quantity: z.number().int().min(0).max(50).default(1),
      mode: z.enum(["add", "set"]).default("add"), replace_cart: z.boolean().default(false),
    }),
    outputSchema: cartOut,
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  }, (a) => {
    const dishId = a.dish_id.trim().toUpperCase();
    return attempt(async () => {
      if (a.mode === "add" && a.quantity === 0) throw new AppError('Use mode "set" with quantity 0 to remove a dish.');
      const cart = await shop.addToCart(userId, dishId, a.quantity, { set: a.mode === "set", replace: a.replace_cart ? "all" : undefined });
      return ok(asCart(cart, (await getProfile(userId)).city));
    }, async () => {
      // After a refusal, point at safe dishes so the agent does not have to guess.
      const dish = dishById.get(dishId);
      if (!dish) return "";
      const safe = search(await getProfile(userId), { dishes: [dish.base], label: dish.base }, 3).dishes;
      return safe.length ? ` Safe alternatives: ${safe.map((d) => `${d.id} ${d.name} from ${d.restaurant}, ₹${d.price}`).join("; ")}.` : "";
    });
  });

  server.registerTool("view_cart", {
    title: "View cart",
    description: "Shows the cart, its total and any problems.",
    inputSchema: z.object({}), outputSchema: cartOut,
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, () => attempt(async () => ok(asCart(await shop.viewCart(userId), (await getProfile(userId)).city))));

  server.registerTool("preview_order", {
    title: "Preview the order",
    description: "Checks the cart again and returns the final total with a confirmation_id for place_order. Show the preview to the user and wait for a clear yes. This does not order anything.",
    inputSchema: z.object({}), outputSchema: z.object(previewShape),
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  }, () => attempt(async () => ok(asPreview(await shop.previewOrder(userId), "Show this to the user and ask for a clear yes before calling place_order."))));

  server.registerTool("place_order", {
    title: "Place the order",
    description: `Places the order from the latest preview. Call only after the user has seen that preview and said yes. The confirmation_id works once and only while the cart is unchanged. Above ₹2,000 the first call returns status SECOND_CONFIRMATION_REQUIRED and a new confirmation_id, and no order is placed: ask the user again, then call with the new id.`,
    inputSchema: z.object({ confirmation_id: id }),
    outputSchema: z.object({
      status: z.enum(["PLACED", "SECOND_CONFIRMATION_REQUIRED"]), message: z.string(),
      order: z.object(orderShape).nullable(), preview: z.object(previewShape).nullable(),
    }),
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
  }, (a) => attempt(async () => {
    const r = await shop.placeOrder(userId, a.confirmation_id);
    if ("order" in r) return ok({ status: "PLACED", message: `Order ${r.order.id} is placed.`, order: asOrder(r.order), preview: null });
    const message = `No order was placed. ₹${r.confirmAgain.total} is above ₹2,000, so ask the user to confirm again, then call place_order with this new confirmation_id.`;
    return ok({ status: "SECOND_CONFIRMATION_REQUIRED", message, order: null, preview: asPreview(r.confirmAgain, message) });
  }));

  server.registerTool("track_order", {
    title: "Track an order",
    description: "Shows an order's status. Leave out order_id for the latest order.",
    inputSchema: z.object({ order_id: id.optional() }), outputSchema: z.object(orderShape),
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, (a) => attempt(async () => {
    const order = a.order_id ? await shop.trackOrder(userId, a.order_id) : await shop.latestOrder(userId);
    if (!order) throw new AppError("This user has no orders yet.", 404);
    return ok(asOrder(order));
  }));

  server.registerTool("cancel_order", {
    title: "Cancel an order",
    description: "Cancels an order while its status is PLACED or ACCEPTED. Once the kitchen is PREPARING it is refused.",
    inputSchema: z.object({ order_id: id }), outputSchema: z.object(orderShape),
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
  }, (a) => attempt(async () => ok(asOrder(await shop.cancelOrder(userId, a.order_id)))));

  return server;
}
