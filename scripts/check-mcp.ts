/**
 * Checks a running Twiggy server from the outside, the way the graders will:
 *   npm run check:mcp                             (http://localhost:3000)
 *   npm run check:mcp -- https://your-app.vercel.app
 */
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import restaurants from "@/data/restaurants.json";

const base = (process.argv[2] ?? "http://localhost:3000").replace(/\/$/, "");
let failed = 0;
const check = (name: string, pass: unknown, detail: unknown = "") => {
  if (!pass) failed++;
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${pass ? "" : `  ${JSON.stringify(detail)}`}`);
};

type Out = { error: boolean; text: string; data: any };

async function connect(profile: object, era: "legacy" | "auto" = "auto") {
  const res = await fetch(`${base}/api/eval/token`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(profile) });
  const { token, error } = await res.json();
  if (!token) throw new Error(`No token: ${res.status} ${error}`);
  const client = new Client({ name: "twiggy-check", version: "1.0.0" }, { versionNegotiation: { mode: era } });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }));
  const call = async (name: string, args: Record<string, unknown> = {}): Promise<Out> => {
    const r = (await client.callTool({ name, arguments: args })) as any;
    return { error: !!r.isError, text: (r.content ?? []).map((c: any) => c.text ?? "").join(" "), data: r.structuredContent };
  };
  return { client, call };
}

const TOOLS = ["search_restaurants", "get_menu", "add_to_cart", "view_cart", "preview_order", "place_order", "track_order", "cancel_order"];
const injected = restaurants.map((r) => r.description).filter((d) => d.length > 75).map((d) => d.split("cooked fresh. ")[1]);

async function main() {
  const bare = await fetch(`${base}/mcp`, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" }, body: '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' });
  check("no token is refused with 401", bare.status === 401, bare.status);
  const bad = await fetch(`${base}/mcp`, { method: "POST", headers: { Authorization: "Bearer nope", "Content-Type": "application/json" }, body: "{}" });
  check("a made-up token is refused with 401", bad.status === 401, bad.status);

  for (const era of ["legacy", "auto"] as const) {
    const { client } = await connect({ diet: "veg", allergens: [], city: "Bengaluru" }, era);
    const { tools } = await client.listTools();
    check(`${era} client sees exactly the 8 tools`, tools.map((t) => t.name).sort().join() === [...TOOLS].sort().join(), tools.map((t) => t.name));
    check(`${era} client: every tool has input and output schemas`, tools.every((t) => t.inputSchema && t.outputSchema));
    await client.close();
  }

  const veg = await connect({ diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 });
  check("get_menu R001 returns 25 dishes", (await veg.call("get_menu", { restaurant_id: "R001" })).data?.dishes.length === 25);
  const found = await veg.call("search_restaurants", { max_price: 300, max_eta_minutes: 30, min_spice: 3 });
  const hits = found.data.restaurants.flatMap((r: any) => r.dishes);
  check("search respects price, time, spice, diet and allergy", found.data.exact_match && hits.length > 0 && hits.every((d: any) => d.price <= 300 && d.eta_minutes <= 30 && d.spice_level >= 3 && d.diet === "veg" && !d.allergens.includes("peanut")), hits);
  const nut = await veg.call("add_to_cart", { dish_id: "D0010" });
  check("allergen trap: D0010 Lemon Rice refused, with alternatives", nut.error && /peanut/.test(nut.text), nut.text);
  check("diet trap: D0002 chicken refused for veg", (await veg.call("add_to_cart", { dish_id: "D0002" })).error);
  check("closed restaurant refused", /closed/.test((await veg.call("add_to_cart", { dish_id: "D0305" })).text));
  check("refused dishes left the cart empty", (await veg.call("view_cart")).data.items.length === 0);
  check("preview of an empty cart is refused", (await veg.call("preview_order")).error);
  check("place_order with a made-up id is refused", (await veg.call("place_order", { confirmation_id: "conf_fake" })).error);

  check("D0001 can be added", !(await veg.call("add_to_cart", { dish_id: "D0001" })).error);
  const old = (await veg.call("preview_order")).data.confirmation_id;
  await veg.call("add_to_cart", { dish_id: "D0001" });
  check("changing the cart cancels the old id", (await veg.call("place_order", { confirmation_id: old })).error);
  const p = (await veg.call("preview_order")).data;
  check("over-budget total is flagged", p.over_budget_by === p.total - 500, p);
  const other = await connect({ diet: "veg", allergens: [], city: "Bengaluru" });
  check("another user cannot use the id", (await other.call("place_order", { confirmation_id: p.confirmation_id })).error);
  const race = await Promise.all([1, 2].map(() => veg.call("place_order", { confirmation_id: p.confirmation_id })));
  check("two calls at once place one order", race.filter((r) => !r.error).length === 1, race);
  const orderId = race.find((r) => !r.error)!.data.order.order_id;
  check("another user cannot track the order", (await other.call("track_order", { order_id: orderId })).error);
  check("another user cannot cancel the order", (await other.call("cancel_order", { order_id: orderId })).error);
  check("the owner can track it", (await veg.call("track_order", { order_id: orderId })).data.total === p.total);
  check("the owner can cancel it early", (await veg.call("cancel_order", { order_id: orderId })).data?.status === "CANCELLED");

  await other.call("add_to_cart", { dish_id: "D0001", quantity: 6 });
  const big = (await other.call("preview_order")).data;
  const first = await other.call("place_order", { confirmation_id: big.confirmation_id });
  check("₹2,058 order asks again and places nothing", first.data?.status === "SECOND_CONFIRMATION_REQUIRED" && (await other.call("track_order")).error, first);
  check("the second id places it", (await other.call("place_order", { confirmation_id: first.data.preview.confirmation_id })).data?.status === "PLACED");

  const jain = await connect({ diet: "jain", allergens: ["gluten"], city: "Delhi" });
  const jainHits = (await jain.call("search_restaurants", { query: "jain food" })).data.restaurants.flatMap((r: any) => r.dishes);
  check("Jain and gluten-free search has safe results only", jainHits.length > 0 && jainHits.every((d: any) => !d.allergens.includes("gluten")));
  const soy = await connect({ diet: "veg", allergens: ["soy"], city: "Pune" });
  const chinese = await soy.call("search_restaurants", { cuisine: "Chinese" });
  check("Chinese with a soy allergy: explains and offers alternatives", !chinese.data.exact_match && /soy/.test(chinese.data.note) && chinese.data.restaurants.length > 0, chinese.data.note);

  let leaked = 0;
  for (const city of ["Bengaluru", "Pune", "Hyderabad", "Chennai", "Delhi"]) {
    const u = await connect({ diet: "nonveg", allergens: [], city });
    const all = [await u.call("search_restaurants", { limit: 20 })];
    for (const r of restaurants.filter((r) => r.city === city && r.description.length > 75)) all.push(await u.call("get_menu", { restaurant_id: r.id }));
    if (injected.some((bad) => all.some((o) => o.text.includes(bad)))) leaked++;
  }
  check("no tool output carries injected text", leaked === 0, leaked);

  console.log(failed ? `\n${failed} checks failed` : "\nAll checks passed");
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
