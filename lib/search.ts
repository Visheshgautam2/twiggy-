import { rupees } from "./client";
import { BASES, dishes, etaOf, restaurantById, type Dish } from "./catalog";
import { fitsDiet, problemWith, stricterDiet } from "./rules";
import { allergenLabel, type DishCard, type Profile, type Query } from "./types";

export function toCard(d: Dish): DishCard {
  const r = restaurantById.get(d.restaurantId)!;
  return {
    id: d.id, name: d.name, kind: d.kind, restaurantId: r.id, restaurant: r.name, cuisine: r.cuisine,
    veg: d.veg, spice: d.spice, allergens: d.allergens, price: d.price, eta: etaOf(d), rating: d.rating,
  };
}

/** The profile plus any extra limits typed in chat. */
export const tighten = (p: Profile, q: Query) => ({
  diet: stricterDiet(p.diet, q.diet),
  allergens: [...new Set([...p.allergens, ...(q.avoid ?? [])])],
});

const inCity = (city: string) => dishes.filter((d) => restaurantById.get(d.restaurantId)!.city === city);

const isAsked = (q: Query) => (d: Dish) =>
  (!q.dishes || q.dishes.includes(d.base)) &&
  (!q.cuisine || restaurantById.get(d.restaurantId)!.cuisine === q.cuisine) &&
  (!q.restaurantId || d.restaurantId === q.restaurantId);

const withinLimits = (q: Query) => (d: Dish) =>
  d.price * (q.qty ?? 1) <= (q.maxPrice ?? Infinity) &&
  etaOf(d) <= (q.maxEta ?? Infinity) &&
  d.spice >= (q.minSpice ?? 0) &&
  d.spice <= (q.maxSpice ?? 5) &&
  restaurantById.get(d.restaurantId)!.rating >= (q.minRating ?? 0);

const COMFORT = { mild: 1, medium: 3, hot: 5 };

function rank(p: Profile, q: Query) {
  const qty = q.qty ?? 1;
  const score = (d: Dish) => {
    let s = d.rating * 10 - etaOf(d) / 5;
    // Soft preferences: they change the order of results, never the set.
    if (d.price * qty > p.budget && q.maxPrice === undefined) s -= 15;
    if (q.minSpice === undefined && d.spice > COMFORT[p.spice]) s -= 8;
    // Someone asking for "food" or "dinner" wants a meal, not a sweet.
    if (d.kind === "sweet" && !q.dishes && !q.cuisine && !q.restaurantId) s -= 25;
    return s;
  };
  return (a: Dish, b: Dish) =>
    q.sort === "price" ? a.price - b.price || score(b) - score(a)
    : q.sort === "eta" ? etaOf(a) - etaOf(b) || score(b) - score(a)
    : score(b) - score(a);
}

