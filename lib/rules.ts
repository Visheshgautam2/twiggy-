import { restaurantById, type Dish } from "./catalog";
import { ALLERGENS, allergenLabel, type Diet, type Profile } from "./types";

const STRICTNESS: Record<Diet, number> = { nonveg: 0, eggetarian: 1, veg: 2, jain: 3 };

export const stricterDiet = (a: Diet, b?: Diet): Diet => (b && STRICTNESS[b] > STRICTNESS[a] ? b : a);

export function fitsDiet(diet: Diet, d: Dish): boolean {
  if (diet === "jain") return d.veg === "veg" && d.jain;
  if (diet === "veg") return d.veg === "veg";
  if (diet === "eggetarian") return d.veg !== "nonveg";
  return true;
}

const DIET_NAME: Record<Diet, string> = {
  jain: "Jain", veg: "vegetarian", eggetarian: "eggetarian", nonveg: "non-vegetarian",
};

/**
 * The one safety check. Search, add to cart, preview and place order all call it.
 * Returns null when the dish is fine, or a sentence saying why it is not.
 */
export function problemWith(profile: Pick<Profile, "diet" | "allergens">, d: Dish): string | null {
  // An allergen the menu has no tag for, such as "fish", is matched against the dish name instead.
  const hit = profile.allergens.filter((a) =>
    (ALLERGENS as readonly string[]).includes(a) ? d.allergens.includes(a) : d.base.toLowerCase().includes(a));
  if (hit.length) return `${d.base} contains ${hit.map(allergenLabel).join(" and ")}, which you avoid.`;
  if (!fitsDiet(profile.diet, d)) return `${d.base} does not fit your ${DIET_NAME[profile.diet]} diet.`;
  const r = restaurantById.get(d.restaurantId)!;
  if (!r.isOpen) return `${r.name} is closed right now.`;
  return null;
}
