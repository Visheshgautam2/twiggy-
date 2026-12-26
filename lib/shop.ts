import { randomBytes } from "node:crypto";
import { dishById, etaOf, restaurantById } from "./catalog";
import { getProfile } from "./auth";
import { db, type Sql } from "./db";
import { AppError } from "./errors";
import { problemWith } from "./rules";
import { toCard } from "./search";
import { HIGH_VALUE, STAGES, type CartView, type OrderView, type Preview, type Profile } from "./types";

const newId = (prefix: string) => `${prefix}_${randomBytes(12).toString("base64url")}`;
export const PREVIEW_MINUTES = 10;

async function readCart(sql: Sql, userId: string, profile: Profile, lock = false): Promise<CartView> {
  const cart = await sql.query<{ version: number }>(
    `SELECT version FROM carts WHERE user_id = $1${lock ? " FOR UPDATE" : ""}`, [userId],
  );
  const items = await sql.query<{ dish_id: string; qty: number }>(
    "SELECT dish_id, qty FROM cart_items WHERE user_id = $1 ORDER BY added_at", [userId],
  );
  const lines = items.rows.map(({ dish_id, qty }) => {
    const d = dishById.get(dish_id)!;
    return { ...toCard(d), qty, problem: problemWith(profile, d) };
  });
  return {
    version: cart.rows[0].version,
    lines,
    restaurant: lines[0]?.restaurant ?? null,
    total: lines.reduce((s, l) => s + l.price * l.qty, 0),
    eta: Math.max(0, ...lines.map((l) => l.eta)),
    budget: profile.budget,
  };
}

export const viewCart = async (userId: string) => readCart(await db(), userId, await getProfile(userId));

export async function addToCart(userId: string, dishId: string, qty: number, opts: { set?: boolean; replace?: string | "all" } = {}) {
  const dish = dishById.get(dishId);
  if (!dish) throw new AppError("That dish is not on the menu.", 404);
  if (!Number.isInteger(qty) || qty < 0 || qty > 50) throw new AppError("Choose a quantity between 1 and 50.");
  const profile = await getProfile(userId);

  await (await db()).tx(async (sql) => {
    await sql.query("SELECT 1 FROM carts WHERE user_id = $1 FOR UPDATE", [userId]);
    if (opts.set && qty === 0) {
      await sql.query("DELETE FROM cart_items WHERE user_id = $1 AND dish_id = $2", [userId, dishId]);
    } else {
      const problem = problemWith(profile, dish);
      if (problem) throw new AppError(problem, 422);
      if (opts.replace === "all") await sql.query("DELETE FROM cart_items WHERE user_id = $1", [userId]);
      else if (opts.replace) await sql.query("DELETE FROM cart_items WHERE user_id = $1 AND dish_id = $2", [userId, opts.replace]);
      const items = await sql.query<{ dish_id: string; qty: number }>("SELECT dish_id, qty FROM cart_items WHERE user_id = $1", [userId]);
      const other = items.rows.map((i) => dishById.get(i.dish_id)!.restaurantId).find((r) => r !== dish.restaurantId);
      if (other) {
        throw new AppError(
          `Your tiffin is from ${restaurantById.get(other)!.name}. One order can only come from one restaurant.`, 409,
        );
      }
      const had = opts.set ? 0 : (items.rows.find((i) => i.dish_id === dishId)?.qty ?? 0);
      if (had + qty > 50) throw new AppError("Choose a quantity between 1 and 50.");
      await sql.query(
        `INSERT INTO cart_items (user_id, dish_id, qty) VALUES ($1, $2, $3)
         ON CONFLICT (user_id, dish_id) DO UPDATE SET qty = EXCLUDED.qty`, [userId, dishId, had + qty],
      );
    }
    await sql.query("UPDATE carts SET version = version + 1 WHERE user_id = $1", [userId]);
  });
  return viewCart(userId);
}

export async function clearCart(userId: string) {
  await (await db()).tx(async (sql) => {
    await sql.query("DELETE FROM cart_items WHERE user_id = $1", [userId]);
    await sql.query("UPDATE carts SET version = version + 1 WHERE user_id = $1", [userId]);
  });
  return viewCart(userId);
}

async function makePreview(sql: Sql, userId: string, profile: Profile, cart: CartView, step: 1 | 2): Promise<Preview> {
  if (!cart.lines.length) throw new AppError("Your tiffin is empty. Add a dish first.");
  if (!profile.address) throw new AppError("Add a delivery address in Preferences first.");
  const bad = cart.lines.find((l) => l.problem);
  if (bad) throw new AppError(`${bad.problem} Remove it to continue.`, 422);
  const id = newId("conf");
  await sql.query(
    `INSERT INTO previews (id, user_id, cart_version, step, expires_at)
     VALUES ($1, $2, $3, $4, now() + $5::int * interval '1 minute')`,
    [id, userId, cart.version, step, PREVIEW_MINUTES],
  );
  return {
    confirmationId: id, step, restaurant: cart.restaurant!, total: cart.total, eta: cart.eta, address: profile.address,
    lines: cart.lines.map(({ name, qty, price, kind }) => ({ name, qty, price, kind })),
    overBudgetBy: Math.max(0, cart.total - profile.budget),
  };
}

export async function previewOrder(userId: string): Promise<Preview> {
  const sql = await db();
  const profile = await getProfile(userId);
  return makePreview(sql, userId, profile, await readCart(sql, userId, profile), 1);
}

