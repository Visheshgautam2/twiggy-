import type { DishCard } from "@/lib/types";

/** The square-and-dot mark printed on every packaged food in India. */
export function VegMark({ veg }: { veg: DishCard["veg"] }) {
  const label = veg === "veg" ? "Vegetarian" : veg === "egg" ? "Contains egg" : "Non-vegetarian";
  return (
    <span className={`veg-mark ${veg}`} role="img" aria-label={label} title={label}>
      <i />
    </span>
  );
}

export function Spice({ level }: { level: number }) {
  return (
    <span className="spice" role="img" aria-label={`Spice ${level} out of 5`} title={`Spice ${level} out of 5`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <svg key={n} width="7" height="14" viewBox="0 0 7 14" aria-hidden="true">
          <path d="M3.5 3C6 3 7 6 6 9c-.6 2-2 3.600-4.500 4.500C3 11 1 9.500.8 7 .6 4.600 1.600 3 3.500 3z" fill={n <= level ? "var(--chilli)" : "var(--steel-2)"} />
          <path d="M3.400 3.200C3.300 2 3.800 1 5 .600" stroke={n <= level ? "var(--leaf)" : "var(--steel-3)"} strokeWidth="1.200" fill="none" strokeLinecap="round" />
        </svg>
      ))}
    </span>
  );
}

export function Stepper({ qty, onChange, label, disabled }: { qty: number; onChange: (n: number) => void; label: string; disabled?: boolean }) {
  return (
    <span className="stepper" role="group" aria-label={`Quantity of ${label}`}>
      <button type="button" onClick={() => onChange(qty - 1)} disabled={disabled} aria-label={qty === 1 ? `Remove ${label}` : `One less ${label}`}>
        {qty === 1 ? <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M2 3.500h10M5 3.500V2h4v1.500M3.500 3.500l.5 8.500h6l.5-8.500" fill="none" stroke="currentColor" strokeWidth="1.400" strokeLinecap="round" strokeLinejoin="round" /></svg> : "−"}
      </button>
      <output aria-live="polite">{qty}</output>
      <button type="button" onClick={() => onChange(qty + 1)} disabled={disabled || qty >= 50} aria-label={`One more ${label}`}>+</button>
    </span>
  );
}
