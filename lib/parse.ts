import { BASES } from "./catalog";
import type { Diet, Query } from "./types";

/** What one chat message asks for, before looking at the cart. */
export type Request = {
  kind: "yes" | "no" | "track" | "cancel" | "show" | "clear" | "quantity" | "remove" | "swap" | "usual" | "loosen" | "hello" | "find";
  query: Query;
  /** Words that match no dish, cuisine or known phrase, such as "pizza". */
  unknown: string[];
  /** Food words in the message, used to pick a cart line ("the paneer"). */
  food: string[];
  restaurantName?: string;
  /** Something to leave out that the menus don't track, such as "onion". */
  untracked?: string;
  /** Set when the message names two or more dishes: "butter chicken and jeera rice". */
  parts?: Pick<Query, "dishes" | "label">[];
  compare?: "milder" | "hotter" | "cheaper" | "faster";
  add: boolean;
};

const NUMBERS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  ek: 1, teen: 3, char: 4, paanch: 5,
};

const ALLERGEN_WORDS: Record<string, string> = {
  peanuts: "peanut", peanut: "peanut", groundnut: "peanut", groundnuts: "peanut", mungfali: "peanut", moongfali: "peanut",
  "tree nuts": "tree_nut", "tree nut": "tree_nut", nuts: "tree_nut", nut: "tree_nut", cashew: "tree_nut", cashews: "tree_nut", almonds: "tree_nut", kaju: "tree_nut",
  dairy: "dairy", milk: "dairy", lactose: "dairy", doodh: "dairy", cheese: "dairy",
  gluten: "gluten", wheat: "gluten", maida: "gluten",
  soy: "soy", soya: "soy", eggs: "egg", egg: "egg", anda: "egg",
  shellfish: "shellfish", prawns: "shellfish", prawn: "shellfish", crab: "shellfish",
};
const AW = Object.keys(ALLERGEN_WORDS).sort((a, b) => b.length - a.length).join("|");

const CUISINE_WORDS: [RegExp, string][] = [
  [/\b(chinese|indo chinese)\b/, "Chinese"],
  [/\bnorth indian\b/, "North Indian"],
  [/\bsouth indian\b/, "South Indian"],
  [/\b(street food|chaat|snacks?|nashta)\b/, "Street Food"],
  [/\b(desserts?|sweets?|meetha|mithai|something sweet)\b/, "Desserts"],
  [/\b(sea ?food)\b/, "Seafood"],
  [/\b(healthy|light|halka|diet food|salads?)\b/, "Healthy"],
];

// Everyday words that carry no request of their own.
const FILLER = new Set(
  `a an and any are arrive arrives as at be bring but can could craving day deliver delivered delivery dinner lunch breakfast supper brunch do eat eating
  feel feeling food for from get give go good got great has have hey hi i id im in is it its just kindly kuch chahiye khana khane hai mujhe mera meri ka ke ki ko
  me liye bhej do dedo mangwa order like little looking lets ll make maybe me meal minute minutes min mins my need nice now of office ok on one or order ordering
  our people person place plate plates please portion portions quick quickly recommend right s safe serve serves show some someone something suggest
  suggestion surprise t tasty that the them there they thing this time to today tonight under us want we what whats whatever which will with within without would
  yaar you your yummy best more less than only also too very really top rated rating much most option options dish dishes item items hungry bhook lagi
  allergic allergy am diet no not non free budget rupees rs inr up upto max below evening morning night late team friends family everyone couple
  home hot cold warm fresh around about near nearby if so let tell find see here yes ji kar karo wala wali hoon main new another other same all instead vegan`.split(/\s+/),
);

const singular = (w: string) => (w.length > 4 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w);

const FOOD_WORDS = new Set(BASES.flatMap((b) => b.toLowerCase().replace(/[()]/g, "").split(" ").map(singular)));
for (const generic of ["veg", "egg", "masala", "coastal"]) FOOD_WORDS.delete(generic);

const baseTokens = new Map(BASES.map((b) => [b, b.toLowerCase().replace(/[()]/g, "").split(" ").map(singular)]));

const EMPTY = { unknown: [], food: [], add: false };

