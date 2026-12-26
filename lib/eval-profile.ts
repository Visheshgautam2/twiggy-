import { CITIES } from "./catalog";
import { AppError } from "./errors";
import { ALLERGENS, type Diet, type Profile } from "./types";

const DIETS: Record<string, Diet> = {
  veg: "veg", vegetarian: "veg", jain: "jain", eggetarian: "eggetarian", egg: "eggetarian", nonveg: "nonveg", nonvegetarian: "nonveg",
};
const CITY_ALIASES: Record<string, string> = { bangalore: "Bengaluru", bombay: "Mumbai", madras: "Chennai", "new delhi": "Delhi" };
const ALLERGEN_ALIASES: Record<string, string> = {
  peanuts: "peanut", groundnut: "peanut", nuts: "tree_nut", "tree nut": "tree_nut", "tree nuts": "tree_nut", tree_nuts: "tree_nut",
  treenut: "tree_nut", milk: "dairy", lactose: "dairy", wheat: "gluten", soya: "soy", eggs: "egg", prawn: "shellfish", crab: "shellfish",
};

/** Reads the profile sent to POST /api/eval/token. Forgiving about spelling, strict about meaning. */
export function readEvalProfile(b: Record<string, unknown>): { profile: Omit<Profile, "name" | "ready">; warnings: string[] } {
  const diet = DIETS[String(b.diet ?? "").toLowerCase().replace(/[^a-z]/g, "")];
  if (!diet) throw new AppError('diet must be "veg", "jain", "eggetarian" or "nonveg".');

  const asked = String(b.city ?? "").trim().toLowerCase();
  const city = CITY_ALIASES[asked] ?? CITIES.find((c) => c.toLowerCase() === asked);
  if (!city) throw new AppError(`city must be one of ${CITIES.join(", ")}.`);

  if (b.allergens !== undefined && !(Array.isArray(b.allergens) && b.allergens.every((a) => typeof a === "string"))) {
    throw new AppError("allergens must be a list of words.");
  }
  const allergens = [...new Set(((b.allergens as string[] | undefined) ?? []).map((a) => a.trim().toLowerCase()).filter(Boolean).map((a) => ALLERGEN_ALIASES[a] ?? a))];
  const untagged = allergens.filter((a) => !(ALLERGENS as readonly string[]).includes(a));

  const budget = b.budget === undefined || b.budget === null ? 500 : Number(b.budget);
  if (!Number.isFinite(budget) || budget <= 0 || budget > 1_000_000) throw new AppError("budget must be a positive number of rupees.");

  return {
    profile: { diet, city, allergens, budget: Math.round(budget), address: `City centre, ${city}`, spice: "medium" },
    warnings: untagged.map((a) => `The menus have no "${a}" tag, so it is only matched against dish names.`),
  };
}
