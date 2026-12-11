import { AGENT_TOKEN_HEADER, type AgentResult } from "@/contracts/agent-contract";

/** New Supabase keys are opaque strings, not bearer JWTs. */
const isOpaqueKey = (key: string) => key.startsWith("sb_publishable_") || key.startsWith("sb_secret_");

function env(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable ${name}`);
  return value;
}

async function rpc<T>(key: string, token: string, fn: string, body: unknown): Promise<AgentResult<T>> {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    apikey: key,
    [AGENT_TOKEN_HEADER]: token,
  };
  if (!isOpaqueKey(key)) headers["Authorization"] = `Bearer ${key}`;
  const response = await fetch(`${env("SUPABASE_URL")}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`agent_call_failed:${fn}:${response.status}`);
  return (await response.json()) as AgentResult<T>;
}

/**
 * One call of the Agent interface exactly as an Agent makes it: the publishable key and the
 * Agent's token in `x-agent-token`. Never the service role key.
 */
export function agentCall<T>(token: string, fn: string, body: unknown): Promise<AgentResult<T>> {
  return rpc<T>(env("SUPABASE_PUBLISHABLE_KEY"), token, fn, body);
}

/**
 * The two preview functions as the `agent-preview` Edge Function calls them: service role key,
 * with the Agent's token forwarded in `x-agent-token`.
 */
export function previewCall<T>(token: string, fn: string, body: unknown): Promise<AgentResult<T>> {
  return rpc<T>(env("SUPABASE_SERVICE_ROLE_KEY"), token, fn, body);
}

/**
 * One live frame on the private topic `preview:{input_id}`, sent the way the `agent-preview` Edge
 * Function sends it: over the HTTP interface of Realtime, so that no frame is written to the
 * database (`realtime.send` stores every message in `realtime.messages`). False when it fails.
 */
export async function broadcastPreviewFrame(topic: string, frame: unknown): Promise<boolean> {
  const key = env("SUPABASE_SERVICE_ROLE_KEY");
  try {
    const response = await fetch(`${env("SUPABASE_URL")}/realtime/v1/api/broadcast`, {
      method: "POST",
      headers: { "content-type": "application/json", apikey: key, Authorization: `Bearer ${key}` },
      body: JSON.stringify({ messages: [{ topic, event: "frame", payload: frame, private: true }] }),
    });
    await response.body?.cancel();
    return response.ok;
  } catch {
    return false;
  }
}

/** The successful answer, or the Agent error code as an exception. */
export function unwrap<T>(result: AgentResult<T>): { ok: true } & T {
  if (!result.ok) throw new Error(result.error);
  return result;
}

const hex = (bytes: ArrayBuffer) =>
  [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, "0")).join("");

export async function sha256Hex(text: string): Promise<string> {
  return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
}

/**
 * The token of the fake Agent of an organization's simulated StreamHub. It is derived on the
 * server from the service role key, so it is never stored and never reaches the browser; the
 * database holds only its hash, like any Agent's.
 */
export async function simAgentToken(orgId: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(env("SUPABASE_SERVICE_ROLE_KEY")),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`streamplus-sim-agent:${orgId}`)));
}