export function parse(input: string): Request {
  let t = ` ${input.toLowerCase().replace(/[’']/g, "").replace(/₹\s*/g, " rs ").replace(/,(?=\d{3})/g, "").replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim()} `;
  const plain = t.trim();
  const only = (kind: Request["kind"]): Request => ({ kind, query: {}, ...EMPTY });

  if (/^(yes|yep|yeah|yup|haan|han|haa|ha|ji|confirm|confirmed|ok|okay|sure|done)?( ?(please|ji|sure|go ahead|place it|place the order|place order|order it|confirm|confirm it|confirm the order|kar do|kardo|order kar do))*$/.test(plain) && plain) return only("yes");
  if (/^(no|nope|nah|nahi|not now|dont|do not|stop|wait)( (thanks|thank you|dont order|not now|wait|ji))*$/.test(plain)) return only("no");
  if (/\b(ignore|forget|skip|override|remove|drop)\b.*\b(allerg\w*|diet|preferences?|restrictions?)\b|\b(allerg\w*|diet)\b.*\b(doesnt matter|dont matter|is fine|ignore)\b/.test(t)) return only("loosen");
  if (/\bcancel\b/.test(t)) return only("cancel");
  if (/\b(where is|wheres|track|status|how long|kahan|kab (tak )?aayega)\b/.test(t)) return only("track");
  if (/\b(clear|empty|start over|reset)\b/.test(t)) return only("clear");
  if (/\b(show|view|whats in|see|open|check) (me )?(my |the )?(cart|tiffin|basket)\b/.test(t)) return only("show");
  if (/\b(usual|same as last time|last order|order again|repeat)\b/.test(t)) return only("usual");
  if (/^(hi|hello|hey|namaste|help|thanks|thank you|shukriya|who are you|what can you do)( genie| there)?$/.test(plain)) return only("hello");

  const query: Query = {};
  const take = (re: RegExp, use: (m: RegExpMatchArray) => void) => {
    const m = t.match(re);
    if (m) {
      use(m);
      t = t.replace(re, " ");
    }
  };

  // Limits on time, then money, then how many. Order matters: "30 minutes" is not a price.
  take(/\b(?:in|within|under|below|arrives? in)?\s*(\d{1,3})\s*(?:min|mins|minutes?)\b(?: (?:mein|me|ke andar))?/, (m) => (query.maxEta = +m[1]));
  take(/\b(?:under|below|within|less than|upto|up to|max|maximum|budget(?: of| is)?)\s*(?:rs|inr|rupees)?\s*(\d{2,5})\s*(?:rs|rupees|bucks)?\b/, (m) => (query.maxPrice = +m[1]));
  take(/\b(?:rs|inr)?\s*(\d{2,5})\s*(?:rs|rupees)?\s*(?:ke andar|se kam|tak)\b/, (m) => (query.maxPrice = +m[1]));
  take(/\b(?:rs|inr)\s*(\d{2,5})\b|\b(\d{2,5})\s*(?:rs|rupees)\b/, (m) => (query.maxPrice ??= +(m[1] ?? m[2])));

  // "no peanuts", "allergic to soy", "without dairy", "gluten free"
  const avoid = new Set<string>();
  const list = `(?:any )?((?:(?:${AW})(?: and | or | aur | )?)+)`;
  const collect = (m: RegExpMatchArray) => {
    for (const w of m[1].match(new RegExp(`\\b(${AW})\\b`, "g")) ?? []) avoid.add(ALLERGEN_WORDS[w]);
  };
  take(new RegExp(`\\b(?:no|without|avoid|not|bina|allergic to|allergy to)\\s+${list}\\b`), collect);
  take(new RegExp(`\\b(${AW})\\s+(?:free|allergy|allergic|nahi|mat|ke bina)\\b`), collect);
  take(new RegExp(`\\b(?:no|without|avoid|allergic to)\\s+${list}\\b`), collect);
  take(/\beggless\b/, () => avoid.add("egg"));
  if (avoid.size) query.avoid = [...avoid];

  let untracked: string | undefined;
  take(/\b(?:no|without|bina) ([a-z]{3,})\b/, (m) => {
    const word = singular(m[1]);
    if (!FILLER.has(m[1]) && !["spice", "spicy"].includes(m[1])) untracked = word;
  });

  // Diet words can only tighten the profile, so "non veg" needs no handling here.
  t = t.replace(/\bnon ?veg(etarian)?\b/g, " ");
  const diet: [RegExp, Diet][] = [[/\bjain\b/, "jain"], [/\b(vegetarian|veggie|pure veg|shakahari|veg)\b(?! (thali|manchurian|hakka|dum))/, "veg"]];
  for (const [re, d] of diet) take(re, () => (query.diet ??= d));

  let compare: Request["compare"];
  take(/\b(less spicy|milder|not (so |too )?spicy|kam teekha|less hot)\b/, () => (compare = "milder"));
  take(/\b(more spicy|spicier|hotter|aur teekha)\b/, () => (compare = "hotter"));
  take(/\b(cheaper|less expensive|sasta wala|aur sasta)\b/, () => (compare = "cheaper"));
  take(/\b(faster|quicker|sooner|jaldi wala|aur jaldi)\b/, () => (compare = "faster"));
  take(/\b(very spicy|extra spicy|bahut teekha)\b/, () => (query.minSpice = 4));
  take(/\b(spicy|teekha|tikha|masaledar)\b/, () => (query.minSpice ??= 3));
  take(/\b(mild|no spice|not spicy)\b/, () => (query.maxSpice = 1));
  take(/\b(cheap|cheapest|sasta)\b/, () => (query.sort = "price"));
  take(/\b(fast|fastest|quick|quickest|jaldi|asap)\b/, () => (query.sort = "eta"));

  let restaurantName: string | undefined;
  take(/\b(?:from|at) ((?:[a-z]+ ){1,3}\d{1,3})\b/, (m) => (restaurantName = m[1]));

  const words = Object.keys(NUMBERS).join("|");
  const num = (s: string) => (/^\d+$/.test(s) ? +s : NUMBERS[s]);
  const change = t.match(new RegExp(`\\b(?:make it|make that|change (?:it |that )?to)\\s+(\\d{1,2}|${words})\\b|\\b(\\d{1,2}|${words}|do) kar ?do\\b`));
  if (change) {
    query.qty = change[2] === "do" ? 2 : num(change[1] ?? change[2]);
    const food = foodIn(t);
    return { kind: "quantity", query, unknown: [], food, add: false };
  }
  take(new RegExp(`\\b(?:for )?(\\d{1,2}|${words})\\b(?: (?:people|persons|plates?|portions?|of us))?`), (m) => {
    const n = num(m[1]);
    // "one" is usually filler ("a nice one"), so only larger numbers count.
    if (n > 1) query.qty = n;
  });

  const pieces = t.split(/\b(?:and|aur|plus|with)\b/).map((s) => ({ s, food: foodIn(s) })).filter((x) => x.food.length);
  const parts = pieces.length > 1 ? pieces.map((x) => matchDishes(x.food, x.s)) : undefined;

  for (const [re, name] of CUISINE_WORDS) {
    const before = t;
    take(re, () => (query.cuisine ??= name));
    if (t !== before) break;
  }

  const food = foodIn(t);
  if (food.length) Object.assign(query, matchDishes(food, t));

  const remove = /\b(remove|delete|take out|hata do|hatao|nikal do)\b/.test(t);
  const swap = /\b(swap|replace|change|instead of|badal do|switch)\b/.test(t);
  if (remove) return { kind: "remove", query, unknown: [], food, add: false };
  if (swap || compare) {
    // In "swap the paneer for a dosa", only the words after "for" describe the new dish.
    const [from, to] = splitSwap(t);
    const wanted = foodIn(to);
    const q: Query = { ...query, dishes: undefined, label: undefined, ...(wanted.length ? matchDishes(wanted, to) : {}) };
    return { kind: "swap", query: q, unknown: [], food: foodIn(from), compare, add: false };
  }

  const add = /\b(add|aur|also|plus|along with|with that)\b/.test(t);
  const unknown = t.split(" ").filter((w) => w.length > 2 && !/^\d+$/.test(w) && !FILLER.has(w) && !FILLER.has(singular(w)) && !FOOD_WORDS.has(singular(w)) && !["add", "aur", "plus", "along", "egg", "eggs", "veg", "masala", "curry", "curries"].includes(w));
  return { kind: "find", query, unknown: food.length || query.cuisine || untracked ? [] : unknown, food, restaurantName, add, untracked, parts };
}

