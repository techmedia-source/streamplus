import http from "node:http";
import type { AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";

/**
 * A fake of the StreamPlus server side that checks every call against "StreamPlus — Interfaccia
 * dell'Agent v1": names, parameters, headers and sizes. Anything outside the document is written
 * in `violations`, which every test expects to be empty.
 */
export const PUBLIC_KEY = "sb_publishable_TESTkey0123456789";
export const PERMANENT_TOKEN = "perm-4f6a1c9e8b7d2a3f5c6e7d8091a2b3c4d5e6f708192a3b4c";

export interface Call {
  name: string;
  body: Record<string, unknown>;
  headers: http.IncomingHttpHeaders;
  at: number;
}

export interface PreviewCall {
  inputId: string;
  mode: string;
  bytes: number;
  jpeg: boolean;
  audio: string | undefined;
}

type Row = Record<string, unknown>;
const isObject = (value: unknown): value is Row => value !== null && typeof value === "object" && !Array.isArray(value);
const isInt = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value);
const optional = (value: unknown, type: "string" | "number" | "boolean") => value === undefined || value === null || typeof value === type;

const DOCUMENT_EVENTS = ["live.dropped", "unit.disconnected", "loss.high", "output.error"];
const PROPOSED_EVENTS = ["hub.unexpected_response", "agent.events_dropped"];
const INPUT_KEYS = [
  "uid", "hub_index", "hardware_id", "display_name", "channel_status", "connection_status", "recorder_status",
  "product", "firmware", "lat", "lon", "message", "mission_id", "quality", "state",
];
const OUTPUT_KEYS = ["kind", "hub_key", "name", "status", "input_uid", "lockstate", "mode", "message"];

export class FakeStreamPlus {
  key = PUBLIC_KEY;
  token = PERMANENT_TOKEN;
  enroll = new Map<string, "valid" | "used">();
  revoked = false;
  suspended = false;
  readOnly = false;
  /** The two proposed events are admitted only once the server is updated. */
  acceptProposedEvents = false;
  pollMs = 100;
  commandPollMs = 150;
  wakeTopic = "agent-wake:0123456789abcdef0123456789abcdef";
  watched: string[] = [];
  queue: Row[] = [];
  calls: Call[] = [];
  previews: PreviewCall[] = [];
  violations: string[] = [];
  inputIds = new Map<string, string>();
  outputIds = new Map<string, string>();
  lastInputs = new Map<string, Row>();
  port = 0;
  private server: http.Server | null = null;

  get url(): string {
    return `http://127.0.0.1:${this.port}`;
  }
  named(name: string): Call[] {
    return this.calls.filter((call) => call.name === name);
  }
  get completed(): Row[] {
    return this.named("agent_complete_command").map((call) => call.body);
  }
  get events(): Row[] {
    return this.named("agent_report_event").map((call) => call.body);
  }

