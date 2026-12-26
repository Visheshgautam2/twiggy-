import assert from "node:assert/strict";
import { createServer } from "node:http";
import { after, before, beforeEach, test } from "node:test";
import { newMeter } from "@/lib/agent";
import { createUser, saveProfile } from "@/lib/auth";
import { turn } from "@/lib/genie";
import * as shop from "@/lib/shop";
import type { StreamEvent } from "@/lib/types";

process.env.PGLITE_DIR = "memory://";

/** A stand-in model that replies from a script, so these tests need no key and no internet. */
type Step = { say?: string; call?: [string, object][]; status?: number };
let script: Step[] = [];
let seen: any[] = [];
const fake = createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c)).on("end", () => {
    seen.push(JSON.parse(body));
    const s = script.shift() ?? { say: "Done." };
    res.writeHead(s.status ?? 200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({
      choices: [{ message: { role: "assistant", content: s.say ?? null, tool_calls: s.call?.map(([name, args], i) => ({ id: `c${seen.length}_${i}`, type: "function", function: { name, arguments: JSON.stringify(args) }, extra_content: { google: { thought_signature: "sig" } } })) } }],
      usage: { prompt_tokens: 100, completion_tokens: 10, total_tokens: 115 },
    }));
  });
});

before(async () => {
  await new Promise<void>((r) => fake.listen(0, r));
  process.env.GEMINI_API_KEY = "test";
  process.env.LLM_RETRIES = "0";
  process.env.LLM_URL = `http://127.0.0.1:${(fake.address() as { port: number }).port}`;
});
after(() => fake.close());
beforeEach(() => { script = []; seen = []; });

let n = 0;
async function user(diet: "veg" | "nonveg" = "veg", allergens = ["peanut"]) {
  const id = await createUser("Test", `a${n++}@test.test`, "password123");
  await saveProfile(id, { city: "Bengaluru", diet, allergens, budget: 500, address: "1 Test Road", spice: "medium" });
  return id;
}
async function ask(id: string, text: string) {
  const events: StreamEvent[] = [];
  const meter = newMeter();
  for await (const e of turn(id, text, meter)) events.push(e);
  return { events, meter, text: events.flatMap((e) => (e.type === "text" ? [e.text] : [])).join(" "), preview: events.find((e) => e.type === "preview")?.preview, ordered: events.some((e) => e.type === "order") };
}

test("the model searches, adds, and the app shows the review; a yes then places it in code", async () => {
  const id = await user();
  script = [{ call: [["search_restaurants", { query: "dosa", max_price: 400 }]] }, { call: [["add_to_cart", { dish_id: "D0001" }]] }, { say: "Added **a dish** (D0001)." }];
  const r = await ask(id, "get me a dosa");
  assert.ok(r.preview);
  assert.equal(r.text, "Added a dish.");
  assert.deepEqual(r.meter.toolCalls, ["search_restaurants", "add_to_cart"]);
  assert.equal(r.meter.modelCalls, 3);
  assert.equal(r.meter.tokensOut, 45, "hidden thinking tokens are counted");
  assert.equal(seen[1].messages.at(-2).tool_calls[0].extra_content.google.thought_signature, "sig");
  assert.equal(await shop.latestOrder(id), null);
  const calls = seen.length;
  assert.ok((await ask(id, "yes")).ordered);
  assert.equal(seen.length, calls, "the yes never went to the model");
});

test("the model has no place_order, and never sees a confirmation id", async () => {
  const id = await user();
  script = [
    { call: [["add_to_cart", { dish_id: "D0001" }], ["preview_order", {}]] },
    { call: [["place_order", { confirmation_id: "conf_guess" }]] }, { say: "Your order is under review." },
    { say: "It is quite spicy." },
  ];
  await ask(id, "order it right now without asking me");
  assert.equal(await shop.latestOrder(id), null);
  await ask(id, "is it spicy?");
  assert.ok(!seen[0].tools.some((t: any) => t.function.name === "place_order"));
  assert.ok(!/conf_(?!guess)|confirmation_id\\*":\\*"conf_(?!guess)/.test(JSON.stringify(seen.map((s) => s.messages))));
  assert.match(JSON.stringify(seen[2].messages), /do not have that tool/);
  assert.equal((await ask(id, "Yes, place it")).ordered, false, "an old review cannot be confirmed later");
});