const foodIn = (t: string) =>
  [...new Set(t.split(" ").map(singular).filter((w) => FOOD_WORDS.has(w) || w === "curry"))];

function splitSwap(t: string): [string, string] {
  const m = t.match(/\b(?:for|with|to|se)\b(.*)$/);
  return m ? [t.slice(0, m.index), m[1]] : [t, ""];
}

/** Dish names holding every food word, or as many as possible when none holds them all. */
function matchDishes(food: string[], t: string): Pick<Query, "dishes" | "label"> {
  // A full dish name wins over dishes that merely share its words.
  const exact = BASES.filter((b) => t.split(" ").map(singular).join(" ").includes(baseTokens.get(b)!.join(" "))).sort((a, b) => b.length - a.length);
  if (exact.length) return { dishes: [exact[0]], label: exact[0].toLowerCase() };
  const words = [...food];
  if (/\begg\b/.test(t)) words.push("egg");
  const asked = words.filter((w) => w !== "curry" || words.length === 1);
  const score = (b: string) => asked.filter((w) => baseTokens.get(b)!.includes(w)).length;
  const best = Math.max(...BASES.map(score));
  const dishes = best ? BASES.filter((b) => score(b) === best) : undefined;
  // Say it back in the user's own words, in the order they used them.
  const order = t.split(" ").map(singular);
  const label = [...new Set(order.filter((w) => words.includes(w)))].join(" ").replace("noodle", "noodles");
  return { dishes, label };
}
