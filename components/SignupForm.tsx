"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { api } from "@/lib/client";
import DishArt from "./DishArt";
import Field from "./Field";
import { Tier, Tiffin } from "./Tiffin";

export default function SignupForm() {
  const router = useRouter();
  const [form, setForm] = useState({ name: "", email: "", password: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const done = {
    name: form.name.trim().length > 0,
    email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim()),
    password: form.password.length >= 8,
  };
  const all = done.name && done.email && done.password;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api("/api/signup", form);
      router.push("/preferences");
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  const bind = (name: keyof typeof form) => ({
    name, value: form[name], required: true,
    onChange: (e: { target: { value: string } }) => setForm({ ...form, [name]: e.target.value }),
  });

  return (
    <main className="split flip">
      <aside className="split-show turmeric" aria-hidden="true">
        <Tiffin closed={all}>
          {done.password && <Tier key="p"><div className="tier-dish"><DishArt kind="sweet" size={56} /><strong>Password set</strong></div></Tier>}
          {done.email && <Tier key="e"><div className="tier-dish"><DishArt kind="curry" size={56} /><strong className="clip">{form.email.trim()}</strong></div></Tier>}
          {done.name && <Tier key="n"><div className="tier-dish"><DishArt kind="rice" size={56} /><strong className="clip">{form.name.trim()}&rsquo;s tiffin</strong></div></Tier>}
          {!done.name && !done.email && !done.password && <Tier key="x" className="empty">Fill in the form and your tiffin stacks up here.</Tier>}
        </Tiffin>
      </aside>
      <section className="split-form">
        <p className="brand">Genie <span>by Twiggy</span></p>
        <h1>Create your account</h1>
        <form onSubmit={submit} className="stack">
          <Field label="Name" autoComplete="name" maxLength={60} {...bind("name")} />
          <Field label="Email" type="email" autoComplete="email" {...bind("email")} />
          <Field label="Password" type="password" autoComplete="new-password" minLength={8} hint="At least 8 characters" {...bind("password")} />
          {error && <p className="error" role="alert">{error}</p>}
          <button className="btn primary" disabled={busy}>{busy ? "Creating account" : "Create account"}</button>
        </form>
        <p className="aside">Already have an account? <Link href="/login">Log in</Link></p>
      </section>
    </main>
  );
}
