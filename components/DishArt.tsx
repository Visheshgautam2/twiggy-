import type { DishKind } from "@/lib/types";

/** Food colour and garnish for each kind of dish, seen from above in a steel bowl. */
const LOOK: Record<DishKind, { food: string; dark: string; bits: string }> = {
  rice: { food: "#f3c64b", dark: "#d99a1c", bits: "#8c3b1a" },
  curry: { food: "#d9582b", dark: "#a83a16", bits: "#fbe3c0" },
  dosa: { food: "#e0a452", dark: "#b87427", bits: "#4f8a3c" },
  bread: { food: "#e5b06a", dark: "#b67a35", bits: "#c8281e" },
  snack: { food: "#edd9a3", dark: "#c59d4d", bits: "#3e8a4a" },
  noodles: { food: "#e8b84f", dark: "#b9812a", bits: "#c8421e" },
  salad: { food: "#8dbb57", dark: "#5a8a30", bits: "#e2482f" },
  sweet: { food: "#f7e6cf", dark: "#c78a4c", bits: "#7fa64a" },
  thali: { food: "#f1e4c4", dark: "#c9a45a", bits: "#d9582b" },
};

export default function DishArt({ kind, size = 56 }: { kind: DishKind; size?: number }) {
  const { food, dark, bits } = LOOK[kind];
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" className="dish-art">
      <circle cx="32" cy="32" r="31" fill="#a9b8be" />
      <circle cx="32" cy="32" r="29.5" fill="#eef3f4" />
      <circle cx="32" cy="32" r="25" fill="#bccacf" />
      <circle cx="32" cy="33" r="23.5" fill={food} />
      {kind === "rice" && (
        <g stroke={dark} strokeWidth="2.4" strokeLinecap="round">
          {[[18, 26, 22, 24], [27, 19, 31, 21], [38, 22, 42, 25], [16, 36, 20, 38], [26, 34, 30, 32], [36, 36, 40, 34], [45, 33, 47, 37], [24, 45, 28, 46], [35, 47, 39, 45]].map(([x1, y1, x2, y2]) => (
            <line key={`${x1}${y1}`} x1={x1} y1={y1} x2={x2} y2={y2} />
          ))}
          <g fill={bits} stroke="none"><ellipse cx="33" cy="28" rx="4" ry="2.6" /><ellipse cx="22" cy="40" rx="3.4" ry="2.4" /><ellipse cx="43" cy="42" rx="3.6" ry="2.4" /></g>
        </g>
      )}
      {kind === "curry" && (
        <g>
          <path d="M14 36c6-7 12 4 18-2s12-4 17 1" fill="none" stroke={bits} strokeWidth="2.6" strokeLinecap="round" />
          <rect x="21" y="21" width="9" height="8" rx="2" fill={dark} /><rect x="35" y="22" width="9" height="8" rx="2" fill={dark} /><rect x="28" y="42" width="9" height="8" rx="2" fill={dark} />
        </g>
      )}
      {kind === "dosa" && (
        <g><path d="M12 40 46 15l7 12-34 23z" fill={dark} /><path d="M14 38 45 17l4 7-32 22z" fill="#f0bd72" /><circle cx="42" cy="44" r="6" fill={bits} /></g>
      )}
      {kind === "bread" && (
        <g><path d="M15 34a17 13 0 0 1 34 0z" fill={dark} /><path d="M17 32a15 11 0 0 1 30 0z" fill="#f2c98a" /><path d="M14 36h36l-3 7H17z" fill={bits} /><path d="M17 43h30a15 8 0 0 1-30 0z" fill={dark} /></g>
      )}
      {kind === "snack" && (
        <g>{[[23, 26], [40, 25], [32, 41]].map(([x, y]) => <g key={x}><circle cx={x} cy={y} r="8.4" fill={dark} /><circle cx={x} cy={y} r="6.8" fill="#fff4d8" /></g>)}<circle cx="47" cy="40" r="4" fill={bits} /><circle cx="17" cy="40" r="4" fill={bits} /></g>
      )}
      {kind === "noodles" && (
        <g fill="none" stroke={dark} strokeWidth="2.4" strokeLinecap="round"><path d="M14 28c8-8 12 6 18-1s12 4 17-1M13 36c8-8 13 6 19-1s12 4 18-1M17 44c6-6 10 4 15-1s10 3 14-1" /><path d="M24 22l7 4M39 40l6 4" stroke={bits} strokeWidth="3" /></g>
      )}
      {kind === "salad" && (
        <g><path d="M16 32c4-10 12-10 14-3-2 6-8 9-14 3zM34 26c4-9 12-6 13 1-3 6-10 6-13-1zM24 45c2-8 11-9 14-2-3 6-10 7-14 2z" fill={dark} /><circle cx="37" cy="36" r="4.4" fill={bits} /><circle cx="22" cy="40" r="3.6" fill={bits} /></g>
      )}
      {kind === "sweet" && (
        <g>{[[24, 28], [41, 28], [32, 42]].map(([x, y]) => <g key={x}><circle cx={x} cy={y} r="8" fill={dark} /><circle cx={x - 2} cy={y - 2.4} r="2.4" fill="#fff" fillOpacity=".55" /><path d={`M${x} ${y - 1}l4 3`} stroke={bits} strokeWidth="2.4" strokeLinecap="round" /></g>)}</g>
      )}
      {kind === "thali" && (
        <g><circle cx="24" cy="24" r="7" fill={bits} /><circle cx="42" cy="26" r="7" fill="#8dbb57" /><circle cx="23" cy="42" r="6.4" fill="#f3c64b" /><path d="M33 40a9 8 0 0 1 17 2z" fill={dark} /></g>
      )}
    </svg>
  );
}
