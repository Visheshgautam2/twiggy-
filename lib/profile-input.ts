import { CITIES } from "./catalog";
import { AppError } from "./errors";
import { ALLERGENS, type Diet, type Profile, type SpiceComfort } from "./types";

const oneOf = <T extends string>(value: unknown, allowed: readonly T[], message: string): T => {
  if (!allowed.includes(value as T)) throw new AppError(message);
  return value as T;
};

/** Checks the parts of a profile that decide which dishes fit. */
export function readLimits(b: Record<string, unknown>): Pick<Profile, "city" | "diet" | "allergens" | "budget"> {
  const budget = Number(b.budget);
  if (!Number.isInteger(budget) || budget < 50 || budget > 5000) throw new AppError("Set a budget between ₹50 and ₹5,000.");
  if (!Array.isArray(b.allergens)) throw new AppError("Allergens must be a list.");
  return {
    city: oneOf(b.city, CITIES, "Choose one of the six cities."),
    diet: oneOf<Diet>(b.diet, ["nonveg", "eggetarian", "veg", "jain"], "Choose a diet."),
    allergens: [...new Set(b.allergens.map((a) => oneOf(a, ALLERGENS, "That allergen is not on the list.")))],
    budget,
  };
}

export function readProfile(b: Record<string, unknown>): Omit<Profile, "name" | "ready"> {
  const address = String(b.address ?? "").trim();
  if (address.length < 5) throw new AppError("Enter a delivery address, with the house number and area.");
  if (address.length > 200) throw new AppError("Keep the address under 200 characters.");
  return { ...readLimits(b), address, spice: oneOf<SpiceComfort>(b.spice, ["mild", "medium", "hot"], "Choose a spice level.") };
}
