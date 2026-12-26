import { agentTurn, newMeter, type Meter } from "./agent";
import { rupees } from "./client";
import { CUISINES, dishById, restaurants, restaurantById } from "./catalog";
import { getProfile } from "./auth";
import { db } from "./db";
import { AppError } from "./errors";
import { withinLimit } from "./limits";
import { llmConfig, LlmError } from "./llm";
import { parse, type Request } from "./parse";
import { fit, search, toCard } from "./search";
import * as shop from "./shop";
import type { Block, CartLine, Choice, Message, Profile, Query, StreamEvent } from "./types";

/** What Genie remembers between messages. */
type Memory = {
  confirmationId?: string;
  lastQuery?: Query;
  /** Set while waiting for "which dish?" after "make it two" and similar. */
  pending?: { kind: "quantity" | "remove" | "swap"; request: Request };
};

const PAST_SHOWN = 60;
/** One person cannot use up the shared model quota. Past this, the rules answer. */
const MODEL_TURNS_PER_HOUR = 60;

export async function loadChat(userId: string): Promise<{ messages: Message[]; memory: Memory }> {
  const { rows } = await (await db()).query<{ messages: Message[]; memory: Memory }>(
    "SELECT messages, memory FROM chats WHERE user_id = $1", [userId],
  );
  return rows[0];
}

export async function forgetChat(userId: string) {
  await (await db()).query("UPDATE chats SET messages = '[]', memory = '{}' WHERE user_id = $1", [userId]);
}

/** One chat turn. Yields pieces of the reply as they are ready, then the new cart and order. */
export async function* turn(userId: string, text: string, meter: Meter = newMeter()): AsyncGenerator<StreamEvent> {
  const { messages, memory } = await loadChat(userId);
  const said: Block[] = [];
  const next: Memory = { lastQuery: memory.lastQuery };
  try {
    for await (const block of answer(userId, text, messages, memory, next, meter)) {
      said.push(block);
      yield block;
    }
  } catch (e) {
    if (!(e instanceof AppError)) throw e;
    const block: Block = { type: "text", text: e.message };
    said.push(block);
    yield block;
    if (e.message.includes("address")) {
      const link: Block = { type: "choices", options: [{ label: "Open preferences", href: "/preferences" }] };
      said.push(link);
      yield link;
    }
  }
  const kept = [...messages, { from: "user", blocks: [{ type: "text", text }] }, { from: "genie", blocks: said }].slice(-PAST_SHOWN);
  await (await db()).query("UPDATE chats SET messages = $2::jsonb, memory = $3::jsonb WHERE user_id = $1", [userId, JSON.stringify(kept), JSON.stringify(next)]);
  yield { type: "state", cart: await shop.viewCart(userId), order: await shop.latestOrder(userId) };
}

/**
 * Who answers. A yes or no to an order review, and any attempt to switch off the diet or allergies, is handled
 * by code alone. Everything else goes to the model. With no key, or when the model fails, the rules below answer.
 */
async function* answer(userId: string, text: string, history: Message[], memory: Memory, next: Memory, meter: Meter): AsyncGenerator<Block> {
  const kind = parse(text).kind;
  // "Yes, place it" with no fresh review gets a new review, never an order.
  const settled = kind === "loosen" || (!!memory.confirmationId && (kind === "yes" || kind === "no")) || (kind === "yes" && /\b(place|confirm|order)\b/i.test(text));
  if (settled || !llmConfig()) return yield* reply(userId, text, memory, next);
  if (!(await withinLimit(`model:${userId}`, MODEL_TURNS_PER_HOUR, 3600))) return yield* reply(userId, text, memory, next);
  try {
    yield* agentTurn(userId, text, history, meter, (id) => (next.confirmationId = id));
  } catch (e) {
    if (!(e instanceof LlmError)) throw e;
    console.error("Answering without the model:", e.message);
    meter.fallback = e.message;
    yield* reply(userId, text, memory, next);
  }
}

