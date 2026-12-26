// Types shared by the server and the browser.

export type Diet = "nonveg" | "eggetarian" | "veg" | "jain";
export type SpiceComfort = "mild" | "medium" | "hot";

export type Profile = {
  name: string;
  city: string;
  address: string;
  diet: Diet;
  allergens: string[];
  budget: number;
  spice: SpiceComfort;
  /** False until the preferences page has been saved once. */
  ready: boolean;
};

export type DishKind =
  | "rice" | "curry" | "dosa" | "bread" | "snack" | "noodles" | "salad" | "sweet" | "thali";

export type DishCard = {
  id: string;
  name: string;
  kind: DishKind;
  restaurantId: string;
  restaurant: string;
  cuisine: string;
  veg: "veg" | "egg" | "nonveg";
  spice: number;
  allergens: string[];
  price: number;
  eta: number;
  rating: number;
};

/** What the user is looking for. Every field narrows the search. */
export type Query = {
  /** Base dish names, such as "Egg Biryani". */
  dishes?: string[];
  cuisine?: string;
  restaurantId?: string;
  maxPrice?: number;
  maxEta?: number;
  minSpice?: number;
  maxSpice?: number;
  /** Lowest restaurant rating to accept. */
  minRating?: number;
  /** Extra limits typed in chat. They add to the profile and never relax it. */
  avoid?: string[];
  diet?: Diet;
  qty?: number;
  sort?: "best" | "price" | "eta";
  /** How to describe the request back to the user. */
  label?: string;
};

export type CartLine = DishCard & { qty: number; problem: string | null };

export type CartView = {
  version: number;
  lines: CartLine[];
  restaurant: string | null;
  total: number;
  eta: number;
  budget: number;
};

export type Preview = {
  confirmationId: string;
  step: 1 | 2;
  lines: { name: string; qty: number; price: number; kind: DishKind }[];
  restaurant: string;
  total: number;
  eta: number;
  address: string;
  overBudgetBy: number;
};

export const STAGES = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"] as const;
export type Stage = (typeof STAGES)[number];

export type OrderView = {
  id: string;
  status: Stage | "CANCELLED";
  restaurant: string;
  total: number;
  eta: number;
  lines: { name: string; qty: number; price: number; kind: DishKind }[];
  canCancel: boolean;
};

export type Choice = { label: string; say?: string; href?: string };

/** One piece of a chat message. The chat route streams these, one JSON object per line. */
export type Block =
  | { type: "step"; label: string }
  | { type: "text"; text: string }
  | { type: "choices"; options: Choice[] }
  | { type: "results"; query: Query; dishes: DishCard[]; swapFor?: string }
  | { type: "preview"; preview: Preview }
  | { type: "order"; orderId: string };

export type Message = { from: "user" | "genie"; blocks: Block[] };

export type StreamEvent =
  | Block
  | { type: "state"; cart: CartView; order: OrderView | null };

export const ALLERGENS = ["peanut", "tree_nut", "dairy", "gluten", "soy", "egg", "shellfish"] as const;

export const allergenLabel = (a: string) => (a === "tree_nut" ? "tree nuts" : a === "peanut" ? "peanuts" : a);

export const HIGH_VALUE = 2000;
