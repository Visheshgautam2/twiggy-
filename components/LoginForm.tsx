"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { api } from "@/lib/client";
import type { DishKind } from "@/lib/types";
import DishArt from "./DishArt";
import Field from "./Field";
import { Tier, Tiffin } from "./Tiffin";

// Real requests with the real dish Genie finds for each one.
const EXAMPLES: { ask: string; kind: DishKind; dish: string; detail: string }[] = [
  { ask: "Something spicy under ₹300, in 30 minutes", kind: "dosa", dish: "Mysore Masala Dosa", detail: "Bengaluru, ₹272, 19 min" },
  { ask: "Jain food, gluten free", kind: "snack", dish: "Medu Vada", detail: "Bengaluru, ₹341, 22 min" },
  { ask: "Chicken biryani for two", kind: "rice", dish: "Hyderabadi Chicken Biryani", detail: "Mumbai, ₹462, 38 min" },
];

export default function LoginForm() {
  const router = useRouter();
  const [open, setOpen] = useState(0);
  const [busy, setBusy] = useState<"" | "login" | "demo">("");
  const [error, setError] = useState("");

  async function go(kind: "login" | "demo", data?: unknown) {
    setBusy(kind);
    setError("");
    try {
      await api(`/api/${kind}`, data ?? {});
      router.push("/preferences");
    } catch (e) {
      setError((e as Error).message);
      setBusy("");
    }
  }

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    go("login", Object.fromEntries(new FormData(e.currentTarget)));
  }

  return (
    <main className="split">
      <section className="split-form">
        <p className="brand">Genie <span>by Twiggy</span></p>
        <h1>Welcome back. What are you hungry for?</h1>
        <form onSubmit={submit} className="stack">
          <Field label="Email" name="email" type="email" autoComplete="email" required />
          <Field label="Password" name="password" type="password" autoComplete="current-password" required />
          {error && <p className="error" role="alert">{error}</p>}
          <button className="btn primary" disabled={!!busy}>{busy === "login" ? "Logging in" : "Log in"}</button>
        </form>
        <p className="aside">New here? <Link href="/signup">Create an account</Link></p>
        <div className="guest">
          <p>Just looking? Try Genie as a guest, with a ready-made profile.</p>
          <button type="button" className="btn quiet" onClick={() => go("demo")} disabled={!!busy}>{busy === "demo" ? "Setting up" : "Try as a guest"}</button>
        </div>
      </section>
      <aside className="split-show brinjal" aria-label="Examples of what you can ask">
        <Tiffin closed>
          {EXAMPLES.map((x, i) => (
            <Tier key={x.ask} className={open === i ? "open" : ""}>
              <button type="button" className="tier-ask" aria-expanded={open === i} onClick={() => setOpen(i)}>{x.ask}</button>
              {open === i && (
                <div className="tier-dish"><DishArt kind={x.kind} size={64} /><div><strong>{x.dish}</strong><span>{x.detail}</span></div></div>
              )}
            </Tier>
          ))}
        </Tiffin>
        <p className="show-note">Open a tier to see what Genie finds.</p>
      </aside>
    </main>
  );
}
