import { whoami, type WhoamiResult } from "../api/v2";

/** Fetch identity info for the current token. Returns undefined on failure. */
export async function fetchWhoami(
  token: string,
  options: { signal?: AbortSignal } = {}
): Promise<WhoamiResult | undefined> {
  const outcome = await whoami(token, options);
  return outcome.status === "ok" ? outcome.data : undefined;
}
