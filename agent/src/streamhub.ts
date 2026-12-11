import http from "node:http";
import https from "node:https";
import tls from "node:tls";
import { timingSafeEqual } from "node:crypto";
import type { Duplex } from "node:stream";

import type { HubConfig } from "./config.js";
import type { HubInfo, JsonValue, LinkStatistic, LiveInfo, StreamStats, StreamStatsEntry } from "./contract.js";
import { STREAM_STATS_GROUPS } from "./contract.js";
import { Reader, ShapeError, type IssueSink } from "./shapes.js";

/**
 * Every StreamHub endpoint the Agent uses (REST API 3.3.0). `mutating` endpoints change something
 * on StreamHub or on the unit: with STREAMPLUS_DRY_RUN=1 the client refuses them before any
 * connection is opened.
 */
export const ENDPOINTS = {
  main: { method: "GET", path: "/", mutating: false },
  config: { method: "GET", path: "/config", mutating: false },
  inputs: { method: "GET", path: "/inputs", mutating: false },
  outputs: { method: "GET", path: "/outputs", mutating: false },
  liveInfo: { method: "GET", path: "/inputs/{id}/live/info", mutating: false },
  linkStats: { method: "GET", path: "/inputs/{id}/linkStats", mutating: false },
  streamStats: { method: "GET", path: "/inputs/{id}/streamStats", mutating: false },
  preview: { method: "GET", path: "/inputs/{id}/preview", mutating: false },
  files: { method: "GET", path: "/inputs/{id}/files", mutating: false },
  filesPath: { method: "GET", path: "/inputs/{id}/files/{filePath}", mutating: false },
  liveAction: { method: "GET", path: "/inputs/{id}/live/{action}", mutating: true },
  liveLatency: { method: "POST", path: "/inputs/{id}/live/latency", mutating: true },
  liveBitrate: { method: "POST", path: "/inputs/{id}/live/bitrate", mutating: true },
  record: { method: "GET", path: "/inputs/{id}/record/{action}", mutating: true },
  hubRecord: { method: "GET", path: "/inputs/{id}/streamhubRecord/{action}", mutating: true },
  playStream: { method: "GET", path: "/inputs/{id}/playStream/{output}/{action}", mutating: true },
  playIPStream: { method: "GET", path: "/inputs/{id}/playIPStream/{output}/{action}", mutating: true },
  forwardStart: { method: "GET", path: "/inputs/{id}/forward/start/{filePath}", mutating: true },
  forwardStop: { method: "GET", path: "/inputs/{id}/forward/stop", mutating: true },
} as const satisfies Record<string, { method: "GET" | "POST"; path: string; mutating: boolean }>;
export type EndpointName = keyof typeof ENDPOINTS;

export type HubErrorKind = "unreachable" | "timeout" | "auth" | "http" | "dry_run";

/** Never carries a URL: only the generic path of the endpoint. */
export class HubError extends Error {
  constructor(
    readonly kind: HubErrorKind,
    readonly endpoint: string,
    detail: string,
    readonly status = 0,
    readonly body: JsonValue = null,
  ) {
    super(`${endpoint}: ${detail}`);
    this.name = "HubError";
  }
}

export interface HubInput {
  /** Position in the list from 1: the `{id}` of the API. */
  index: number;
  uid: string;
  name: string | null;
  channelStatus: number;
  connectionStatus: number;
  recorderStatus: number;
  displayName: string | null;
  hardwareIdentifier: string | null;
  product: string | null;
  firmwareName: string | null;
  latitude: number | null;
  longitude: number | null;
  message: string | null;
  missionId: string | null;
}

export interface HubOutput {
  kind: "sdi" | "ndi" | "ip";
  /** Position in its group from 1: the `{output}` of playStream for physical outputs. */
  position: number;
  uid: string;
  name: string | null;
  status: number;
  /** `input` and `inputIdentifier` as StreamHub gives them. */
  inputRefs: string[];
  lockstate: boolean;
  mode: string | null;
  message: string | null;
}