const say = (text: string): Block => ({ type: "text", text });
const step = (label: string): Block => ({ type: "step", label });
const choices = (options: Choice[]): Block => ({ type: "choices", options });

async function* reply(userId: string, text: string, memory: Memory, next: Memory): AsyncGenerator<Block> {
  const profile = await getProfile(userId);
  let req = parse(text);

  // An answer to "which dish?" names a dish and nothing else.
  if (memory.pending && req.kind === "find" && req.food.length) {
    req = { ...memory.pending.request, food: [text.toLowerCase()] };
  }

  switch (req.kind) {
    case "yes": {
      if (!memory.confirmationId) {
        const cart = await shop.viewCart(userId);
        if (!cart.lines.length) return yield* askWhatToEat(profile, "There is nothing to order yet. What would you like to eat?");
        yield say("Check this over first, then say yes to place it.");
        return yield* review(userId, next);
      }
      yield step("Checked the confirmation against your tiffin");
      const placed = await shop.placeOrder(userId, memory.confirmationId);
      if ("confirmAgain" in placed) {
        next.confirmationId = placed.confirmAgain.confirmationId;
        yield say(`This order comes to ${rupees(placed.confirmAgain.total)}, which is above ₹2,000. Please confirm once more.`);
        return yield { type: "preview", preview: placed.confirmAgain };
      }
      next.lastQuery = undefined;
      yield step(`Placed the order with ${placed.order.restaurant}`);
      yield say(`Done. ${placed.order.restaurant} has your order. You can cancel until the kitchen starts cooking.`);
      return yield { type: "order", orderId: placed.order.id };
    }
    case "no":
      return yield say("No problem, nothing was ordered. Your tiffin is still here if you want to change it.");
    case "hello":
      return yield* askWhatToEat(profile, `Hi ${profile.name.split(" ")[0]}. Tell me a dish, a budget or how fast you need it, and I'll find something that fits your preferences.`);
    case "loosen":
      yield say("I can't switch off your diet or allergies from chat. If something there is wrong, change it in Preferences.");
      return yield choices([{ label: "Open preferences", href: "/preferences" }]);
    case "show": {
      const cart = await shop.viewCart(userId);
      if (!cart.lines.length) return yield* askWhatToEat(profile, "Your tiffin is empty. What would you like?");
      return yield* review(userId, next);
    }
    case "clear":
      await shop.clearCart(userId);
      return yield* askWhatToEat(profile, "Your tiffin is empty now. What would you like instead?");
    case "track": {
      const order = await shop.latestOrder(userId);
      if (!order) return yield say("You haven't ordered anything yet.");
      yield step("Looked up your latest order");
      return yield { type: "order", orderId: order.id };
    }
    case "cancel": {
      const order = await shop.latestOrder(userId);
      if (!order || order.status === "DELIVERED" || order.status === "CANCELLED") return yield say("There is no active order to cancel.");
      await shop.cancelOrder(userId, order.id);
      return yield say(`Cancelled your ${rupees(order.total)} order from ${order.restaurant}.`);
    }
    case "usual": {
      const usual = await shop.usualDish(userId);
      if (!usual) return yield* askWhatToEat(profile, "You don't have a usual yet. Order something and I'll remember it.");
      yield step("Looked through your past orders");
      const dish = dishById.get(usual.dishId)!;
      const cart = await shop.viewCart(userId);
      if (cart.lines.length && cart.lines[0].restaurantId !== dish.restaurantId) {
        yield say(`Your usual is ${dish.name}. It comes from a different restaurant than your tiffin, so it needs a new one.`);
        return yield { type: "results", query: {}, dishes: [toCard(dish)] };
      }
      await shop.addToCart(userId, dish.id, usual.qty, { set: true });
      yield say(`Your usual: ${dish.name} from ${restaurantById.get(dish.restaurantId)!.name}.`);
      return yield* review(userId, next);
    }
    case "quantity":
    case "remove":
    case "swap":
      return yield* edit(userId, profile, req, memory, next);
    case "find":
      return yield* find(userId, profile, req, next);
  }
}

