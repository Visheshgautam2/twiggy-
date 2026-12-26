import { createUser, saveProfile } from "./auth";
import { db } from "./db";
import { AppError } from "./errors";
import type { Profile } from "./types";

/** Logins for reviewers, printed in the README on purpose. They hold sample data only. */
export const TEST_PASSWORD = "genie-demo-2026";
const TEST_LOGINS: Record<string, Omit<Profile, "ready">> = {
  "veg@twiggy.test": { name: "Asha", city: "Bengaluru", address: "12 Residency Road, Bengaluru", diet: "veg", allergens: ["peanut"], budget: 500, spice: "medium" },
  "nonveg@twiggy.test": { name: "Kabir", city: "Mumbai", address: "4 Hill Road, Mumbai", diet: "nonveg", allergens: ["shellfish"], budget: 800, spice: "hot" },
};

/** Creates a test account the first time someone logs in with it, so a fresh database needs no setup step. */
export async function ensureTestLogin(email: string) {
  const login = TEST_LOGINS[email];
  if (!login) return;
  const { rows } = await (await db()).query("SELECT 1 FROM users WHERE email = $1", [email]);
  if (rows.length) return;
  try {
    const { name, ...profile } = login;
    await saveProfile(await createUser(name, email, TEST_PASSWORD), profile);
  } catch (e) {
    if (!(e instanceof AppError)) throw e; // Someone else created it a moment ago.
  }
}