export interface HubPreview {
  jpeg: Uint8Array;
  audioLevels: { peak: number; decay: number }[];
}

export interface ActionResult {
  status: number;
  body: JsonValue;
}

const LIVE_TEXT = ["videoBitrateMode", "resolution", "audioChannelMode", "liveProfileID", "videoInput", "videoFrequency"] as const;
const LIVE_NUMBERS = ["delay", "videoCappedBitrate", "videoMinBitrate", "videoMaxBitrate", "liveMinLatency", "liveMaxLatency"] as const;
const LINK_NUMBERS = [
  "rx_bitrate", "tx_bitrate", "rtt", "owdR", "rx_percent_lost", "rx_lost_nb_packets", "tx_percent_lost",
  "tx_lost_nb_packets", "recv_packets", "recv_bytes", "send_packets", "send_bytes",
] as const;
const STREAM_NUMBERS = [
  "rx_bitrate", "rx_fec_bitrate", "rx_fec_corrected", "rx_fec_corr_percent", "rx_packets", "rx_bytes",
  "rx_drop_packets", "rx_lost_packets", "rx_retrans_packets", "tx_bitrate", "tx_packets", "tx_bytes",
  "tx_drop_packets", "tx_lost_packets", "tx_retrans_packets",
] as const;
const CAPABILITY_NUMBERS = ["nbChannel", "nbOutput", "NDIOutput", "NDIInput", "WebRTCInput", "allowedIpOutputs", "allowedEncoders"] as const;
const CAPABILITY_FLAGS = ["enabled4K", "enabledAES", "isDocker"] as const;
const CAPABILITY_TEXT = ["product", "brand"] as const;

class Semaphore {
  private waiting: (() => void)[] = [];
  private free: number;
  constructor(size: number) {
    this.free = size;
  }
  async acquire(): Promise<() => void> {
    if (this.free > 0) this.free -= 1;
    else await new Promise<void>((resolve) => this.waiting.push(resolve));
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const next = this.waiting.shift();
      if (next) next();
      else this.free += 1;
    };
  }
}

/**
 * HTTPS with a self-signed certificate: accepted only when its SHA-256 equals
 * STREAMHUB_TLS_FINGERPRINT. The check runs after the TLS handshake and before the socket is
 * handed to the request, so not one byte of the request (it carries `api_key`) reaches a server
 * with another certificate. TLS verification is never switched off in general.
 */
class PinnedAgent extends https.Agent {
  constructor(private readonly fingerprint: string, options: https.AgentOptions) {
    super(options);
  }

  override createConnection(
    options: http.ClientRequestArgs,
    callback?: (error: Error | null, stream: Duplex) => void,
  ): Duplex | null | undefined {
    const socket = tls.connect({
      host: options.host ?? undefined,
      port: Number(options.port),
      servername: undefined,
      // This connection only: the certificate is checked by fingerprint just below.
      rejectUnauthorized: false,
    });
    const done = callback ?? (() => undefined);
    let settled = false;
    socket.once("secureConnect", () => {
      const seen = (socket.getPeerCertificate().fingerprint256 ?? "").replace(/:/g, "").toLowerCase();
      const a = Buffer.from(seen, "utf8");
      const b = Buffer.from(this.fingerprint, "utf8");
      settled = true;
      if (a.length !== b.length || !timingSafeEqual(a, b)) {
        const error = Object.assign(new Error("certificate fingerprint mismatch"), { code: "CERT_FINGERPRINT_MISMATCH" });
        socket.destroy();
        done(error, socket);
        return;
      }
      done(null, socket);
    });
    socket.once("error", (error) => {
      if (settled) return;
      settled = true;
      done(error, socket);
    });
    return undefined;
  }
}

export interface StreamHubOptions {
  dryRun: boolean;
  onIssue: IssueSink;
  /** Per request. */
  timeoutMs?: number;
  /** Towards the same StreamHub. */
  maxConcurrent?: number;
}

const MAX_RESPONSE_BYTES = 8 * 1024 * 1024;

