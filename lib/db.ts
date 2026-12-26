import { mkdirSync } from "node:fs";

type Rows<T> = { rows: T[] };
export type Sql = { query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<Rows<T>> };
type Database = Sql & { tx<T>(fn: (sql: Sql) => Promise<T>): Promise<T> };

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id text PRIMARY KEY, email text UNIQUE NOT NULL, password_hash text NOT NULL, name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS profiles (
  user_id text PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  city text NOT NULL DEFAULT 'Bengaluru', address text NOT NULL DEFAULT '', diet text NOT NULL DEFAULT 'veg',
  allergens jsonb NOT NULL DEFAULT '[]', budget int NOT NULL DEFAULT 500, spice text NOT NULL DEFAULT 'medium',
  ready boolean NOT NULL DEFAULT false);
CREATE TABLE IF NOT EXISTS tokens (
  token_hash text PRIMARY KEY, user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL);
CREATE TABLE IF NOT EXISTS carts (
  user_id text PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, version int NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS cart_items (
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE, dish_id text NOT NULL,
  qty int NOT NULL CHECK (qty BETWEEN 1 AND 50), added_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (user_id, dish_id));
CREATE TABLE IF NOT EXISTS previews (
  id text PRIMARY KEY, user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  cart_version int NOT NULL, step int NOT NULL, expires_at timestamptz NOT NULL, used_at timestamptz);
CREATE TABLE IF NOT EXISTS orders (
  id text PRIMARY KEY, user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  restaurant_id text NOT NULL, address text NOT NULL, total int NOT NULL, eta int NOT NULL,
  placed_at timestamptz NOT NULL DEFAULT now(), cancelled_at timestamptz);
CREATE TABLE IF NOT EXISTS order_items (
  order_id text NOT NULL REFERENCES orders(id) ON DELETE CASCADE, dish_id text NOT NULL,
  name text NOT NULL, price int NOT NULL, qty int NOT NULL, PRIMARY KEY (order_id, dish_id));
CREATE TABLE IF NOT EXISTS chats (
  user_id text PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  messages jsonb NOT NULL DEFAULT '[]', memory jsonb NOT NULL DEFAULT '{}');
CREATE TABLE IF NOT EXISTS limits (
  key text PRIMARY KEY, uses int NOT NULL, resets_at timestamptz NOT NULL);
CREATE INDEX IF NOT EXISTS orders_by_user ON orders (user_id, placed_at DESC);
`;

async function connect(): Promise<Database> {
  if (process.env.DATABASE_URL) {
    const { Pool } = await import("pg");
    const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 5 });
    await pool.query(SCHEMA);
    return {
      query: async (text, params) => ({ rows: (await pool.query(text, params)).rows }),
      async tx(fn) {
        const client = await pool.connect();
        try {
          await client.query("BEGIN");
          const out = await fn({ query: async (text, params) => ({ rows: (await client.query(text, params)).rows }) });
          await client.query("COMMIT");
          return out;
        } catch (e) {
          await client.query("ROLLBACK");
          throw e;
        } finally {
          client.release();
        }
      },
    };
  }
  if (process.env.VERCEL) throw new Error("Set DATABASE_URL in the Vercel project settings.");
  const { PGlite } = await import("@electric-sql/pglite");
  const dir = process.env.PGLITE_DIR ?? "./.data/pg";
  if (!dir.startsWith("memory:")) mkdirSync(dir, { recursive: true });
  const lite = new PGlite(dir);
  await lite.exec(SCHEMA);
  return {
    query: async (text, params) => ({ rows: (await lite.query(text, params)).rows as never }),
    tx: (fn) =>
      lite.transaction((t) => fn({ query: async (text, params) => ({ rows: (await t.query(text, params)).rows as never }) })) as never,
  };
}

// Next.js reloads modules in development, so the connection lives on globalThis.
const store = globalThis as unknown as { twiggyDb?: Promise<Database> };

export function db(): Promise<Database> {
  store.twiggyDb ??= connect().catch((e) => {
    store.twiggyDb = undefined;
    throw e;
  });
  return store.twiggyDb;
}
