"use client";

import { useState } from "react";

const FOR = [["", "one"], ["for two", "two"], ["for three", "three"], ["for four", "four"], ["for six", "six"]];
const PRICE = [["", "any price"], ["under 150", "under ₹150"], ["under 300", "under ₹300"], ["under 500", "under ₹500"], ["under 1000", "under ₹1,000"]];
const TIME = [["", "whenever"], ["in 25 minutes", "in 25 minutes"], ["in 40 minutes", "in 40 minutes"], ["in 60 minutes", "in an hour"]];

/** A request with tappable gaps. Every option is something Genie can really act on. */
export default function SentenceBuilder({ cuisines, onAsk, busy, big = false }: { cuisines: string[]; onAsk: (text: string) => void; busy: boolean; big?: boolean }) {
  const named: Record<string, string> = { Desserts: "a dessert", Healthy: "something healthy" };
  const food = ["something spicy", "something mild", ...cuisines.map((c) => named[c] ?? c)].map((f) => [f, f]);
  const [pick, setPick] = useState({ food: food[0][0], price: "under 300", people: "", time: "in 40 minutes" });
  const gap = (key: keyof typeof pick, label: string, options: string[][]) => (
    <select aria-label={label} value={pick[key]} onChange={(e) => setPick({ ...pick, [key]: e.target.value })}>
      {options.map(([value, name]) => <option key={name} value={value}>{name}</option>)}
    </select>
  );
  return (
    <form className={big ? "builder big" : "builder"} onSubmit={(e) => { e.preventDefault(); onAsk(["Get me", pick.food, pick.people, pick.price, pick.time].filter(Boolean).join(" ")); }}>
      <p>
        Get me {gap("food", "What", food)} for {gap("people", "How many people", FOR)}, {gap("price", "Price", PRICE)}, {gap("time", "How soon", TIME)}.
      </p>
      <button className="btn primary" disabled={busy}>Find my food</button>
    </form>
  );
}
