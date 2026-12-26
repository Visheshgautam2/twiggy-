import { db } from "@/lib/db";
import { llmConfig } from "@/lib/llm";

export const dynamic = "force-dynamic";

/** Says whether the app can reach its database. Never includes the connection string or raw errors. */
export async function GET() {
  if (process.env.VERCEL && !process.env.DATABASE_URL) {
    return Response.json({ ok: false, database: "DATABASE_URL is not set for this deployment" }, { status: 503 });
  }
  try {
    await (await db()).query("SELECT 1");
    return Response.json({ ok: true, database: "connected", model: llmConfig()?.model ?? "none, using rules" });
  } catch (e) {
    console.error(e);
    const code = (e as { code?: string }).code ?? "unknown";
    return Response.json({ ok: false, database: "DATABASE_URL is set, but connecting failed", code }, { status: 503 });
  }
}
