import assert from "node:assert/strict";
import { test } from "node:test";
import { findUser, getProfile } from "@/lib/auth";
import { db } from "@/lib/db";
import { caller, enforceLimit, withinLimit } from "@/lib/limits";
import { ensureTestLogin, TEST_PASSWORD } from "@/lib/test-logins";

process.env.PGLITE_DIR = "memory://";

test("a limit counts calls at the same moment, stops at the maximum and resets", async () => {
  const all = await Promise.all(Array.from({ length: 8 }, () => withinLimit("k", 5, 60)));
  assert.equal(all.filter(Boolean).length, 5);
  await assert.rejects(enforceLimit("k", 5, 60, "Slow down."), /Slow down/);
  assert.ok(await withinLimit("other", 5, 60), "another key is not affected");
  await (await db()).query("UPDATE limits SET resets_at = now() - interval '1 second' WHERE key = 'k'");
  assert.ok(await withinLimit("k", 5, 60));
});

test("callers are told apart without storing their address", () => {
  const from = (ip: string) => caller(new Request("http://x", { headers: { "x-forwarded-for": ip } }));
  assert.notEqual(from("1.2.3.4"), from("5.6.7.8"));
  assert.equal(from("1.2.3.4"), from("1.2.3.4, 10.0.0.1"));
  assert.ok(!from("1.2.3.4").includes("1.2.3"));
});

test("the reviewer logins create themselves once, and only with their own password", async () => {
  await Promise.all([ensureTestLogin("veg@twiggy.test"), ensureTestLogin("veg@twiggy.test")]);
  const id = await findUser("veg@twiggy.test", TEST_PASSWORD);
  assert.deepEqual((await getProfile(id)).allergens, ["peanut"]);
  await assert.rejects(findUser("veg@twiggy.test", "wrong-password"));
  await ensureTestLogin("stranger@example.com");
  await assert.rejects(findUser("stranger@example.com", TEST_PASSWORD));
});
