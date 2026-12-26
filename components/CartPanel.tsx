"use client";

import { useState } from "react";
import { rupees } from "@/lib/client";
import { STAGES, type CartView, type OrderView } from "@/lib/types";
import DishArt from "./DishArt";
import { Stepper } from "./Marks";
import { Tier, Tiffin } from "./Tiffin";

export const STAGE_TEXT: Record<OrderView["status"], string> = {
  PLACED: "Order placed", ACCEPTED: "Restaurant accepted", PREPARING: "Cooking",
  OUT_FOR_DELIVERY: "On the way", DELIVERED: "Delivered", CANCELLED: "Cancelled",
};

type Props = {
  cart: CartView; order: OrderView | null; busy: boolean;
  onCart: (change: { op: string; dishId: string; qty?: number }) => Promise<void>;
  onReview: () => void; onUsual: () => void; onCancel: () => void;
};

export default function CartPanel({ cart, order, busy, onCart, onReview, onUsual, onCancel }: Props) {
  // A finished order seen on page load is old news, so only show one watched to the end.
  const [hidden, setHidden] = useState(() => (order && (order.status === "DELIVERED" || order.status === "CANCELLED") ? order.id : ""));

  if (!cart.lines.length && order && order.id !== hidden) {
    const at = STAGES.indexOf(order.status as (typeof STAGES)[number]);
    const over = order.status === "DELIVERED" || order.status === "CANCELLED";
    return (
      <div className="cart-in">
        <h2>{STAGE_TEXT[order.status]}</h2>
        <p className="sub">{order.restaurant}, {rupees(order.total)}</p>
        <Tiffin closed={order.status !== "CANCELLED"}>
          {order.lines.map((l) => (
            <Tier key={l.name + l.price}><div className="tier-dish"><DishArt kind={l.kind} size={48} /><strong>{l.qty} × {l.name}</strong></div></Tier>
          ))}
        </Tiffin>
        {order.status !== "CANCELLED" && (
          <ol className="stages">
            {STAGES.map((s, i) => <li key={s} className={i < at || order.status === "DELIVERED" ? "done" : i === at ? "now" : ""} aria-current={i === at ? "step" : undefined}>{STAGE_TEXT[s]}</li>)}
          </ol>
        )}
        {order.canCancel && <button type="button" className="btn on-dark" onClick={onCancel}>Cancel order</button>}
        {over && <button type="button" className="btn on-dark" onClick={() => setHidden(order.id)}>Start another order</button>}
      </div>
    );
  }

  if (!cart.lines.length) {
    return (
      <div className="cart-in">
        <h2>Your tiffin</h2>
        <Tiffin><Tier key="empty" className="empty">Empty for now. Dishes you add stack up here.</Tier></Tiffin>
        {order && <button type="button" className="btn on-dark" disabled={busy} onClick={onUsual}>Order my usual</button>}
      </div>
    );
  }

  const share = Math.min(1, cart.total / cart.budget);
  const over = cart.total - cart.budget;
  const blocked = cart.lines.some((l) => l.problem);
  return (
    <div className="cart-in">
      <h2>Your tiffin</h2>
      <p className="sub">{cart.restaurant}</p>
      <Tiffin>
        {[...cart.lines].reverse().map((l) => (
          <Tier key={l.id} className={l.problem ? "bad" : ""}>
            <div className="tier-line">
              <DishArt kind={l.kind} size={48} />
              <div><strong>{l.name}</strong><span>{rupees(l.price * l.qty)}</span></div>
              <Stepper qty={l.qty} label={l.name} disabled={busy} onChange={(qty) => onCart({ op: "set", dishId: l.id, qty })} />
            </div>
            {l.problem && <p className="tier-problem">{l.problem}</p>}
          </Tier>
        ))}
      </Tiffin>
      <div className="money">
        <p><span>Total</span><b>{rupees(cart.total)}</b></p>
        <span className={`meter ${over > 0 ? "over" : ""}`} aria-hidden="true"><i style={{ width: `${share * 100}%` }} /></span>
        <p className="sub">{over > 0 ? `${rupees(over)} over your usual ${rupees(cart.budget)}` : `${rupees(-over)} left of your usual ${rupees(cart.budget)}`}</p>
        <p className="sub">Arrives in about {cart.eta} minutes</p>
      </div>
      <button type="button" className="btn primary wide" disabled={busy || blocked} onClick={onReview}>{blocked ? "Remove the marked dish first" : "Review order"}</button>
    </div>
  );
}