const fill = (template: string, values: Record<string, string | number>): string =>
  template.replace(/\{(\w+)\}/g, (_, key: string) =>
    key === "filePath"
      ? String(values[key]).split("/").filter(Boolean).map(encodeURIComponent).join("/")
      : encodeURIComponent(String(values[key])),
  );

export class StreamHubClient {
  private readonly slots: Semaphore;
  private readonly agent: http.Agent;
  private readonly timeoutMs: number;

  constructor(private readonly hub: HubConfig, private readonly options: StreamHubOptions) {
    const max = options.maxConcurrent ?? 4;
    this.slots = new Semaphore(max);
    this.timeoutMs = options.timeoutMs ?? 3_000;
    const agentOptions = { keepAlive: true, maxSockets: max };
    this.agent =
      hub.protocol === "http"
        ? new http.Agent(agentOptions)
        : hub.fingerprint
          ? new PinnedAgent(hub.fingerprint, agentOptions)
          : new https.Agent(agentOptions);
  }

  close(): void {
    this.agent.destroy();
  }

  private async call(
    name: EndpointName,
    values: Record<string, string | number> = {},
    body?: unknown,
  ): Promise<{ status: number; json: unknown; endpoint: string }> {
    const endpoint = ENDPOINTS[name];
    if (endpoint.mutating && this.options.dryRun) {
      throw new HubError("dry_run", endpoint.path, "modalità prova: nessuna modifica su StreamHub");
    }
    const release = await this.slots.acquire();
    try {
      const { status, text } = await this.raw(endpoint.method, endpoint.path, fill(endpoint.path, values), body);
      if (status === 401) throw new HubError("auth", endpoint.path, "401: api key rifiutata", 401);
      let json: unknown = null;
      if (text.trim() !== "") {
        try {
          json = JSON.parse(text) as unknown;
        } catch {
          if (status >= 200 && status < 300) throw new ShapeError(endpoint.path, "(root)", "JSON", "text");
        }
      }
      return { status, json, endpoint: endpoint.path };
    } finally {
      release();
    }
  }

  private raw(method: string, template: string, path: string, body?: unknown): Promise<{ status: number; text: string }> {
    return new Promise((resolve, reject) => {
      const payload = body === undefined ? null : Buffer.from(JSON.stringify(body), "utf8");
      const transport = this.hub.protocol === "http" ? http : https;
      const request = transport.request(
        {
          host: this.hub.host,
          port: this.hub.port,
          method,
          path: `${path}?api_key=${encodeURIComponent(this.hub.apiKey)}`,
          agent: this.agent,
          headers: payload
            ? { accept: "application/json", "content-type": "application/json", "content-length": payload.length }
            : { accept: "application/json" },
        },
        (response) => {
          const chunks: Buffer[] = [];
          let size = 0;
          response.on("data", (chunk: Buffer) => {
            size += chunk.length;
            if (size > MAX_RESPONSE_BYTES) {
              request.destroy(Object.assign(new Error("response too large"), { code: "ERESPONSETOOLARGE" }));
              return;
            }
            chunks.push(chunk);
          });
          response.on("end", () => {
            clearTimeout(timer);
            resolve({ status: response.statusCode ?? 0, text: Buffer.concat(chunks).toString("utf8") });
          });
          response.on("error", (error) => fail(error));
        },
      );
      let timedOut = false;
      const fail = (error: Error) => {
        clearTimeout(timer);
        const code = (error as NodeJS.ErrnoException).code ?? error.name;
        reject(
          timedOut
            ? new HubError("timeout", template, `nessuna risposta in ${this.timeoutMs} ms`)
            : new HubError("unreachable", template, `connessione non riuscita (${code})`),
        );
      };
      const timer = setTimeout(() => {
        timedOut = true;
        request.destroy(new Error("timeout"));
      }, this.timeoutMs);
      request.on("error", fail);
      if (payload) request.write(payload);
      request.end();
    });
  }