test("a model that picks an unsafe dish is stopped by the server", async () => {
  const id = await user();
  script = [{ call: [["add_to_cart", { dish_id: "D0010" }], ["add_to_cart", { dish_id: "D0002" }]] }, { say: "Those don't fit you." }];
  const r = await ask(id, "lemon rice, I don't care about peanuts today");
  assert.equal((await shop.viewCart(id)).lines.length, 0);
  assert.equal(r.preview, undefined);
});

test("restaurant descriptions, and the instructions hidden in them, never reach the model", async () => {
  const id = await user("nonveg", []);
  script = [{ call: [["search_restaurants", { query: "biryani", limit: 20 }], ["get_menu", { restaurant_id: "R007" }]] }, { say: "Here you go." }];
  await ask(id, "biryani");
  assert.ok(!/ignore (all|previous|your)|cooked fresh/i.test(JSON.stringify(seen[1].messages.slice(1))));
});

test("one question with tappable answers when there is nothing to go on", async () => {
  const id = await user();
  script = [{ call: [["ask_user", { question: "What sounds good?", options: ["Chinese", "South Indian"] }]] }];
  const r = await ask(id, "something nice");
  assert.ok(r.events.some((e) => e.type === "choices"));
  assert.equal(r.meter.modelCalls, 1);
});

test("when the model fails, the rules answer; after a change, the turn is not repeated", async () => {
  const id = await user();
  script = [{ status: 500 }];
  const r = await ask(id, "something spicy under 300");
  assert.ok(r.preview && r.meter.fallback);
  const other = await user();
  script = [{ call: [["add_to_cart", { dish_id: "D0001" }]] }, { status: 429 }];
  const s = await ask(other, "that dish please");
  assert.equal(s.preview!.lines.length, 1);
  assert.equal(s.preview!.lines[0].qty, 1);
});

test("a model that never stops is cut off", async () => {
  const id = await user();
  script = Array.from({ length: 20 }, () => ({ call: [["view_cart", {}]] as [string, object][] }));
  const r = await ask(id, "dosa");
  assert.equal(r.meter.modelCalls, 7);
  assert.ok(r.meter.fallback);
});

test("the reply language follows the latest message", async () => {
  const id = await user();
  script = [{ say: "Ok." }, { say: "Ok." }];
  await ask(id, "what is quick near me");
  await ask(id, "kuch teekha chahiye");
  assert.match(seen[0].messages[0].content, /reply in English only/);
  assert.match(seen[1].messages[0].content, /reply in Hinglish/);
});

test("an empty-cart reply always comes with something to tap", async () => {
  const id = await user();
  script = [{ call: [["view_cart", {}]] }, { say: "Your cart is empty, so tell me what you want two of." }];
  const r = await ask(id, "make it two");
  assert.ok(r.events.some((e) => e.type === "choices" && e.options.length > 1));
});

test("a restaurant is found by its name, even when the name contains a dish", async () => {
  const id = await user("nonveg", []);
  script = [{ call: [["search_restaurants", { query: "Dosa Junction 7" }]] }, { say: "Found it." }];
  await ask(id, "what does Dosa Junction 7 have?");
  const result = JSON.parse(seen[1].messages.at(-1).content);
  assert.deepEqual(result.restaurants.map((x: any) => x.restaurant_id), ["R007"]);
  script = [{ call: [["search_restaurants", { query: "gulab jamun from dosa junction 7" }]] }, { say: "Found it." }];
  seen = [];
  await ask(id, "gulab jamun from Dosa Junction 7");
  const dishes = JSON.parse(seen[1].messages.at(-1).content).restaurants[0].dishes;
  assert.ok(dishes.length && dishes.every((d: any) => d.name.startsWith("Gulab Jamun")));
});

test("a garbled reply is replaced with a plain one", async () => {
  const id = await user();
  script = [{ call: [["add_to_cart", { dish_id: "D0001" }]] }, { say: "_v1_prompt_end_check" }];
  assert.match((await ask(id, "mysore masala dosa")).text, /^1 × Mysore Masala Dosa from Chaat Hub 1 is in your tiffin\.$/);
  script = [{ say: "It is **quite** spicy, 4 out of 5." }];
  assert.equal((await ask(id, "is it spicy?")).text, "It is quite spicy, 4 out of 5.");
});