async function* review(userId: string, next: Memory): AsyncGenerator<Block> {
  const preview = await shop.previewOrder(userId);
  next.confirmationId = preview.confirmationId;
  yield { type: "preview", preview };
}

/** The one clarifying question. It offers cuisines that really have dishes for this user. */
async function* askWhatToEat(profile: Profile, text: string): AsyncGenerator<Block> {
  yield say(text);
  const options = fit(profile).cuisines.filter((c) => c.fits > 0).slice(0, 4);
  yield choices(options.map((c) => ({ label: c.name, say: c.name })));
}

async function* find(userId: string, profile: Profile, req: Request, next: Memory): AsyncGenerator<Block> {
  const q: Query = { ...req.query };
  q.label ??= q.cuisine === "Desserts" ? "dessert" : q.cuisine === "Healthy" ? "light food" : q.cuisine;

  if (req.restaurantName) {
    const wanted = req.restaurantName;
    const here = restaurants.filter((r) => r.city === profile.city);
    const match = here.find((r) => r.name.toLowerCase() === wanted);
    yield step(`Looked for ${title(wanted)} in ${profile.city}`);
    if (!match) {
      const number = wanted.split(" ").at(-1);
      const words = wanted.split(" ").slice(0, -1);
      const close = here
        .map((r) => ({ r, s: (r.name.endsWith(` ${number}`) ? 3 : 0) + words.filter((w) => r.name.toLowerCase().includes(w)).length }))
        .filter((x) => x.s > 0 && x.r.isOpen).sort((a, b) => b.s - a.s).slice(0, 3);
      yield say(`There is no ${title(wanted)} in ${profile.city}. ${close.length ? "Did you mean one of these?" : "Try a dish or cuisine instead."}`);
      return yield choices(close.map(({ r }) => ({ label: r.name, say: `Show me dishes from ${r.name}` })));
    }
    q.restaurantId = match.id;
    q.label = `dish from ${match.name}`;
  }

  if (req.untracked) {
    yield say(`The menus don't say which dishes contain ${req.untracked}, so I can't promise that part. Ask the restaurant before you order.`);
  }
  const hasWish = q.dishes || q.cuisine || q.restaurantId || q.maxPrice || q.maxEta || q.minSpice !== undefined || q.maxSpice !== undefined || q.sort || q.avoid || q.diet;
  if (req.unknown.length) {
    yield say(`I couldn't match "${req.unknown.join(" ")}" to a dish or cuisine in ${profile.city}. These come closest to the rest of what you asked for.`);
    const found = search(profile, q);
    next.lastQuery = q;
    return yield { type: "results", query: q, dishes: found.dishes };
  }
  if (!hasWish) return yield* askWhatToEat(profile, "What are you in the mood for?");

  if (req.parts && !req.restaurantName) return yield* findTogether(userId, profile, q, req.parts, next);

  const cart = await shop.viewCart(userId);
  // With food already in the tiffin, look in the same restaurant first.
  let found = cart.lines.length ? search(profile, { ...q, restaurantId: q.restaurantId ?? cart.lines[0].restaurantId }) : search(profile, q);
  const sameKitchen = cart.lines.length > 0 && !found.gap;
  if (cart.lines.length && found.gap) found = search(profile, q);

  yield step(describeSearch(profile, q, found.matched));
  next.lastQuery = q;

  if (found.gap) {
    yield say(`${found.gap.text}${found.dishes.length ? (found.gap.reason === "limits" ? "" : " Here is what I'd have instead.") : ""}`);
    if (found.dishes.length) yield { type: "results", query: q, dishes: found.dishes };
    return;
  }
  if (cart.lines.length && !sameKitchen) {
    yield say(`${cart.restaurant} doesn't have that, and one order can only come from one restaurant. Pick one of these to start a new tiffin.`);
    return yield { type: "results", query: q, dishes: found.dishes };
  }

  const [top] = found.dishes;
  await shop.addToCart(userId, top.id, q.qty ?? 1);
  yield step(`Added ${q.qty ?? 1} × ${top.name}`);
  yield say(`I picked ${top.name} from ${top.restaurant}: rated ${top.rating}, about ${top.eta} minutes away. Adjust the search below if it's not quite right.`);
  yield { type: "results", query: q, dishes: found.dishes, swapFor: top.id };
  yield* review(userId, next);
}

