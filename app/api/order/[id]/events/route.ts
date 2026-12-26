import { requireUser } from "@/lib/auth";
import { route } from "@/lib/http";
import { trackOrder } from "@/lib/shop";

export const maxDuration = 300;

/** Pushes an order's status to the browser each time it changes (server-sent events). */
export const GET = route(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const user = await requireUser();
  const { id } = await params;
  let last = await trackOrder(user, id);
  const send = (o: typeof last) => new TextEncoder().encode(`data: ${JSON.stringify(o)}\n\n`);
  const finished = () => last.status === "DELIVERED" || last.status === "CANCELLED";

  const stream = new ReadableStream({
    async start(out) {
      out.enqueue(send(last));
      try {
        while (!finished() && !req.signal.aborted) {
          await new Promise((r) => setTimeout(r, 1000));
          const now = await trackOrder(user, id);
          if (now.status !== last.status) out.enqueue(send(now));
          last = now;
        }
        out.close();
      } catch {
        // The browser went away. EventSource reconnects by itself if the page is still open.
      }
    },
  });
  return new Response(stream, { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform" } });
});
