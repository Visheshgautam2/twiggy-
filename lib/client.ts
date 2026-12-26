/** Calls one of our routes. Failures throw an Error whose message can be shown as it is. */
export async function api<T>(path: string, data?: unknown, method = "POST"): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers: data === undefined ? undefined : { "Content-Type": "application/json" },
      body: data === undefined ? undefined : JSON.stringify(data),
    });
  } catch {
    throw new Error("You seem to be offline. Check your connection and try again.");
  }
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new Error(json?.error ?? "Something broke on our side. Try again in a moment.");
  return json as T;
}

export const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}`;
