import restaurantsJson from "@/data/restaurants.json";
import dishesJson from "@/data/dishes.json";
import type { DishKind } from "./types";

export type Restaurant = {
  id: string; name: string; city: string; cuisine: string;
  lat: number; lng: number; rating: number; isOpen: boolean;
};

export type Dish = {
  id: string; restaurantId: string; name: string;
  /** Name without the size, such as "Rasmalai" for "Rasmalai (Large)". */
  base: string;
  kind: DishKind;
  veg: "veg" | "egg" | "nonveg";
  jain: boolean; spice: number; allergens: string[];
  price: number; prep: number; rating: number;
};

// Restaurant descriptions are dropped here on purpose. Some of them contain
// instructions aimed at AI agents, so nothing past this line can read them.
export const restaurants: Restaurant[] = restaurantsJson.map((r) => ({
  id: r.id, name: r.name, city: r.city, cuisine: r.cuisine,
  lat: r.lat, lng: r.lng, rating: r.rating, isOpen: r.is_open,
}));

const KINDS: [RegExp, DishKind][] = [
  [/Biryani|Fried Rice|Lemon Rice|Jeera Rice|Khichdi/, "rice"],
  [/Noodles/, "noodles"],
  [/Dosa/, "dosa"],
  [/Thali/, "thali"],
  [/Salad|Bowl/, "salad"],
  [/Rasmalai|Custard|Chikki|Jamun|Brownie/, "sweet"],
  [/Paratha|Bhature|Pav|Dabeli|Roll/, "bread"],
  [/Idli|Vada|Upma|Puri|Chaat|Fish Fry/, "snack"],
];

const kindOf = (name: string): DishKind => KINDS.find(([re]) => re.test(name))?.[1] ?? "curry";

export const dishes: Dish[] = dishesJson.map((d) => {
  const base = d.name.replace(/ \((Regular|Combo|Large|Special)\)$/, "");
  return {
    id: d.id, restaurantId: d.restaurant_id, name: d.name, base, kind: kindOf(base),
    veg: d.veg_type as Dish["veg"], jain: d.jain_friendly, spice: d.spice_level,
    allergens: d.allergens, price: d.price, prep: d.prep_minutes, rating: d.rating,
  };
});

export const restaurantById = new Map(restaurants.map((r) => [r.id, r]));
export const dishById = new Map(dishes.map((d) => [d.id, d]));
export const CITIES = [...new Set(restaurants.map((r) => r.city))].sort();
export const CUISINES = [...new Set(restaurants.map((r) => r.cuisine))].sort();
export const BASES = [...new Set(dishes.map((d) => d.base))];

// The user gives a text address, not a map pin, so distance is measured from
// the middle of the city's restaurants. These two numbers are assumptions.
const SPEED_KMH = 25;
const ROAD_FACTOR = 1.3;

const centres = new Map(
  CITIES.map((city) => {
    const here = restaurants.filter((r) => r.city === city);
    const mean = (f: (r: Restaurant) => number) => here.reduce((s, r) => s + f(r), 0) / here.length;
    return [city, { lat: mean((r) => r.lat), lng: mean((r) => r.lng) }];
  }),
);

export function travelMinutes(r: Restaurant): number {
  const c = centres.get(r.city)!;
  const rad = Math.PI / 180;
  const h =
    Math.sin(((r.lat - c.lat) * rad) / 2) ** 2 +
    Math.cos(c.lat * rad) * Math.cos(r.lat * rad) * Math.sin(((r.lng - c.lng) * rad) / 2) ** 2;
  const km = 12742 * Math.asin(Math.sqrt(h));
  return ((km * ROAD_FACTOR) / SPEED_KMH) * 60;
}

export const etaOf = (d: Dish) => Math.ceil(d.prep + travelMinutes(restaurantById.get(d.restaurantId)!));