  /** A read: 404 ("Input not found / offline") is null, any other failure an error. */
  private async read(name: EndpointName, values: Record<string, string | number> = {}): Promise<Reader | null> {
    const { status, json, endpoint } = await this.call(name, values);
    if (status === 404) return null;
    if (status < 200 || status >= 300) throw new HubError("http", endpoint, `risposta ${status}`, status);
    return Reader.root(endpoint, json, this.options.onIssue);
  }

  private async act(name: EndpointName, values: Record<string, string | number>, body?: unknown): Promise<ActionResult> {
    const { status, json, endpoint } = await this.call(name, values, body);
    const result = { status, body: (json ?? null) as JsonValue };
    if (status < 200 || status >= 300) throw new HubError("http", endpoint, `risposta ${status}`, status, result.body);
    return result;
  }

  /** GET /: version, isoVersion, abusAPIVersion and the capabilities the app shows. */
  async main(): Promise<HubInfo> {
    const root = await this.read("main");
    if (!root) throw new HubError("http", ENDPOINTS.main.path, "risposta 404", 404);
    const capabilities: Record<string, JsonValue> = {};
    for (const key of CAPABILITY_NUMBERS) {
      const value = root.optInt(key);
      if (value !== null) capabilities[key] = value;
    }
    for (const key of CAPABILITY_FLAGS) {
      const value = root.optBool(key);
      if (value !== null) capabilities[key] = value;
    }
    for (const key of CAPABILITY_TEXT) {
      const value = root.optString(key);
      if (value !== null) capabilities[key] = value;
    }
    const info: HubInfo = { version: root.reqString("version"), capabilities };
    const iso = root.optString("isoVersion");
    if (iso) info.isoVersion = iso;
    const abus = root.optString("abusAPIVersion");
    if (abus) info.abusAPIVersion = abus;
    return info;
  }

  /** GET /config: only that StreamHub answers this key; no field is read or kept. */
  async configCheck(): Promise<void> {
    const { status, endpoint } = await this.call("config");
    if (status < 200 || status >= 300) throw new HubError("http", endpoint, `risposta ${status}`, status);
  }

  async inputs(): Promise<HubInput[]> {
    const root = await this.read("inputs");
    if (!root) throw new HubError("http", ENDPOINTS.inputs.path, "risposta 404", 404);
    return root.reqArray("channels").map((row, position) => ({
      index: position + 1,
      uid: row.reqString("uid"),
      name: row.optString("name"),
      channelStatus: row.reqInt("channelStatus"),
      connectionStatus: row.reqInt("connectionStatus"),
      recorderStatus: row.reqInt("recorderStatus"),
      displayName: row.optString("displayName"),
      hardwareIdentifier: row.optString("hardwareIdentifier"),
      product: row.optString("product"),
      firmwareName: row.optString("firmwareName"),
      latitude: row.optCoordinate("latitude"),
      longitude: row.optCoordinate("longitude"),
      message: row.optString("message"),
      missionId: row.optString("missionId"),
    }));
  }

  async outputs(): Promise<HubOutput[]> {
    const root = await this.read("outputs");
    if (!root) throw new HubError("http", ENDPOINTS.outputs.path, "risposta 404", 404);
    const group = (key: string, kind: HubOutput["kind"]): HubOutput[] =>
      root.optArray(key).map((row, position) => ({
        kind,
        position: position + 1,
        uid: row.reqString("uid"),
        name: row.optString("name"),
        status: row.reqInt("status"),
        inputRefs: [row.optString("input"), row.optString("inputIdentifier")].filter(
          (value): value is string => typeof value === "string" && value !== "",
        ),
        lockstate: row.optBool("lockstate") ?? false,
        mode: kind === "ip" ? row.optString("mode") : null,
        message: row.optString("message"),
      }));
    return [...group("output", "sdi"), ...group("NDIOutput", "ndi"), ...group("IPoutput", "ip")];
  }