  async start(): Promise<void> {
    this.server = http.createServer((request, response) => void this.handle(request, response));
    await new Promise<void>((resolve) => this.server?.listen(this.port, "127.0.0.1", resolve));
    this.port = (this.server.address() as AddressInfo).port;
  }
  async stop(): Promise<void> {
    const server = this.server;
    this.server = null;
    if (!server) return;
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  private bad(name: string, what: string): void {
    this.violations.push(`${name}: ${what}`);
  }

  private async handle(request: http.IncomingMessage, response: http.ServerResponse): Promise<void> {
    const url = new URL(request.url ?? "/", this.url);
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    const raw = Buffer.concat(chunks);
    const send = (status: number, body: unknown) => {
      response.writeHead(status, { "content-type": "application/json" });
      response.end(JSON.stringify(body));
    };
    const name = url.pathname.split("/").pop() ?? "";
    if (request.method !== "POST") this.bad(name, `metodo ${request.method}`);
    if (request.headers["apikey"] !== this.key) return send(401, { message: "Invalid API key" });
    if (request.headers["authorization"] !== undefined) this.bad(name, "authorization inviata con una chiave pubblica opaca");

    if (url.pathname === "/functions/v1/register-agent") {
      const body = JSON.parse(raw.toString("utf8")) as Row;
      this.calls.push({ name, body, headers: request.headers, at: Date.now() });
      if (Object.keys(body).sort().join() !== "token,version") this.bad(name, `campi ${Object.keys(body).join()}`);
      if (request.headers["x-agent-token"] !== undefined) this.bad(name, "x-agent-token alla registrazione");
      const state = this.enroll.get(String(body["token"]));
      if (!state) return send(401, { error: "unauthorized" });
      if (state === "used") return send(410, { error: "token_used" });
      this.enroll.set(String(body["token"]), "used");
      return send(200, { token: this.token, agent_id: randomUUID(), streamhub_id: randomUUID(), org_id: randomUUID() });
    }

    const authorized = request.headers["x-agent-token"] === this.token && !this.revoked;

    if (url.pathname === "/functions/v1/agent-preview") {
      const mode = url.searchParams.get("mode") ?? "";
      const inputId = url.searchParams.get("input_id") ?? "";
      if (!["thumb", "live"].includes(mode)) this.bad(name, `mode ${mode}`);
      if (request.headers["content-type"] !== "image/jpeg") this.bad(name, `content-type ${request.headers["content-type"]}`);
      const audio = request.headers["x-audio-levels"] as string | undefined;
      if (audio !== undefined) {
        if (mode !== "live") this.bad(name, "x-audio-levels con mode=thumb");
        const levels = JSON.parse(audio) as unknown;
        if (!Array.isArray(levels) || levels.some((level) => !isObject(level) || typeof level["peak"] !== "number" || typeof level["decay"] !== "number")) {
          this.bad(name, "x-audio-levels non è [{peak, decay}]");
        }
      }
      if (!authorized) return send(401, { ok: false, error: "unauthorized" });
      if (this.suspended) return send(403, { ok: false, error: "org_suspended" });
      const jpeg = raw.length > 3 && raw[0] === 0xff && raw[1] === 0xd8 && raw[2] === 0xff;
      this.previews.push({ inputId, mode, bytes: raw.length, jpeg, audio });
      if (!jpeg) return send(415, { ok: false, error: "invalid_payload" });
      if (raw.length > 150 * 1024) return send(413, { ok: false, error: "invalid_payload" });
      if (![...this.inputIds.values()].includes(inputId)) return send(403, { ok: false, error: "forbidden" });
      return send(200, { ok: true, sent: mode === "live" ? this.watched.includes(inputId) : true });
    }

    if (!url.pathname.startsWith("/rest/v1/rpc/")) {
      this.bad(name, `indirizzo sconosciuto ${url.pathname}`);
      return send(404, {});
    }
    if (request.headers["content-type"] !== "application/json") this.bad(name, "content-type");
    if (typeof request.headers["x-agent-token"] !== "string") this.bad(name, "x-agent-token assente");
    const body = JSON.parse(raw.toString("utf8")) as Row;
    this.calls.push({ name, body, headers: request.headers, at: Date.now() });
    if ("_token" in body) this.bad(name, "token nel corpo invece che nell'intestazione");
    if (!authorized) return send(200, { ok: false, error: "unauthorized" });
    if (this.suspended) return send(200, { ok: false, error: "org_suspended" });
    const keys = (allowed: string[], required: string[], row: Row = body, where = "") => {
      for (const key of Object.keys(row)) if (!allowed.includes(key)) this.bad(name, `campo fuori dal documento ${where}${key}`);
      for (const key of required) if (!(key in row)) this.bad(name, `campo mancante ${where}${key}`);
    };

    switch (name) {
      case "agent_heartbeat": {
        keys(["agent_version", "hub_status", "hub_last_error", "hub_info", "dry_run", "started_at"], ["agent_version", "hub_status", "hub_last_error", "hub_info"]);
        if (raw.length > 16 * 1024) this.bad(name, "oltre 16 KB");
        if (typeof body["agent_version"] !== "string") this.bad(name, "agent_version");
        if (!["ok", "unreachable", "auth_error"].includes(String(body["hub_status"]))) this.bad(name, "hub_status");
        if (!optional(body["hub_last_error"], "string")) this.bad(name, "hub_last_error");
        if (body["hub_info"] !== null) {
          if (!isObject(body["hub_info"])) this.bad(name, "hub_info");
          else keys(["version", "isoVersion", "abusAPIVersion", "capabilities"], [], body["hub_info"], "hub_info.");
        }
        if (!optional(body["dry_run"], "boolean")) this.bad(name, "dry_run");
        if (body["started_at"] !== undefined && Number.isNaN(Date.parse(String(body["started_at"])))) this.bad(name, "started_at");
        return send(200, {
          ok: true,
          server_time: new Date().toISOString(),
          watched_inputs: this.watched,
          config: {
            poll_ms: this.pollMs,
            command_poll_ms: this.commandPollMs,
            wake_topic: this.wakeTopic,
            quality: { residual_loss_warn_pct: 0.1, residual_loss_bad_pct: 1, link_loss_warn_pct: 1, link_loss_bad_pct: 5, link_rtt_warn_ms: 150, link_rtt_bad_ms: 400 },
            read_only: this.readOnly,
          },
        });
      }
      case "agent_sync_state": {
        keys(["poll_ok", "full", "inputs", "outputs"], ["poll_ok", "full", "inputs", "outputs"]);
        if (raw.length > 256 * 1024) this.bad(name, "oltre 256 KB");
        if (typeof body["poll_ok"] !== "boolean" || typeof body["full"] !== "boolean") this.bad(name, "poll_ok / full");
        const inputs = Array.isArray(body["inputs"]) ? (body["inputs"] as Row[]) : [];
        const outputs = Array.isArray(body["outputs"]) ? (body["outputs"] as Row[]) : [];
        if (!Array.isArray(body["inputs"]) || !Array.isArray(body["outputs"])) this.bad(name, "inputs / outputs");
        if (inputs.length > 64 || outputs.length > 64) return send(200, { ok: false, error: "invalid_payload" });
        for (const input of inputs) {
          keys(INPUT_KEYS, ["uid", "hub_index"], input, "inputs[].");
          if (typeof input["uid"] !== "string" || !isInt(input["hub_index"]) || (input["hub_index"] as number) < 1) this.bad(name, "uid / hub_index");
          if ("custom_name" in input) this.bad(name, "custom_name non si tocca mai");
          for (const [field, max] of [["channel_status", 3], ["connection_status", 3], ["recorder_status", 4]] as const) {
            const value = input[field];
            if (value !== undefined && (!isInt(value) || value < 0 || value > max)) this.bad(name, field);
          }
          if (![undefined, null, "good", "warn", "bad"].includes(input["quality"] as never)) this.bad(name, "quality");
          for (const field of ["lat", "lon"]) if (!optional(input[field], "number")) this.bad(name, field);
          if (input["state"] !== undefined && !isObject(input["state"])) this.bad(name, "state");
          if (!this.inputIds.has(input["uid"] as string)) this.inputIds.set(input["uid"] as string, randomUUID());
          this.lastInputs.set(input["uid"] as string, input);
        }
        for (const output of outputs) {
          keys(OUTPUT_KEYS, ["kind", "hub_key"], output, "outputs[].");
          if (!["sdi", "ndi", "ip"].includes(String(output["kind"])) || typeof output["hub_key"] !== "string") this.bad(name, "kind / hub_key");
          if (!optional(output["input_uid"], "string") || !optional(output["lockstate"], "boolean")) this.bad(name, "input_uid / lockstate");
          const key = `${String(output["kind"])}:${String(output["hub_key"])}`;
          if (!this.outputIds.has(key)) this.outputIds.set(key, randomUUID());
        }
        return send(200, {
          ok: true,
          inputs: inputs.map((input) => ({ uid: input["uid"], id: this.inputIds.get(input["uid"] as string) })),
          outputs: outputs.map((output) => ({
            kind: output["kind"],
            hub_key: output["hub_key"],
            id: this.outputIds.get(`${String(output["kind"])}:${String(output["hub_key"])}`),
          })),
        });
      }
      case "agent_report_links": {
        keys(["samples"], ["samples"]);
        const samples = Array.isArray(body["samples"]) ? (body["samples"] as Row[]) : [];
        if (samples.length > 64) this.bad(name, "oltre 64 campioni");
        for (const sample of samples) {
          keys(["input_id", "ts", "link_name", "rx_kbps", "rtt_ms", "loss_pct"], ["input_id", "ts", "link_name", "rx_kbps", "rtt_ms", "loss_pct"], sample, "samples[].");
          if (![...this.inputIds.values()].includes(String(sample["input_id"]))) this.bad(name, "input_id di un altro StreamHub");
          if (Math.abs(Date.parse(String(sample["ts"])) - Date.now()) > 60_000) this.bad(name, "ts fuori dai 60 s");
          if (!isInt(sample["rx_kbps"]) || !isInt(sample["rtt_ms"]) || typeof sample["loss_pct"] !== "number") this.bad(name, "tipi dei campioni");
        }
        return send(200, { ok: true, inserted: samples.length });
      }
      case "agent_fetch_commands": {
        keys(["max"], []);
        if (body["max"] !== undefined && !isInt(body["max"])) this.bad(name, "max");
        if (this.readOnly) return send(200, { ok: true, commands: [] });
        const commands = this.queue.splice(0, isInt(body["max"]) ? body["max"] : 10);
        return send(200, { ok: true, commands });
      }
      case "agent_complete_command": {
        keys(["command_id", "status", "result", "error"], ["command_id", "status", "result", "error"]);
        if (raw.length > 32 * 1024) this.bad(name, "oltre 32 KB");
        if (!["done", "failed"].includes(String(body["status"]))) this.bad(name, "status");
        if (!optional(body["error"], "string")) this.bad(name, "error");
        const result = body["result"];
        if (result !== null) {
          if (!isObject(result)) this.bad(name, "result");
          else {
            keys(["hub_status_code", "hub_response", "verified", "duration_ms"], ["hub_status_code", "hub_response", "verified", "duration_ms"], result, "result.");
            if (!isInt(result["hub_status_code"]) || typeof result["verified"] !== "boolean" || !isInt(result["duration_ms"])) this.bad(name, "tipi di result");
          }
        }
        return send(200, { ok: true, late: false });
      }
      case "agent_report_event": {
        keys(["_event", "_input", "_payload"], ["_event"]);
        if (raw.length > 8 * 1024) this.bad(name, "oltre 8 KB");
        const event = String(body["_event"]);
        if (!isObject(body["_payload"])) this.bad(name, "_payload");
        if (DOCUMENT_EVENTS.includes(event) || (this.acceptProposedEvents && PROPOSED_EVENTS.includes(event))) {
          return send(200, { ok: true, event_id: randomUUID(), alert_id: null, resolved: 0 });
        }
        if (!PROPOSED_EVENTS.includes(event)) this.bad(name, `evento fuori dal documento ${event}`);
        return send(200, { ok: false, error: "invalid_event" });
      }
      default:
        this.bad(name, "funzione fuori dal documento");
        return send(404, {});
    }
  }
}
