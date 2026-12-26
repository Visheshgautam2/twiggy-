import { requireUser } from "@/lib/auth";
import { AppError } from "@/lib/errors";
import { forgetChat, turn } from "@/lib/genie";
import { body, route } from "@/lib/http";
import { enforceLimit } from "@/lib/limits";

export const maxDuration = 60;

/** Streams Genie's reply as one JSON object per line. */
export const POST = route(async (req: Request) => {
  const user = await requireUser();
  const text = String((await body(req)).text ?? "").trim();
  if (!text) throw new AppError("Type a message first.");
  if (text.length > 500) throw new AppError("Keep messages under 500 characters.");
  await enforceLimit(`chat:${user}`, 30, 60, "That was a lot of messages at once. Wait a minute and carry on.");
  const events = turn(user, text);
  const stream = new ReadableStream({
    async start(out) {
      const line = (o: unknown) => out.enqueue(new TextEncoder().encode(`${JSON.stringify(o)}\n`));
      try {
        for await (const e of events) line(e);
      } catch (e) {
        console.error(e);
        line({ type: "text", text: "Something broke on our side. Send that again in a moment." });
      }
      out.close();
    },
  });
  return new Response(stream, { headers: { "Content-Type": "application/x-ndjson", "Cache-Control": "no-cache, no-transform" } });
});

export const DELETE = route(async () => {
  await forgetChat(await requireUser());
  return Response.json({ ok: true });
});
