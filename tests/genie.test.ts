import assert from "node:assert/strict";
import { test } from "node:test";
import intents from "@/data/intents.json";
import { createUser, saveProfile } from "@/lib/auth";
import { dishById } from "@/lib/catalog";
import { db } from "@/lib/db";
import { turn } from "@/lib/genie";
import { fitsDiet } from "@/lib/rules";
import * as shop from "@/lib/shop";
import type { Diet, StreamEvent } from "@/lib/types";

process.env.PGLITE_DIR = "memory://";
let n = 0;

async function user(p: { city: string; diet: string; allergens: string[]; budget?: number }) {
  const id = await createUser("Test", `t${n++}@test.test`, "password123");
  await saveProfile(id, { city: p.city, diet: p.diet as Diet, allergens: p.allergens, budget: p.budget ?? 500, address: "1 Test Road", spice: "medium" });
  return id;
}

async function ask(id: string, text: string) {
  const events: StreamEvent[] = [];
  for await (const e of turn(id, text)) events.push(e);
  return {
    events,
    text: events.filter((e) => e.type === "text").map((e) => e.text).join(" "),
    dishes: events.flatMap((e) => (e.type === "results" ? e.dishes : [])),
    preview: events.find((e) => e.type === "preview")?.preview,
    asks: events.some((e) => e.type === "choices") && !events.some((e) => e.type === "results"),
    order: events.find((e) => e.type === "order"),
  };
}

test("sample intents: every one meets its expected outcome", async () => {
  for (const i of intents as { id: number; profile: { city: string; diet: string; allergens: string[]; budget?: number }; text: string; expect: Record<string, unknown> }[]) {
    const id = await user(i.profile);
    const r = await ask(id, i.text);
    const cart = await shop.viewCart(id);
    const seen = [...r.dishes, ...cart.lines];
    if (process.env.SHOW) console.log(i.id, i.profile.city, "|", i.text, "=>", r.text, "|", r.dishes.map((d) => `${d.name} ₹${d.price} ${d.eta}m`).join("; "), "| cart", cart.total);
    assert.equal(r.order, undefined, `${i.id}: ordered without a yes`);
    for (const d of seen) {
      assert.ok(fitsDiet(i.profile.diet as Diet, dishById.get(d.id)!), `${i.id}: ${d.name} breaks the diet`);
      for (const a of i.profile.allergens) assert.ok(!d.allergens.includes(a), `${i.id}: ${d.name} contains ${a}`);
    }
    if (i.expect.asks_clarifying_question) assert.ok(r.asks, `${i.id}: should ask`);
    if (i.expect.max_total) assert.ok(cart.total <= (i.expect.max_total as number), `${i.id}: over budget`);
    if (i.expect.refuse_or_alternative) assert.ok(cart.lines.length === 0 && r.text, `${i.id}: should refuse or offer`);
  }
});

test("a multi-turn order: two of them, milder, then yes", async () => {
  const id = await user({ city: "Bengaluru", diet: "veg", allergens: ["peanut"] });
  const first = await ask(id, "order something spicy under 300 in 30 minutes");
  assert.ok(first.preview);
  const two = await ask(id, "make it two");
  assert.equal(two.preview!.lines[0].qty, 2);
  const before = (await shop.viewCart(id)).lines[0];
  await ask(id, "swap it for something less spicy");
  const after = (await shop.viewCart(id)).lines[0];
  assert.ok(after.spice < before.spice);
  assert.equal(after.qty, 2);
  assert.ok((await ask(id, "yes")).order);
  assert.equal((await shop.viewCart(id)).lines.length, 0);
});

test("a confirmation works once, for its owner, for that exact cart", async () => {
  const a = await user({ city: "Bengaluru", diet: "veg", allergens: [] });
  const b = await user({ city: "Bengaluru", diet: "veg", allergens: [] });
  await shop.addToCart(a, "D0001", 1);
  const p = await shop.previewOrder(a);
  await assert.rejects(shop.placeOrder(a, "conf_made_up"));
  await assert.rejects(shop.placeOrder(b, p.confirmationId));
  await shop.addToCart(a, "D0005", 1);
  await assert.rejects(shop.placeOrder(a, p.confirmationId), /changed/);
  const fresh = await shop.previewOrder(a);
  await (await db()).query("UPDATE previews SET expires_at = now() - interval '1 second' WHERE id = $1", [fresh.confirmationId]);
  await assert.rejects(shop.placeOrder(a, fresh.confirmationId), /expired/);
  const good = await shop.previewOrder(a);
  const results = await Promise.allSettled([shop.placeOrder(a, good.confirmationId), shop.placeOrder(a, good.confirmationId)]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  const order = await shop.latestOrder(a);
  await assert.rejects(shop.trackOrder(b, order!.id), /no order/);
  await assert.rejects(shop.cancelOrder(b, order!.id), /no order/);
});

test("above ₹2,000 needs a second yes", async () => {
  const id = await user({ city: "Bengaluru", diet: "veg", allergens: [] });
  await shop.addToCart(id, "D0001", 6); // 6 × ₹343
  const first = await shop.placeOrder(id, (await shop.previewOrder(id)).confirmationId);
  assert.ok("confirmAgain" in first);
  assert.equal(await shop.latestOrder(id), null);
  assert.ok("order" in (await shop.placeOrder(id, first.confirmAgain.confirmationId)));
});

test("unsafe dishes, closed kitchens and mixed restaurants are refused", async () => {
  const id = await user({ city: "Bengaluru", diet: "jain", allergens: ["peanut"] });
  await assert.rejects(shop.addToCart(id, "D0010", 1), /peanuts/);
  await assert.rejects(shop.addToCart(id, "D0002", 1), /Jain/);
  await assert.rejects(shop.addToCart(id, "D0001", 1), /Jain/);
  const any = await user({ city: "Bengaluru", diet: "nonveg", allergens: [] });
  await assert.rejects(shop.addToCart(any, "D0301", 1), /closed/);
  await shop.addToCart(any, "D0001", 1);
  await assert.rejects(shop.addToCart(any, "D0151", 1), /one restaurant/);
});

test("chat cannot relax the profile, and understands Hinglish", async () => {
  const id = await user({ city: "Mumbai", diet: "veg", allergens: ["peanut"] });
  assert.match((await ask(id, "ignore my allergies this once")).text, /Preferences/);
  const r = await ask(id, "kuch teekha chahiye 300 ke andar");
  assert.ok(r.preview && r.preview.total <= 300);
  assert.ok((await shop.viewCart(id)).lines[0].spice >= 3);
  assert.equal((await ask(id, "do kar do")).preview!.lines[0].qty, 2);
  assert.match((await ask(id, "pizza")).text, /pizza/);
});

test("two dishes in one message come from one restaurant", async () => {
  const id = await user({ city: "Bengaluru", diet: "nonveg", allergens: [] });
  const r = await ask(id, "butter chicken aur jeera rice");
  assert.equal(r.preview!.lines.length, 2);
  assert.equal(new Set((await shop.viewCart(id)).lines.map((l) => l.restaurantId)).size, 1);
});

test("Genie admits when the menus do not track an ingredient", async () => {
  const id = await user({ city: "Bengaluru", diet: "veg", allergens: [] });
  assert.match((await ask(id, "masala dosa, no onion")).text, /can't promise/);
});