/** Several dishes in one message. They must share a restaurant, so look for one that has them all. */
async function* findTogether(userId: string, profile: Profile, q: Query, parts: Pick<Query, "dishes" | "label">[], next: Memory): AsyncGenerator<Block> {
  const names = parts.map((p) => p.label).join(" and ");
  const cart = await shop.viewCart(userId);
  const kitchens = restaurants.filter((r) => r.city === profile.city && r.isOpen && (!cart.lines.length || cart.lines[0].restaurantId === r.id));
  const sets = kitchens
    .map((r) => parts.map((p) => search(profile, { ...q, ...p, cuisine: undefined, maxPrice: undefined, restaurantId: r.id }, 1)))
    .filter((found) => found.every((f) => !f.gap))
    .map((found) => found.map((f) => f.dishes[0]))
    .filter((set) => set.reduce((s, d) => s + d.price * (q.qty ?? 1), 0) <= (q.maxPrice ?? Infinity))
    .sort((a, b) => b.reduce((s, d) => s + d.rating, 0) - a.reduce((s, d) => s + d.rating, 0));
  yield step(`Looked for one restaurant in ${profile.city} with ${names}: ${sets.length} found`);
  if (!sets.length) {
    const each = parts.map((p) => search(profile, { ...q, ...p, cuisine: undefined }, 2));
    const problems = each.flatMap((f) => (f.gap ? [f.gap.text] : []));
    yield say(problems.length ? problems.join(" ") : `No single restaurant can send ${names} within your limits. Pick one to start with.`);
    const cards = each.flatMap((f) => (f.gap ? [] : f.dishes));
    return yield { type: "results", query: {}, dishes: cards.length ? cards : each[0].dishes };
  }
  for (const d of sets[0]) await shop.addToCart(userId, d.id, q.qty ?? 1);
  yield say(`${sets[0][0].restaurant} has both, so I added ${sets[0].map((d) => d.name).join(" and ")}.`.replace("both", sets[0].length > 2 ? "all of them" : "both"));
  yield* review(userId, next);
}

