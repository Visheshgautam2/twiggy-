"use client";

import Link from "next/link";
import { rupees } from "@/lib/client";
import type { CartView, Message, OrderView, Preview } from "@/lib/types";
import { STAGE_TEXT } from "./CartPanel";
import Results from "./Results";

type Props = {
  message: Message; last: boolean; busy: boolean; cart: CartView; order: OrderView | null; livePreview: string | null;
  onSend: (text: string) => void;
  onCart: (change: { op: string; dishId: string; qty?: number; replace?: string }) => Promise<void>;
};

export default function MessageView({ message, last, busy, cart, order, livePreview, onSend, onCart }: Props) {
  if (message.from === "user") {
    return <div className="msg user"><p>{message.blocks[0].type === "text" && message.blocks[0].text}</p></div>;
  }
  const steps = message.blocks.flatMap((b) => (b.type === "step" ? [b.label] : []));
  return (
    <div className="msg from-genie">
      {steps.length > 0 && (
        <ol className="steps" aria-label="What Genie did">
          {steps.map((s, i) => <li key={i}>{s}</li>)}
        </ol>
      )}
      {message.blocks.map((b, i) => {
        switch (b.type) {
          case "text":
            return <p key={i} className="say">{b.text}</p>;
          case "choices":
            return (
              <div key={i} className="chips">
                {b.options.map((o) => o.href
                  ? <Link key={o.label} href={o.href} className="chip">{o.label}</Link>
                  : <button key={o.label} type="button" className="chip" disabled={!last || busy} onClick={() => onSend(o.say!)}>{o.label}</button>)}
              </div>
            );
          case "results":
            return <Results key={i} query={b.query} dishes={b.dishes} swapFor={b.swapFor} live={last} cart={cart} onCart={onCart} />;
          case "preview":
            return <PreviewCard key={i} preview={b.preview} live={livePreview === b.preview.confirmationId} last={last} hasCart={cart.lines.length > 0} busy={busy} onSend={onSend} />;
          case "order":
            return order?.id === b.orderId ? (
              <p key={i} className={`order-line ${order.status === "CANCELLED" ? "off" : ""}`} aria-live="polite">
                <strong>{STAGE_TEXT[order.status]}</strong> {rupees(order.total)} from {order.restaurant}
              </p>
            ) : null;
          default:
            return null;
        }
      })}
      {busy && message.blocks.length === 0 && <p className="thinking" aria-label="Genie is working"><i /><i /><i /></p>}
    </div>
  );
}

function PreviewCard({ preview: p, live, last, hasCart, busy, onSend }: { preview: Preview; live: boolean; last: boolean; hasCart: boolean; busy: boolean; onSend: (t: string) => void }) {
  if (!live) {
    // Only the newest review can be acted on. Older ones shrink to one line.
    return last && hasCart && !busy ? (
      <div className="preview stale"><p>Your tiffin changed after this review.</p><button type="button" className="btn quiet" onClick={() => onSend("Show my tiffin")}>Review again</button></div>
    ) : <p className="past">Reviewed {rupees(p.total)} from {p.restaurant}</p>;
  }
  return (
    <section className={`preview ${p.step === 2 ? "second" : ""}`} aria-label="Order review">
      <h2>{p.step === 2 ? "Confirm once more" : "Ready to order?"}</h2>
      <ul>
        {p.lines.map((l) => <li key={l.name}><span>{l.qty} × {l.name}</span><span>{rupees(l.price * l.qty)}</span></li>)}
      </ul>
      <dl>
        <div><dt>From</dt><dd>{p.restaurant}</dd></div>
        <div><dt>To</dt><dd>{p.address}</dd></div>
        <div><dt>Arrives in</dt><dd>about {p.eta} minutes</dd></div>
        <div className="sum"><dt>Total</dt><dd>{rupees(p.total)}</dd></div>
      </dl>
      {p.overBudgetBy > 0 && <p className="over">{rupees(p.overBudgetBy)} over your usual budget.</p>}
      <div className="row">
        <button type="button" className="btn primary" disabled={busy} onClick={() => onSend("Yes, place it")}>
          {p.step === 2 ? `Yes, place the ${rupees(p.total)} order` : `Place order for ${rupees(p.total)}`}
        </button>
        <button type="button" className="btn quiet" disabled={busy} onClick={() => onSend("Not now")}>Not now</button>
      </div>
    </section>
  );
}
