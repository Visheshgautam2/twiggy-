"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, rupees } from "@/lib/client";
import { allergenLabel, type Block, type CartView, type Message, type OrderView, type Profile, type StreamEvent } from "@/lib/types";
import CartPanel from "./CartPanel";
import Composer from "./Composer";
import MessageView from "./MessageView";
import SentenceBuilder from "./SentenceBuilder";

const DIET = { veg: "Vegetarian", jain: "Jain", eggetarian: "Eggetarian", nonveg: "Non-vegetarian" };

type Props = { profile: Profile; cuisines: string[]; messages: Message[]; cart: CartView; order: OrderView | null };

/** The confirmation shown in the newest message, if it still counts. */
const lastPreview = (messages: Message[]) =>
  messages.at(-1)?.blocks.findLast((b) => b.type === "preview")?.preview.confirmationId ?? null;

export default function GenieApp(start: Props) {
  const { profile, cuisines } = start;
  const router = useRouter();
  const [messages, setMessages] = useState(start.messages);
  const [cart, setCart] = useState(start.cart);
  const [order, setOrder] = useState(start.order);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [livePreview, setLivePreview] = useState(() => (start.cart.lines.length ? lastPreview(start.messages) : null));
  const [sheet, setSheet] = useState(false);
  const feed = useRef<HTMLDivElement>(null);

  // Put the newest question at the top, so its answer reads downwards from there.
  const asked = messages.length;
  useEffect(() => {
    const questions = feed.current?.querySelectorAll(".msg.user");
    questions?.[questions.length - 1]?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [asked]);

  function review() {
    setSheet(false);
    const card = livePreview && document.querySelector(".preview:not(.stale)");
    if (card) card.scrollIntoView({ block: "center", behavior: "smooth" });
    else send("Show my tiffin");
  }

  // Follow a running order. The server pushes each change of status.
  const active = order && order.status !== "DELIVERED" && order.status !== "CANCELLED" ? order.id : null;
  useEffect(() => {
    if (!active) return;
    const updates = new EventSource(`/api/order/${active}/events`);
    updates.onmessage = (e) => {
      const next = JSON.parse(e.data) as OrderView;
      setOrder(next);
      if (next.status === "DELIVERED" || next.status === "CANCELLED") updates.close();
    };
    return () => updates.close();
  }, [active]);

  const send = useCallback(async (text: string) => {
    setBusy(true);
    setNotice("");
    setSheet(false);
    setLivePreview(null);
    setMessages((m) => [...m, { from: "user", blocks: [{ type: "text", text }] }, { from: "genie", blocks: [] }]);
    const push = (b: Block) => setMessages((m) => [...m.slice(0, -1), { from: "genie", blocks: [...m.at(-1)!.blocks, b] }]);
    try {
      const res = await fetch("/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }) });
      if (res.status === 401) return router.push("/login");
      if (!res.ok || !res.body) throw new Error((await res.json().catch(() => null))?.error);
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let rest = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        const lines = (rest + value).split("\n");
        rest = lines.pop()!;
        for (const line of lines) {
          const e = JSON.parse(line) as StreamEvent;
          if (e.type === "state") {
            setCart(e.cart);
            setOrder(e.order);
          } else {
            push(e);
            if (e.type === "preview") setLivePreview(e.preview.confirmationId);
          }
        }
      }
    } catch (e) {
      push({ type: "text", text: (e as Error).message || "That didn't go through. Check your connection and send it again." });
    } finally {
      setBusy(false);
    }
  }, [router]);

  const changeCart = useCallback(async (change: { op: string; dishId: string; qty?: number; replace?: string }) => {
    setNotice("");
    try {
      setCart(await api<CartView>("/api/cart", change));
      setLivePreview(null);
    } catch (e) {
      setNotice((e as Error).message);
    }
  }, []);

  async function cancel() {
    try {
      setOrder(await api<OrderView>(`/api/order/${order!.id}/cancel`));
    } catch (e) {
      setNotice((e as Error).message);
    }
  }

  async function leave() {
    await api("/api/logout").catch(() => {});
    router.push("/login");
  }

  async function restart() {
    await api("/api/chat", undefined, "DELETE").catch(() => {});
    setMessages([]);
    setLivePreview(null);
  }

  const count = cart.lines.reduce((s, l) => s + l.qty, 0);
  const running = !count && !!active;

  return (
    <div className="genie">
      <header className="top">
        <p className="brand">Genie <span>by Twiggy</span></p>
        <Link href="/preferences" className="limits" aria-label="Your preferences. Open to change them.">
          <span>{profile.city}</span><span>{DIET[profile.diet]}</span>
          {profile.allergens.map((a) => <span key={a} className="avoid">No {allergenLabel(a)}</span>)}
          <span className="edit">Edit</span>
        </Link>
        <nav>
          {messages.length > 0 && <button type="button" onClick={restart} disabled={busy}>New chat</button>}
          <button type="button" onClick={leave}>Log out</button>
        </nav>
      </header>

      <main className="chat">
        <div ref={feed} className="feed" role="log" aria-label="Chat with Genie">
          {messages.length === 0 ? (
            <div className="welcome">
              <h1>Hi {profile.name.split(" ")[0]}, build your order</h1>
              <SentenceBuilder cuisines={cuisines} onAsk={send} busy={busy} big />
              <p className="or">Or type anything below. Hinglish works too.</p>
            </div>
          ) : (
            messages.map((m, i) => (
              <MessageView
                key={i} message={m} last={i === messages.length - 1} busy={busy && i === messages.length - 1}
                cart={cart} order={order} livePreview={livePreview} onSend={send} onCart={changeCart}
              />
            ))
          )}
        </div>
        {notice && <p className="notice" role="alert">{notice}<button type="button" onClick={() => setNotice("")}>Dismiss</button></p>}
        <Composer onSend={send} busy={busy} hasCart={count > 0} started={messages.length > 0} cuisines={cuisines} />
      </main>

      <button type="button" className="sheet-tab" onClick={() => setSheet(true)}>
        {running ? <span>Track your order</span> : <span>{count ? `${count} ${count === 1 ? "item" : "items"} in your tiffin` : "Your tiffin is empty"}</span>}
        {count > 0 && <b>{rupees(cart.total)}</b>}
      </button>
      {sheet && <button type="button" className="scrim" aria-label="Close your tiffin" onClick={() => setSheet(false)} />}
      <aside className={`cart brinjal ${sheet ? "up" : ""}`} aria-label="Your tiffin">
        <button type="button" className="sheet-close" onClick={() => setSheet(false)}>Close</button>
        <CartPanel cart={cart} order={order} busy={busy} onCart={changeCart} onReview={review} onUsual={() => send("My usual")} onCancel={cancel} />
      </aside>
    </div>
  );
}
