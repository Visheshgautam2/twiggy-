import { AppError } from "./errors";

/** Wraps a route: AppErrors become clear JSON messages, anything else becomes a plain 500. */
export function route<A extends unknown[]>(fn: (...args: A) => Promise<Response>) {
  return async (...args: A): Promise<Response> => {
    try {
      return await fn(...args);
    } catch (e) {
      if (e instanceof AppError) return Response.json({ error: e.message }, { status: e.status });
      console.error(e);
      return Response.json({ error: "Something broke on our side. Try again in a moment." }, { status: 500 });
    }
  };
}

export async function body(req: Request): Promise<Record<string, unknown>> {
  const data = await req.json().catch(() => null);
  if (!data || typeof data !== "object") throw new AppError("The request was empty or not valid JSON.");
  return data as Record<string, unknown>;
}
