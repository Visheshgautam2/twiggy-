"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, rupees } from "@/lib/client";
import { ALLERGENS, allergenLabel, type Diet, type Profile, type SpiceComfort } from "@/lib/types";
import { VegMark } from "./Marks";

type Fit = { total: number; fits: number; restaurants: number; cuisines: { name: string; total: number; fits: number }[] };

const DIETS: { id: Diet; name: string; note: string; mark: "veg" | "egg" | "nonveg" }[] = [
  { id: "veg", name: "Vegetarian", note: "No meat, fish or egg", mark: "veg" },
  { id: "jain", name: "Jain", note: "Vegetarian and marked Jain-friendly", mark: "veg" },
  { id: "eggetarian", name: "Eggetarian", note: "Vegetarian, plus egg", mark: "egg" },
  { id: "nonveg", name: "Non-vegetarian", note: "Everything on the menu", mark: "nonveg" },
];
const SPICE: { id: SpiceComfort; name: string }[] = [{ id: "mild", name: "Mild" }, { id: "medium", name: "Medium" }, { id: "hot", name: "Hot" }];

export default function PreferencesForm({ profile, cities, firstFit }: { profile: Profile; cities: string[]; firstFit: Fit }) {
  const router = useRouter();
  const [p, setP] = useState(profile);
  const [fit, setFit] = useState(firstFit);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const first = useRef(true);
  const set = (change: Partial<Profile>) => setP((old) => ({ ...old, ...change }));

  // Recount the menu as choices change. A newer choice cancels an older count.
  const { city, diet, allergens, budget } = p;
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    let stale = false;
    const wait = setTimeout(() => {
      api<Fit>("/api/fit", { city, diet, allergens, budget }).then((f) => { if (!stale) setFit(f); }).catch(() => {});
    }, 120);
    return () => { stale = true; clearTimeout(wait); };
  }, [city, diet, allergens, budget]);

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api("/api/profile", p, "PUT");
      router.push("/genie");
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <main className="prefs">
      <form onSubmit={save} className="prefs-form">
        <p className="brand">Genie <span>by Twiggy</span></p>
        <h1>{profile.ready ? "Your preferences" : `Hi ${profile.name.split(" ")[0]}, how do you eat?`}</h1>
        <p className="lede">Genie never goes against your diet or allergies, whatever you type in chat.</p>

        <fieldset>
          <legend>Diet</legend>
          <div className="diets">
            {DIETS.map((d) => (
              <label key={d.id} className="diet">
                <input type="radio" name="diet" checked={p.diet === d.id} onChange={() => set({ diet: d.id })} />
                <VegMark veg={d.mark} /><span><strong>{d.name}</strong><small>{d.note}</small></span>
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset>
          <legend>Allergies</legend>
          <p className="hint">Tap everything you must avoid.</p>
          <div className="chips">
            {ALLERGENS.map((a) => {
              const on = p.allergens.includes(a);
              return (
                <button key={a} type="button" className="chip avoid" aria-pressed={on} onClick={() => set({ allergens: on ? p.allergens.filter((x) => x !== a) : [...p.allergens, a] })}>
                  {on ? `No ${allergenLabel(a)}` : allergenLabel(a)[0].toUpperCase() + allergenLabel(a).slice(1)}
                </button>
              );
            })}
          </div>
        </fieldset>

        <fieldset>
          <legend>Spice you enjoy</legend>
          <div className="segments">
            {SPICE.map((s) => (
              <label key={s.id}><input type="radio" name="spice" checked={p.spice === s.id} onChange={() => set({ spice: s.id })} /><span>{s.name}</span></label>
            ))}
          </div>
        </fieldset>

        <fieldset>
          <legend>Usual budget for one order</legend>
          <div className="slider-row">
            <input type="range" min={100} max={2000} step={50} value={p.budget} aria-label="Budget" aria-valuetext={rupees(p.budget)} onChange={(e) => set({ budget: +e.target.value })} />
            <output>{rupees(p.budget)}</output>
          </div>
        </fieldset>

        <fieldset>
          <legend>Where to deliver</legend>
          <div className="chips">
            {cities.map((c) => <button key={c} type="button" className="chip" aria-pressed={p.city === c} onClick={() => set({ city: c })}>{c}</button>)}
          </div>
          <div className="field">
            <label htmlFor="address">Address</label>
            <input id="address" value={p.address} maxLength={200} required autoComplete="street-address" placeholder="House number, street and area" onChange={(e) => set({ address: e.target.value })} />
          </div>
        </fieldset>

        {error && <p className="error" role="alert">{error}</p>}
        <button className="btn primary wide" disabled={busy}>{busy ? "Saving" : "Save and start ordering"}</button>
      </form>

      <aside className="prefs-fit brinjal">
        <div className="fit-inner">
          <p className="fit-count" aria-live="polite"><b>{fit.fits}</b> of {fit.total} dishes in {p.city} fit you</p>
          <p className="fit-sub">
            {fit.fits ? `From ${fit.restaurants} open restaurants, each dish within ${rupees(p.budget)}.` : "Try a higher budget or a different city."}
          </p>
          <ul className="fit-bars">
            {fit.cuisines.map((c) => (
              <li key={c.name} className={c.fits ? "" : "none"}>
                <span>{c.name}</span>
                <span className="bar" aria-hidden="true"><i style={{ width: `${(c.fits / c.total) * 100}%` }} /></span>
                <span className="n">{c.fits || "None"}</span>
              </li>
            ))}
          </ul>
        </div>
      </aside>
    </main>
  );
}