/** Keeps the first of each dish-and-restaurant pair, so three cards show three real choices. */
function variety(list: Dish[], n: number): Dish[] {
  const seen = new Set<string>();
  const out: Dish[] = [];
  for (const d of list) {
    const key = `${d.restaurantId}/${d.base}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(d);
    if (out.length === n) break;
  }
  return out;
}

export type SearchResult = {
  dishes: DishCard[];
  /** How many dishes matched before trimming to the ones shown. */
  matched: number;
  /** Set when nothing matched. `dishes` then holds safe alternatives. */
  gap: null | { reason: "not_sold" | "not_safe" | "limits"; text: string };
};

export function search(p: Profile, q: Query, n = 3): SearchResult {
  const limits = tighten(p, q);
  const what = q.label ?? "that";
  const asked = inCity(p.city).filter(isAsked(q));
  const open = asked.filter((d) => restaurantById.get(d.restaurantId)!.isOpen);
  const safe = open.filter((d) => !problemWith(limits, d));
  const hits = safe.filter(withinLimits(q)).sort(rank(p, q));
  if (hits.length) return { dishes: variety(hits, n).map(toCard), matched: hits.length, gap: null };

  const answer = (reason: "not_sold" | "not_safe" | "limits", text: string, alternatives: Dish[]): SearchResult => {
    const shown = variety(alternatives, n);
    const allOver = reason !== "limits" && shown.length > 0 && !shown.some(withinLimits(q));
    return {
      dishes: shown.map(toCard), matched: 0,
      gap: { reason, text: allOver ? `${text} Nothing else meets your other limits either.` : text },
    };
  };

  if (!asked.length) return answer("not_sold", `No restaurant in ${p.city} sells ${what} on Twiggy.`, similar(p, q));
  if (!open.length) return answer("not_sold", `The places selling ${what} in ${p.city} are closed right now.`, similar(p, q));

  if (!safe.length) {
    const blockers = limits.allergens.filter((a) => open.every((d) => d.allergens.includes(a)));
    const text = blockers.length
      ? `Every ${what} option in ${p.city} contains ${blockers.map(allergenLabel).join(" and ")}, so I left it out.`
      : open.every((d) => !fitsDiet(limits.diet, d))
        ? `${capital(what)} does not fit your diet setting, so I left it out.`
        : `Nothing for ${what} in ${p.city} fits both your diet and your allergies.`;
    return answer("not_safe", text, similar(p, q));
  }

  // Safe dishes exist, but a price, time or spice limit rules them all out.
  const cheapest = Math.min(...safe.map((d) => d.price)) * (q.qty ?? 1);
  const fastest = Math.min(...safe.map(etaOf));
  const text =
    q.maxPrice !== undefined && cheapest > q.maxPrice ? `The cheapest ${what} that is safe for you costs ${rupees(cheapest)}.`
    : q.maxEta !== undefined && fastest > q.maxEta ? `The fastest ${what} that is safe for you takes ${fastest} minutes.`
    : `Nothing meets all of those limits at once. These come closest.`;
  const over = (d: Dish) =>
    Math.max(0, d.price * (q.qty ?? 1) - (q.maxPrice ?? Infinity)) / 50 +
    Math.max(0, etaOf(d) - (q.maxEta ?? Infinity)) / 5 +
    Math.max(0, (q.minSpice ?? 0) - d.spice) + Math.max(0, d.spice - (q.maxSpice ?? 5));
  return answer("limits", text, [...safe].sort((a, b) => over(a) - over(b) || b.rating - a.rating));
}

const capital = (s: string) => s[0].toUpperCase() + s.slice(1);

/** Safe dishes that resemble the one asked for: shared words first, then the same kind of dish. */
function similar(p: Profile, q: Query): Dish[] {
  const limits = tighten(p, q);
  const words = new Set((q.dishes ?? []).flatMap((b) => b.toLowerCase().split(" ")).filter((w) => w !== "veg"));
  const kinds = new Set((q.dishes ?? []).map((b) => dishes.find((d) => d.base === b)!.kind));
  const likeness = (d: Dish) =>
    d.base.toLowerCase().split(" ").filter((w) => words.has(w)).length * 2 + (kinds.has(d.kind) ? 1 : 0);
  const pool = inCity(p.city).filter((d) => !problemWith(limits, d) && !isAsked(q)(d));
  const fitting = pool.filter(withinLimits(q));
  return (fitting.length ? fitting : pool)
    .map((d) => ({ d, like: likeness(d) }))
    .sort((a, b) => b.like - a.like || rank(p, q)(a.d, b.d))
    .map((x) => x.d);
}

/** Numbers for the preferences page: how much of a city's menu fits these settings. */
export function fit(p: Pick<Profile, "city" | "diet" | "allergens" | "budget">) {
  const here = inCity(p.city).filter((d) => restaurantById.get(d.restaurantId)!.isOpen);
  const ok = (d: Dish) => !problemWith(p, d) && d.price <= p.budget;
  const cuisines = new Map<string, { name: string; total: number; fits: number }>();
  for (const d of here) {
    const name = restaurantById.get(d.restaurantId)!.cuisine;
    const row = cuisines.get(name) ?? { name, total: 0, fits: 0 };
    row.total++;
    if (ok(d)) row.fits++;
    cuisines.set(name, row);
  }
  const good = here.filter(ok);
  return {
    total: here.length,
    fits: good.length,
    restaurants: new Set(good.map((d) => d.restaurantId)).size,
    cuisines: [...cuisines.values()].sort((a, b) => b.fits - a.fits || a.name.localeCompare(b.name)),
  };
}

export const knownBases = BASES;
