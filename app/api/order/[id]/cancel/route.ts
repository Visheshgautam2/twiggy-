import { requireUser } from "@/lib/auth";
import { route } from "@/lib/http";
import { cancelOrder } from "@/lib/shop";

export const POST = route(async (_req: Request, { params }: { params: Promise<{ id: string }> }) =>
  Response.json(await cancelOrder(await requireUser(), (await params).id)),
);
