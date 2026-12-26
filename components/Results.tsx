"use client";

import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { api, rupees } from "@/lib/client";
import { allergenLabel, type CartView, type DishCard, type Query } from "@/lib/types";
import DishArt from "./DishArt";
import { Spice, VegMark } from "./Marks";

const MAX_PRICE = 1500;
const MAX_ETA = 75;
const SPICE = [
  { id: "any", name: "Any", min: undefined, max: undefined },
  { id: "mild", name: "Mild", min: undefined, max: 1 },
  { id: "medium", name: "Medium", min: 2, max: 3 },
  { id: "hot", name: "Hot", min: 4, max: undefined },
] as const;

type Props = {
  query: Query; dishes: DishCard[]; swapFor?: string; live: boolean; cart: CartView;
  onCart: (change: { op: string; dishId: string; qty?: number; replace?: string }) => Promise<void>;
};

/** Dish cards with sliders that rerun the same search without another message. */
export default function Results({ query, dishes: firstDishes, swapFor, live, cart, onCart }: Props) {
  const [q, setQ] = useState(query);
  const [dishes, setDishes] = useState(firstDishes);
  const [note, setNote] = useState("");
  const [pending, setPending] = useState("");
  const touched = useRef(false);

  useEffect(() => {
    if (!touched.current) return;
    let stale = false;
    const wait = setTimeout(async () => {
      try {
        const r = await api<{ dishes: DishCard[]; matched: number; gap: { text: string } | null }>("/api/search", q);
        if (stale) return;
        setDishes(r.dishes);
        setNote(r.gap ? r.gap.text : `${r.matched} ${r.matched === 1 ? "dish fits" : "dishes fit"}`);
      } catch (e) {
        if (!stale) setNote((e as Error).message);
      }
    }, 160);
    return () => { stale = true; clearTimeout(wait); };
  }, [q]);

  const adjust = (change: Partial<Query>) => { touched.current = true; setQ((old) => ({ ...old, ...change })); };
  // "Spicy" from chat means 3 or more, which lights up no single button until one is chosen.
  const spice = SPICE.find((s) => s.min === q.minSpice && s.max === q.maxSpice)?.id;
  const qty = q.qty ?? 1;
  // The dish these cards can replace: the one Genie added, or a card swapped in since.
  const inPlace = swapFor ? cart.lines.find((l) => l.id === swapFor || dishes.some((d) => d.id === l.id)) : undefined;

  async function choose(d: DishCard) {
    setPending(d.id);
    if (inPlace) await onCart({ op: "swap", dishId: d.id, qty: inPlace.qty, replace: inPlace.id });
    else if (cart.lines.length && cart.lines[0].restaurantId !== d.restaurantId) await onCart({ op: "fresh", dishId: d.id, qty });
    else await onCart({ op: "add", dishId: d.id, qty });
    setPending("");
  }

  return (
    <div className="results">
      {live && (
        <div className="tune">
          <div className="tune-item" role="group" aria-label="Spice">
            <span>Spice</span>
            <div className="segments small">
              {SPICE.map((s) => (
                <button key={s.id} type="button" aria-pressed={spice === s.id} onClick={() => adjust({ minSpice: s.min, maxSpice: s.max })}>{s.name}</button>
              ))}
            </div>
          </div>
          <label className="tune-item">
            <span>{qty > 1 ? `Total for ${qty}` : "Price"} <b>{q.maxPrice === undefined || q.maxPrice >= MAX_PRICE ? "Any" : `up to ${rupees(q.maxPrice)}`}</b></span>
            <input type="range" min={100} max={MAX_PRICE} step={50} value={q.maxPrice ?? MAX_PRICE} onChange={(e) => adjust({ maxPrice: +e.target.value >= MAX_PRICE ? undefined : +e.target.value })} />
          </label>
          <label className="tune-item">
            <span>Time <b>{q.maxEta === undefined || q.maxEta >= MAX_ETA ? "Any" : `within ${q.maxEta} min`}</b></span>
            <input type="range" min={15} max={MAX_ETA} step={5} value={q.maxEta ?? MAX_ETA} onChange={(e) => adjust({ maxEta: +e.target.value >= MAX_ETA ? undefined : +e.target.value })} />
          </label>
        </div>
      )}
      {note && <p className="tune-note" aria-live="polite">{note}</p>}
      <ul className="cards">
        <AnimatePresence initial={false} mode="popLayout">
          {dishes.map((d) => {
            const line = cart.lines.find((l) => l.id === d.id);
            const elsewhere = !inPlace && cart.lines.length > 0 && cart.lines[0].restaurantId !== d.restaurantId;
            return (
              <motion.li key={d.id} layout initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.96 }} transition={{ duration: 0.18 }} className={line ? "card chosen" : "card"}>
                <DishArt kind={d.kind} size={72} />
                <div className="card-body">
                  <h3><VegMark veg={d.veg} />{d.name}</h3>
                  <p className="where">{d.restaurant}</p>
                  <p className="facts"><b>{rupees(d.price)}</b><span>{d.eta} min</span><span>{d.rating.toFixed(1)} rated</span><Spice level={d.spice} /></p>
                  {d.allergens.length > 0 && <p className="has">Contains {d.allergens.map(allergenLabel).join(", ")}</p>}
                </div>
                {line ? <span className="in-tiffin">In your tiffin</span> : (
                  <button type="button" className="btn small" disabled={!!pending} onClick={() => choose(d)}>
                    {pending === d.id ? "Adding" : inPlace ? "Swap in" : elsewhere ? "Start a new tiffin" : qty > 1 ? `Add ${qty}` : "Add"}
                  </button>
                )}
              </motion.li>
            );
          })}
        </AnimatePresence>
      </ul>
    </div>
  );
}