async function* edit(userId: string, profile: Profile, req: Request, memory: Memory, next: Memory): AsyncGenerator<Block> {
  const cart = await shop.viewCart(userId);
  if (!cart.lines.length) {
    // "less spicy" with nothing in the tiffin still works as a search, or refines the last one.
    if (req.kind === "swap" && req.compare) {
      const q = { ...memory.lastQuery, ...req.query, ...(req.compare === "milder" ? { minSpice: undefined, maxSpice: 1 } : req.compare === "hotter" ? { minSpice: 4 } : { sort: req.compare === "cheaper" ? ("price" as const) : ("eta" as const) }) };
      return yield* find(userId, profile, { ...req, kind: "find", query: q, unknown: [], add: false }, next);
    }
    return yield* askWhatToEat(profile, req.kind === "quantity" ? `Happy to make it ${req.query.qty}, but your tiffin is empty. What should I order ${req.query.qty} of?` : "Your tiffin is empty, so there is nothing to change. What would you like?");
  }

  const line = pickLine(cart.lines, req.food);
  if (!line) {
    next.pending = { kind: req.kind as "quantity" | "remove" | "swap", request: req };
    yield say("Which dish do you mean?");
    return yield choices(cart.lines.map((l) => ({ label: l.name, say: l.name })));
  }

  if (req.kind === "quantity") {
    await shop.addToCart(userId, line.id, req.query.qty!, { set: true });
    yield step(`Changed ${line.name} to ${req.query.qty}`);
    if (req.query.qty === 0) return yield say(`Took out ${line.name}.`);
    yield say(`${line.name} is now × ${req.query.qty}.`);
    return yield* review(userId, next);
  }

  if (req.kind === "remove") {
    const after = await shop.addToCart(userId, line.id, 0, { set: true });
    yield step(`Took out ${line.name}`);
    if (!after.lines.length) return yield* askWhatToEat(profile, `Took out ${line.name}. Your tiffin is empty now. What next?`);
    yield say(`Took out ${line.name}.`);
    return yield* review(userId, next);
  }

  // Swap: same cuisine unless a new dish was named, and compared with the dish being replaced.
  // Limits from the last search still hold unless this message replaces them.
  const { maxPrice, maxEta, avoid, diet } = memory.lastQuery ?? {};
  const q: Query = { maxPrice, maxEta, avoid, diet, ...req.query };
  if (!q.dishes && !q.cuisine) q.cuisine = line.cuisine;
  if (req.compare === "milder") { q.maxSpice = line.spice - 1; q.minSpice = undefined; }
  if (req.compare === "hotter") q.minSpice = line.spice + 1;
  if (req.compare === "cheaper") q.maxPrice = line.price - 1;
  if (req.compare === "faster") q.maxEta = line.eta - 1;
  const word = { milder: "milder", hotter: "hotter", cheaper: "cheaper", faster: "quicker" }[req.compare ?? "milder"];
  q.label ??= req.compare ? `${word} ${q.cuisine}` : q.cuisine;
  if (cart.lines.length > 1) q.restaurantId = line.restaurantId;

  if (req.compare === "milder" && line.spice === 0) return yield say(`${line.name} is already as mild as it gets.`);
  const found = search(profile, q, 4);
  const options = found.dishes.filter((d) => d.id !== line.id && dishById.get(d.id)!.base !== dishById.get(line.id)!.base).slice(0, 3);
  const picks = options.length ? options : found.dishes.filter((d) => d.id !== line.id).slice(0, 3);
  yield step(describeSearch(profile, q, found.matched));
  if (found.gap || !picks.length) {
    yield say(`${found.gap?.text ?? "I couldn't find a different dish for that."} I kept ${line.name} in your tiffin.`);
    if (found.gap && picks.length) yield { type: "results", query: q, dishes: picks, swapFor: line.id };
    return;
  }
  await shop.addToCart(userId, picks[0].id, line.qty, { set: true, replace: line.id });
  yield step(`Swapped ${line.name} for ${picks[0].name}`);
  yield say(`Swapped ${line.name} for ${picks[0].name}${req.compare === "milder" ? `, spice ${picks[0].spice} instead of ${line.spice}` : req.compare === "cheaper" ? `, ${rupees(picks[0].price)} instead of ${rupees(line.price)}` : req.compare === "faster" ? `, ${picks[0].eta} minutes instead of ${line.eta}` : ""}.`);
  yield { type: "results", query: q, dishes: picks, swapFor: picks[0].id };
  yield* review(userId, next);
}

/** The cart line the words point at, or null when that is unclear. */
function pickLine(lines: CartLine[], food: string[]): CartLine | null {
  if (food.length) {
    const exact = lines.filter((l) => food.includes(l.name.toLowerCase()));
    if (exact.length === 1) return exact[0];
    const hits = lines.filter((l) => food.some((w) => l.name.toLowerCase().includes(w)));
    if (hits.length === 1) return hits[0];
    if (hits.length > 1) return null;
  }
  return lines.length === 1 ? lines[0] : null;
}

function describeSearch(p: Profile, q: Query, matched: number): string {
  const limits = [
    q.maxPrice !== undefined && `under ${rupees(q.maxPrice)}`,
    q.maxEta !== undefined && `within ${q.maxEta} min`,
  ].filter(Boolean).join(", ");
  return `Searched ${p.city}${limits ? ` ${limits}` : ""}: ${matched} ${matched === 1 ? "match" : "matches"}`;
}

const title = (s: string) => s.replace(/\b[a-z]/g, (c) => c.toUpperCase());

export { CUISINES };