/**
 * Places the order only for a confirmation id that is this user's, unused, unexpired and
 * made for the cart exactly as it stands. Above ₹2,000 the first id buys a second preview.
 */
export async function placeOrder(userId: string, confirmationId: string): Promise<{ order: OrderView } | { confirmAgain: Preview }> {
  const profile = await getProfile(userId);
  const result = await (await db()).tx(async (sql) => {
    const claimed = await sql.query<{ cart_version: number; step: 1 | 2 }>(
      `UPDATE previews SET used_at = now()
       WHERE id = $1 AND user_id = $2 AND used_at IS NULL AND expires_at > now()
       RETURNING cart_version, step`, [confirmationId, userId],
    );
    if (!claimed.rows.length) throw new AppError("That confirmation has expired or was already used. Review the order again.", 409);
    const cart = await readCart(sql, userId, profile, true);
    if (cart.version !== claimed.rows[0].cart_version) throw new AppError("Your tiffin or preferences changed after the review. Review the order again.", 409);
    const bad = cart.lines.find((l) => l.problem);
    if (bad) throw new AppError(`${bad.problem} Remove it to continue.`, 422);

    if (cart.total > HIGH_VALUE && claimed.rows[0].step === 1) {
      return { confirmAgain: await makePreview(sql, userId, profile, cart, 2) };
    }
    const orderId = newId("ord");
    await sql.query(
      "INSERT INTO orders (id, user_id, restaurant_id, address, total, eta) VALUES ($1, $2, $3, $4, $5, $6)",
      [orderId, userId, cart.lines[0].restaurantId, profile.address, cart.total, cart.eta],
    );
    for (const l of cart.lines) {
      await sql.query("INSERT INTO order_items (order_id, dish_id, name, price, qty) VALUES ($1, $2, $3, $4, $5)", [orderId, l.id, l.name, l.price, l.qty]);
    }
    await sql.query("DELETE FROM cart_items WHERE user_id = $1", [userId]);
    await sql.query("UPDATE carts SET version = version + 1 WHERE user_id = $1", [userId]);
    return { orderId };
  });
  return "orderId" in result ? { order: await trackOrder(userId, result.orderId!) } : { confirmAgain: result.confirmAgain! };
}

export const stageSeconds = () => Math.max(1, Number(process.env.STAGE_SECONDS) || 20);

type OrderRow = { id: string; restaurant_id: string; total: number; eta: number; placed_at: Date; cancelled_at: Date | null; age: number };

/** The simulator: an order's stage follows from its age, so no background job is needed. */
async function toOrderView(row: OrderRow): Promise<OrderView> {
  const items = await (await db()).query<{ dish_id: string; name: string; price: number; qty: number }>(
    "SELECT dish_id, name, price, qty FROM order_items WHERE order_id = $1", [row.id],
  );
  const at = Math.min(STAGES.length - 1, Math.floor(row.age / stageSeconds()));
  const status = row.cancelled_at ? "CANCELLED" : STAGES[at];
  return {
    id: row.id, status, restaurant: restaurantById.get(row.restaurant_id)!.name, total: row.total, eta: row.eta,
    lines: items.rows.map((i) => ({ name: i.name, qty: i.qty, price: i.price, kind: dishById.get(i.dish_id)!.kind })),
    canCancel: status === "PLACED" || status === "ACCEPTED",
  };
}

const ORDER = "SELECT *, extract(epoch FROM now() - placed_at)::float AS age FROM orders WHERE user_id = $1";

export async function trackOrder(userId: string, orderId: string): Promise<OrderView> {
  const { rows } = await (await db()).query<OrderRow>(`${ORDER} AND id = $2`, [userId, orderId]);
  if (!rows[0]) throw new AppError("There is no order with that number.", 404);
  return toOrderView(rows[0]);
}

export async function latestOrder(userId: string): Promise<OrderView | null> {
  const { rows } = await (await db()).query<OrderRow>(`${ORDER} ORDER BY placed_at DESC LIMIT 1`, [userId]);
  return rows[0] ? toOrderView(rows[0]) : null;
}

export async function cancelOrder(userId: string, orderId: string): Promise<OrderView> {
  const { rows } = await (await db()).query(
    `UPDATE orders SET cancelled_at = now()
     WHERE id = $1 AND user_id = $2 AND cancelled_at IS NULL AND now() - placed_at < $3::int * interval '1 second' RETURNING id`,
    [orderId, userId, stageSeconds() * 2],
  );
  if (!rows.length) {
    await trackOrder(userId, orderId); // 404 when it is not this user's order
    throw new AppError("The kitchen has started cooking, so this order can no longer be cancelled.", 409);
  }
  return trackOrder(userId, orderId);
}

/** The dish this user has ordered most, for "my usual". */
export async function usualDish(userId: string): Promise<{ dishId: string; qty: number } | null> {
  const { rows } = await (await db()).query<{ dish_id: string; qty: number }>(
    `SELECT i.dish_id, max(i.qty)::int AS qty FROM order_items i JOIN orders o ON o.id = i.order_id
     WHERE o.user_id = $1 AND o.cancelled_at IS NULL GROUP BY i.dish_id ORDER BY count(*) DESC, max(o.placed_at) DESC LIMIT 1`, [userId],
  );
  return rows[0] ? { dishId: rows[0].dish_id, qty: rows[0].qty } : null;
}

export { etaOf };