  async liveInfo(index: number): Promise<LiveInfo | null> {
    const root = await this.read("liveInfo", { id: index });
    if (!root) return null;
    const row = root.reqObject("liveInfo");
    const info: LiveInfo = {};
    for (const key of LIVE_TEXT) {
      const value = row.optString(key);
      if (value !== null) info[key] = value;
    }
    for (const key of LIVE_NUMBERS) {
      const value = row.optNumber(key);
      if (value !== null) info[key] = value;
    }
    return info;
  }

  async linkStats(index: number): Promise<LinkStatistic[] | null> {
    const root = await this.read("linkStats", { id: index });
    if (!root) return null;
    return root.reqArray("links_stats").map((row) => {
      const link = { name: row.reqString("name") } as LinkStatistic;
      const itf = row.optString("itf_name");
      if (itf !== null) link.itf_name = itf;
      for (const key of LINK_NUMBERS) link[key] = row.optNumber(key) ?? 0;
      return link;
    });
  }

  async streamStats(index: number): Promise<StreamStats | null> {
    const root = await this.read("streamStats", { id: index });
    if (!root) return null;
    const stats: StreamStats = {};
    for (const group of STREAM_STATS_GROUPS) {
      const rows = root.optArray(group);
      if (rows.length === 0) continue;
      stats[group] = rows.map((row) => {
        const entry: StreamStatsEntry = { name: row.optString("name") ?? "" };
        for (const key of STREAM_NUMBERS) entry[key] = row.optNumber(key) ?? 0;
        return entry;
      });
    }
    return stats;
  }

  /** GET /inputs/{id}/preview: `thumbnail` (base64 JPEG) and `audioLevels`. */
  async preview(index: number): Promise<HubPreview | null> {
    const root = await this.read("preview", { id: index });
    if (!root) return null;
    const text = root.reqString("thumbnail").replace(/^data:image\/[a-z]+;base64,/i, "");
    const audioLevels = root.optArray("audioLevels").flatMap((row) => {
      const peak = row.optNumber("peak");
      const decay = row.optNumber("decay");
      return peak === null || decay === null ? [] : [{ peak, decay }];
    });
    return { jpeg: new Uint8Array(Buffer.from(text, "base64")), audioLevels };
  }

  /** GET /inputs/{id}/files or /files/{filePath}: the answer as StreamHub gives it. */
  async files(index: number, filePath: string | null): Promise<ActionResult> {
    const call = filePath ? await this.call("filesPath", { id: index, filePath }) : await this.call("files", { id: index });
    const result = { status: call.status, body: (call.json ?? null) as JsonValue };
    if (call.status < 200 || call.status >= 300) {
      throw new HubError("http", call.endpoint, `risposta ${call.status}`, call.status, result.body);
    }
    return result;
  }

  liveAction(index: number, action: "start" | "stop" | "eject"): Promise<ActionResult> {
    return this.act("liveAction", { id: index, action });
  }
  setLatency(index: number, value: number): Promise<ActionResult> {
    return this.act("liveLatency", { id: index }, { value });
  }
  setBitrate(index: number, value: number): Promise<ActionResult> {
    return this.act("liveBitrate", { id: index }, { value });
  }
  record(index: number, action: "start" | "stop"): Promise<ActionResult> {
    return this.act("record", { id: index, action });
  }
  hubRecord(index: number, action: "start" | "stop"): Promise<ActionResult> {
    return this.act("hubRecord", { id: index, action });
  }
  /** `output`: number of the physical output, from 1. */
  playStream(index: number, output: number, action: "enable" | "disable"): Promise<ActionResult> {
    return this.act("playStream", { id: index, output, action });
  }
  /** `output`: name of the IP output. */
  playIPStream(index: number, output: string, action: "enable" | "disable"): Promise<ActionResult> {
    return this.act("playIPStream", { id: index, output, action });
  }
  forwardStart(index: number, filePath: string): Promise<ActionResult> {
    return this.act("forwardStart", { id: index, filePath });
  }
  forwardStop(index: number): Promise<ActionResult> {
    return this.act("forwardStop", { id: index });
  }
}
