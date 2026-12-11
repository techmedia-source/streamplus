import type { Config } from "./config.js";
import {
  AGENT_TOKEN_HEADER,
  FUNCTIONS,
  PREVIEW_AUDIO_HEADER,
  RPC,
  type Command,
  type CompleteCommandRequest,
  type HeartbeatRequest,
  type HeartbeatResponse,
  type JsonValue,
  type LinkSample,
  type SyncStateRequest,
  type SyncStateResponse,
} from "./contract.js";
import type { Identity } from "./store.js";

/** StreamPlus answered with an error code of the contract (`{ ok: false, error }`). */
export class ApiError extends Error {
  constructor(readonly code: string, readonly status: number) {
    super(code);
    this.name = "ApiError";
  }
}

/** StreamPlus did not answer, or answered something that is not the contract. */
export class NetworkError extends Error {
  constructor(detail: string) {
    super(detail);
    this.name = "NetworkError";
  }
}

const isOpaqueKey = (key: string) => key.startsWith("sb_publishable_") || key.startsWith("sb_secret_");
const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

export type FetchLike = typeof fetch;

export class StreamPlusClient {
  private token: string | null = null;

  constructor(
    private readonly config: Pick<Config, "streamplusUrl" | "streamplusKey">,
    private readonly fetchImpl: FetchLike = fetch,
    private readonly timeoutMs = 10_000,
  ) {}

  setToken(token: string): void {
    this.token = token;
  }

  private headers(extra: Record<string, string>, withToken: boolean): Record<string, string> {
    const key = this.config.streamplusKey;
    const headers: Record<string, string> = { apikey: key, ...extra };
    if (!isOpaqueKey(key)) headers["authorization"] = `Bearer ${key}`;
    if (withToken) {
      if (!this.token) throw new Error("token dell'Agent non impostato");
      headers[AGENT_TOKEN_HEADER] = this.token;
    }
    return headers;
  }

  private async send(
    path: string,
    headers: Record<string, string>,
    body: string | Uint8Array,
  ): Promise<{ status: number; json: unknown }> {
    let response: Response;
    try {
      response = await this.fetchImpl(`${this.config.streamplusUrl}${path}`, {
        method: "POST",
        headers,
        body,
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      const cause = (error as { cause?: { code?: string } }).cause;
      throw new NetworkError(cause?.code ?? (error as Error).name ?? "fetch_failed");
    }
    let json: unknown = null;
    try {
      const text = await response.text();
      json = text ? (JSON.parse(text) as unknown) : null;
    } catch {
      json = null;
    }
    return { status: response.status, json };
  }

  /** The contract's `{ ok: true, ... }`, or the error code as an `ApiError`. */
  private settle<T>(status: number, json: unknown): T {
    if (isObject(json) && json["ok"] === true && status >= 200 && status < 300) return json as T;
    if (isObject(json) && typeof json["error"] === "string") throw new ApiError(json["error"], status);
    if (status === 401 || status === 403) throw new ApiError("invalid_api_key", status);
    if (status === 429) throw new ApiError("rate_limited", status);
    throw new NetworkError(`http_${status}`);
  }

  private async rpc<T>(name: string, body: unknown): Promise<T> {
    const { status, json } = await this.send(
      `/rest/v1/rpc/${name}`,
      this.headers({ "content-type": "application/json" }, true),
      JSON.stringify(body),
    );
    return this.settle<T>(status, json);
  }

  /** The only call without the permanent token: it exchanges the one-time token. */
  async register(enrollToken: string, version: string): Promise<Identity> {
    const { status, json } = await this.send(
      `/functions/v1/${FUNCTIONS.register}`,
      this.headers({ "content-type": "application/json" }, false),
      JSON.stringify({ token: enrollToken, version }),
    );
    if (status >= 200 && status < 300 && isObject(json)) {
      const { token, agent_id, streamhub_id, org_id } = json;
      if (
        typeof token === "string" && typeof agent_id === "string" &&
        typeof streamhub_id === "string" && typeof org_id === "string"
      ) {
        return { token, agent_id, streamhub_id, org_id };
      }
    }
    if (isObject(json) && typeof json["error"] === "string") throw new ApiError(json["error"], status);
    if (status === 401 || status === 410 || status === 403) throw new ApiError("unauthorized", status);
    if (status === 429) throw new ApiError("rate_limited", status);
    throw new NetworkError(`http_${status}`);
  }

  heartbeat(body: HeartbeatRequest): Promise<HeartbeatResponse> {
    return this.rpc(RPC.heartbeat, body);
  }
  syncState(body: SyncStateRequest): Promise<SyncStateResponse> {
    return this.rpc(RPC.syncState, body);
  }
  reportLinks(samples: LinkSample[]): Promise<{ inserted: number }> {
    return this.rpc(RPC.reportLinks, { samples });
  }
  fetchCommands(max: number): Promise<{ commands: Command[] }> {
    return this.rpc(RPC.fetchCommands, { max });
  }
  completeCommand(body: CompleteCommandRequest): Promise<{ late: boolean }> {
    return this.rpc(RPC.completeCommand, body);
  }
  reportEvent(event: string, inputId: string | null, payload: Record<string, JsonValue>): Promise<unknown> {
    return this.rpc(RPC.reportEvent, { _event: event, _input: inputId, _payload: payload });
  }

  /** `agent-preview`: `thumb` replaces the stored thumbnail, `live` is broadcast while watched. */
  async preview(
    inputId: string,
    mode: "thumb" | "live",
    jpeg: Uint8Array,
    audioLevels?: { peak: number; decay: number }[],
  ): Promise<{ sent?: boolean }> {
    const extra: Record<string, string> = { "content-type": "image/jpeg" };
    if (mode === "live" && audioLevels) extra[PREVIEW_AUDIO_HEADER] = JSON.stringify(audioLevels);
    const query = `input_id=${encodeURIComponent(inputId)}&mode=${mode}`;
    const { status, json } = await this.send(
      `/functions/v1/${FUNCTIONS.preview}?${query}`,
      this.headers(extra, true),
      jpeg,
    );
    return this.settle(status, json);
  }
}
