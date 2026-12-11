/**
 * Acceptance list of "StreamPlus — Interfaccia dell'Agent v1", run against the real Supabase
 * project over HTTP, exactly as an Agent calls it: publishable key plus `x-agent-token`.
 *
 * It creates three throw-away organizations with fake StreamHubs (no accounts), and deletes them
 * at the end. It needs the service role key only to prepare and inspect that data, so it runs
 * only on request:
 *
 *   AGENT_ACCEPTANCE=1 bunx vitest run src/test/agent-acceptance.test.ts
 *
 * with SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY and SUPABASE_SERVICE_ROLE_KEY in the environment.
 * AGENT_PREVIEW_URL (default: the published Edge Function) is where `agent-preview` answers.
 *
 * The registration check needs two one-time tokens that only the database owner can create (no
 * API role may write `agent_enrollments`). Prepare them in the SQL editor, with the SHA-256 hex of
 * two random 64-character tokens, and pass the tokens and the organization:
 *
 *   with o as (insert into public.organizations (name) values ('zz-acceptance-enroll') returning id),
 *        h as (insert into public.streamhubs (org_id, name) select id, 'Acceptance enroll' from o returning id, org_id)
 *   insert into public.agent_enrollments (org_id, streamhub_id, token_hash, expires_at)
 *   select org_id, id, '<hash of the fresh token>', now() + interval '30 minutes' from h
 *   union all select org_id, id, '<hash of the expired token>', now() - interval '1 minute' from h
 *   returning org_id;
 *
 *   ACCEPTANCE_ENROLL_ORG=<org_id> ACCEPTANCE_ENROLL_FRESH=<token> ACCEPTANCE_ENROLL_EXPIRED=<token>
 *
 * Without them that one check is skipped. The organization is deleted with the others.
 * The run takes about four minutes: three checks wait for a full minute to pass.
 */
import { createClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  AGENT_RPC,
  AGENT_TOKEN_HEADER,
  WAKE_EVENT,
  type Command,
  type InputState,
} from "@/contracts/agent-contract";
import { sha256Hex } from "@/lib/agent-api.server";
import { CHANNEL, CONNECTION, RECORDER, seedInputs, simulateTick, type SimRow } from "@/lib/simulator";
import {
  applySimulatedTick,
  finishSimulatedCommand,
  removeSimulatedHub,
  startSimulatedHub,
  storeSimulatedPreviews,
  takeSimulatedCommands,
} from "@/lib/simulator.server";
import { parseInputState } from "@/contracts/agent-contract";

const URL_ = process.env["SUPABASE_URL"] ?? "";
const ANON = process.env["SUPABASE_PUBLISHABLE_KEY"] ?? "";
const SERVICE = process.env["SUPABASE_SERVICE_ROLE_KEY"] ?? "";
const enabled = process.env["AGENT_ACCEPTANCE"] === "1" && URL_ !== "" && ANON !== "" && SERVICE !== "";
const PREVIEW_URL = process.env["AGENT_PREVIEW_URL"] ?? `${URL_}/functions/v1/agent-preview`;

type Json = Record<string, unknown>;
const opaque = (key: string) => key.startsWith("sb_publishable_") || key.startsWith("sb_secret_");
const keyHeaders = (key: string): Record<string, string> => ({
  apikey: key,
  ...(opaque(key) ? {} : { Authorization: `Bearer ${key}` }),
});

/** One call as the Agent makes it. `token: null` sends no token at all. */
async function agent(
  token: string | null,
  fn: string,
  body: unknown = {},
  key = ANON,
  extra: Record<string, string> = {},
): Promise<Json> {
  const response = await fetch(`${URL_}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...keyHeaders(key),
      ...(token === null ? {} : { [AGENT_TOKEN_HEADER]: token }),
      ...extra,
    },
    body: JSON.stringify(body),
  });
  expect(response.status, `${fn} never answers with an HTTP error`).toBe(200);
  return (await response.json()) as Json;
}

const randomToken = () =>
  [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, "0")).join("");
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const admin = createClient<any>(URL_ || "http://localhost", SERVICE || "x", {
  auth: { persistSession: false, autoRefreshToken: false },
});
async function must<T = unknown>(
  query: PromiseLike<{ data: unknown; error: { message: string } | null }>,
): Promise<T> {
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return data as T;
}

const input = (uid: string, hub_index: number, live = false): InputState => ({
  uid,
  hub_index,
  display_name: `Acceptance ${uid}`,
  channel_status: live ? CHANNEL.running : CHANNEL.idle,
  connection_status: CONNECTION.connected,
  recorder_status: RECORDER.off,
  quality: "good",
  state: parseInputState({}),
});

/** Every call of the interface, for the checks that must hold on all of them. */
const everyCall = (token: string | null, inputId: string, commandId: string) => [
  ["agent_heartbeat", () => agent(token, AGENT_RPC.heartbeat, { agent_version: "acc", hub_status: "ok", hub_last_error: null, hub_info: null })],
  ["agent_sync_state", () => agent(token, AGENT_RPC.syncState, { poll_ok: true, full: false, inputs: [], outputs: [] })],
  ["agent_report_links", () => agent(token, AGENT_RPC.reportLinks, { samples: [] })],
  ["agent_fetch_commands", () => agent(token, AGENT_RPC.fetchCommands, { max: 1 })],
  ["agent_complete_command", () => agent(token, AGENT_RPC.completeCommand, { command_id: commandId, status: "done", result: null, error: null })],
  ["agent_report_event", () => agent(token, AGENT_RPC.reportEvent, { _event: "live.dropped", _input: inputId, _payload: {} })],
  ["agent_authorize_preview", () => agent(token, "agent_authorize_preview", { _input_id: inputId, _mode: "thumb" }, SERVICE)],
] as const;

describe.skipIf(!enabled)("Agent interface v1: acceptance on the real project", () => {
  const stamp = Date.now();
  const tok = { a: randomToken(), b: randomToken(), real: randomToken() };
  const enroll = {
    org: process.env["ACCEPTANCE_ENROLL_ORG"] ?? "",
    fresh: process.env["ACCEPTANCE_ENROLL_FRESH"] ?? "",
    expired: process.env["ACCEPTANCE_ENROLL_EXPIRED"] ?? "",
  };
  let enrollUsed = false;
  const canEnroll = enroll.org !== "" && enroll.fresh !== "" && enroll.expired !== "";
  const org = { a: "", b: "", sim: "" };
  const hub = { a: "", b: "", real: "" };
  const ids = { a: {} as Record<string, string>, b: {} as Record<string, string>, outA: {} as Record<string, string> };

  const newCommand = async (orgId: string, hubId: string, inputId: string | null, type = "live.start", params: Json = {}) =>
    (await must<{ id: string }>(
      admin.from("commands").insert({ org_id: orgId, streamhub_id: hubId, input_id: inputId, type, params }).select("id").single(),
    )).id;
  const commandRow = (id: string) =>
    must<Json>(admin.from("commands").select("*").eq("id", id).single());

  beforeAll(async () => {
    for (const name of ["a", "b", "sim"] as const) {
      org[name] = (await must<{ id: string }>(
        admin.from("organizations").insert({ name: `zz-acceptance-${name}-${stamp}` }).select("id").single(),
      )).id;
    }
    hub.a = await must<string>(admin.rpc("sim_create_hub", { _org: org.a, _token_hash: await sha256Hex(tok.a) }));
    hub.b = await must<string>(admin.rpc("sim_create_hub", { _org: org.b, _token_hash: await sha256Hex(tok.b) }));
    hub.real = (await must<{ id: string }>(
      admin.from("streamhubs").insert({ org_id: org.a, name: "Acceptance real" }).select("id").single(),
    )).id;
    await must(admin.from("agents").insert({ org_id: org.a, streamhub_id: hub.real, token_hash: await sha256Hex(tok.real) }));

    // Two fake StreamHubs of two organizations, filled through the interface itself.
    const a = await agent(tok.a, AGENT_RPC.syncState, {
      poll_ok: true,
      full: true,
      inputs: [input("a1", 1, true), input("a2", 2), input("a3", 3)],
      outputs: [
        { kind: "sdi", hub_key: "1", name: "SDI 1", status: 2, input_uid: "a1", lockstate: false },
        { kind: "ip", hub_key: "yt", name: "YouTube", status: 1, input_uid: null, mode: "RTMP" },
      ],
    });
    // "rate_limited" here: this address sent wrong tokens less than a minute ago (a previous run).
    expect(a["error"]).toBeUndefined();
    for (const row of a["inputs"] as { uid: string; id: string }[]) ids.a[row.uid] = row.id;
    for (const row of a["outputs"] as { kind: string; hub_key: string; id: string }[]) ids.outA[`${row.kind}/${row.hub_key}`] = row.id;
    const b = await agent(tok.b, AGENT_RPC.syncState, {
      poll_ok: true, full: true, inputs: [input("b1", 1, true), input("b2", 2)], outputs: [],
    });
    expect(b["ok"]).toBe(true);
    for (const row of b["inputs"] as { uid: string; id: string }[]) ids.b[row.uid] = row.id;
  }, 60_000);

  afterAll(async () => {
    await removeSimulatedHub(org.sim).catch(() => undefined);
    for (const id of [...Object.values(org), enrollUsed ? enroll.org : ""]) {
      if (id) await admin.from("organizations").delete().eq("id", id);
    }
  }, 60_000);

  it.skipIf(!canEnroll)("registration: the one-time token works once; a second use and an expired token are refused", async () => {
    const register = (token: string) =>
      fetch(`${URL_}/functions/v1/register-agent`, {
        method: "POST",
        headers: { "content-type": "application/json", ...keyHeaders(ANON) },
        body: JSON.stringify({ token, version: "acceptance" }),
      });
    enrollUsed = true;
    const first = await register(enroll.fresh);
    expect(first.status).toBe(200);
    const granted = (await first.json()) as { token: string };
    expect(granted.token).toMatch(/^[0-9a-f]{64}$/);
    const again = await register(enroll.fresh);
    expect(again.status).toBe(410);
    expect(((await again.json()) as Json)["error"]).toBe("token_used");
    const late = await register(enroll.expired);
    expect(late.status).toBe(410);
    expect(((await late.json()) as Json)["error"]).toBe("token_expired");

    // The permanent token is accepted, and a real StreamHub starts read-only with its wake channel.
    const beat = await agent(granted.token, AGENT_RPC.heartbeat, { agent_version: "acc", hub_status: "ok", hub_last_error: null, hub_info: null });
    expect(beat["ok"]).toBe(true);
    const config = beat["config"] as Json;
    expect(config["read_only"]).toBe(true);
    expect(config["wake_topic"]).toMatch(/^agent-wake:[0-9a-f]{32}$/);
    expect(config).toMatchObject({ poll_ms: 1000, command_poll_ms: 5000 });
  }, 30_000);

  it("an input that changes index keeps the same id", async () => {
    const moved = await agent(tok.a, AGENT_RPC.syncState, {
      poll_ok: true, full: true,
      inputs: [input("a1", 3, true), input("a2", 2), input("a3", 1)], outputs: [],
    });
    expect(moved["ok"]).toBe(true);
    const map = Object.fromEntries((moved["inputs"] as { uid: string; id: string }[]).map((row) => [row.uid, row.id]));
    expect(map).toEqual(ids.a);
    const row = await must<{ hub_index: number }>(admin.from("inputs").select("hub_index").eq("id", ids.a["a1"]).single());
    expect(row.hub_index).toBe(3);
  });

  it("a full snapshot without an input marks it free and never deletes it; the Registro still shows it", async () => {
    const logged = await newCommand(org.a, hub.a, ids.a["a2"] ?? null);
    const snapshot = await agent(tok.a, AGENT_RPC.syncState, {
      poll_ok: true, full: true, inputs: [input("a1", 3, true), input("a3", 1)], outputs: [],
    });
    expect(snapshot["ok"]).toBe(true);
    const row = await must<{ id: string; channel_status: number } | null>(
      admin.from("inputs").select("id, channel_status").eq("id", ids.a["a2"]).maybeSingle(),
    );
    expect(row).toEqual({ id: ids.a["a2"], channel_status: 0 });
    const command = await commandRow(logged);
    expect(command["input_id"]).toBe(ids.a["a2"]);
    expect(command["input_label"]).toBe("Acceptance a2");
    // A partial sync does not free anything.
    await agent(tok.a, AGENT_RPC.syncState, { poll_ok: true, full: false, inputs: [input("a2", 2)], outputs: [] });
    const back = await must<{ channel_status: number }>(admin.from("inputs").select("channel_status").eq("id", ids.a["a2"]).single());
    expect(back.channel_status).toBe(CHANNEL.idle);
  });

  it("sync refuses what is out of format and never touches custom_name", async () => {
    await must(admin.from("inputs").update({ custom_name: "Inviata" }).eq("id", ids.a["a3"]));
    const tooMany = Array.from({ length: 65 }, (_, index) => input(`x${index}`, index + 1));
    for (const body of [
      { poll_ok: true, full: false, inputs: tooMany, outputs: [] },
      { poll_ok: true, full: false, inputs: [{ hub_index: 1 }], outputs: [] },
      { poll_ok: true, full: false, inputs: [{ uid: "a1", hub_index: "1" }], outputs: [] },
      { poll_ok: true, full: false, inputs: [{ uid: "a1", hub_index: 1, quality: "ottima" }], outputs: [] },
      { poll_ok: "yes", full: false, inputs: [], outputs: [] },
      { full: false, inputs: [], outputs: [] },
    ]) {
      expect(await agent(tok.a, AGENT_RPC.syncState, body)).toEqual({ ok: false, error: "invalid_payload" });
    }
    await agent(tok.a, AGENT_RPC.syncState, { poll_ok: true, full: false, inputs: [{ ...input("a3", 1), custom_name: "Agent" }], outputs: [] });
    const row = await must<{ custom_name: string }>(admin.from("inputs").select("custom_name").eq("id", ids.a["a3"]).single());
    expect(row.custom_name).toBe("Inviata");
  });

  it("with the token of StreamHub A nothing of StreamHub B is read or written: forbidden", async () => {
    const foreign = await newCommand(org.b, hub.b, ids.b["b1"] ?? null);
    const ts = new Date().toISOString();
    expect(await agent(tok.a, AGENT_RPC.reportLinks, { samples: [{ input_id: ids.b["b1"], ts, link_name: "5G-1", rx_kbps: 1, rtt_ms: 1, loss_pct: 0 }] }))
      .toEqual({ ok: false, error: "forbidden" });
    expect(await agent(tok.a, AGENT_RPC.completeCommand, { command_id: foreign, status: "done", result: null, error: null }))
      .toEqual({ ok: false, error: "forbidden" });
    expect(await agent(tok.a, AGENT_RPC.reportEvent, { _event: "live.dropped", _input: ids.b["b1"], _payload: {} }))
      .toEqual({ ok: false, error: "forbidden" });
    expect(await agent(tok.a, "agent_authorize_preview", { _input_id: ids.b["b1"], _mode: "thumb" }, SERVICE))
      .toEqual({ ok: false, error: "forbidden" });
    expect(await agent(tok.a, "agent_commit_preview", { _input_id: ids.b["b1"], _mode: "thumb" }, SERVICE))
      .toEqual({ ok: false, error: "forbidden" });

    // A's fetch never takes B's command; A's sync with B's uid writes A's own row, not B's.
    const fetched = await agent(tok.a, AGENT_RPC.fetchCommands, { max: 50 });
    expect((fetched["commands"] as Command[]).map((command) => command.id)).not.toContain(foreign);
    expect((await commandRow(foreign))["status"]).toBe("queued");
    const before = await must<Json>(admin.from("inputs").select("*").eq("id", ids.b["b1"]).single());
    const sync = await agent(tok.a, AGENT_RPC.syncState, { poll_ok: true, full: false, inputs: [input("b1", 9)], outputs: [{ kind: "sdi", hub_key: "1", input_uid: "b2" }] });
    const own = (sync["inputs"] as { uid: string; id: string }[]).find((row) => row.uid === "b1");
    expect(own?.id).not.toBe(ids.b["b1"]);
    expect(await must<Json>(admin.from("inputs").select("*").eq("id", ids.b["b1"]).single())).toEqual(before);
    // An input uid of another StreamHub is unknown here: the output carries nothing.
    const output = await must<{ input_id: string | null }>(admin.from("outputs").select("input_id").eq("id", ids.outA["sdi/1"]).single());
    expect(output.input_id).toBeNull();
    // The answer of a sync lists only the Agent's own StreamHub.
    const listed = (sync["inputs"] as { id: string }[]).map((row) => row.id);
    expect(listed).not.toContain(ids.b["b1"]);
  }, 30_000);

  it("link samples: stored only for live inputs, refused when the time is off", async () => {
    const ts = new Date().toISOString();
    const sample = (input_id: string | undefined, at = ts) => ({ input_id, ts: at, link_name: "5G-1", rx_kbps: 2400, rtt_ms: 40, loss_pct: 0.5 });
    expect(await agent(tok.a, AGENT_RPC.reportLinks, { samples: [sample(ids.a["a1"]), sample(ids.a["a3"])] }))
      .toEqual({ ok: true, inserted: 1 });
    expect(await agent(tok.a, AGENT_RPC.reportLinks, { samples: [sample(ids.a["a1"], new Date(Date.now() - 120_000).toISOString())] }))
      .toEqual({ ok: false, error: "invalid_payload" });
    expect(await agent(tok.a, AGENT_RPC.reportLinks, { samples: Array.from({ length: 65 }, () => sample(ids.a["a1"])) }))
      .toEqual({ ok: false, error: "invalid_payload" });
  });

  it("two simultaneous fetches never receive the same command", async () => {
    const created = await Promise.all(Array.from({ length: 24 }, () => newCommand(org.a, hub.a, ids.a["a1"] ?? null)));
    const answers = await Promise.all(Array.from({ length: 6 }, () => agent(tok.a, AGENT_RPC.fetchCommands, { max: 10 })));
    const delivered = answers.flatMap((answer) => (answer["commands"] as Command[]).map((command) => command.id));
    expect(delivered.length).toBe(new Set(delivered).size);
    expect([...delivered].sort()).toEqual([...created].sort());
    const one = (answers.flatMap((answer) => answer["commands"] as Command[]))[0];
    expect(one).toMatchObject({ type: "live.start", params: {}, input: { id: ids.a["a1"], uid: "a1", hub_index: 3 } });
    expect(one && "output" in one).toBe(false);
    expect((await commandRow(created[0] ?? ""))["status"]).toBe("running");
  }, 30_000);

  it("a route command carries its output; an outcome is stored once and is idempotent", async () => {
    const route = await newCommand(org.a, hub.a, ids.a["a1"] ?? null, "route.sdi", { output_id: ids.outA["sdi/1"] });
    const taken = (await agent(tok.a, AGENT_RPC.fetchCommands, {}))["commands"] as Command[];
    const command = taken.find((item) => item.id === route);
    expect(command?.output).toEqual({ kind: "sdi", hub_key: "1", name: "SDI 1" });
    const result = { hub_status_code: 200, hub_response: { ok: true }, verified: true, duration_ms: 12 };
    expect(await agent(tok.a, AGENT_RPC.completeCommand, { command_id: route, status: "done", result, error: null }))
      .toEqual({ ok: true, late: false });
    expect(await agent(tok.a, AGENT_RPC.completeCommand, { command_id: route, status: "failed", result: null, error: "x" }))
      .toEqual({ ok: true, late: false });
    const row = await commandRow(route);
    expect(row).toMatchObject({ status: "done", result, error: null });
    // Never taken in charge.
    const queued = await newCommand(org.a, hub.a, ids.a["a1"] ?? null);
    expect(await agent(tok.a, AGENT_RPC.completeCommand, { command_id: queued, status: "done", result: null, error: null }))
      .toEqual({ ok: false, error: "invalid_state" });
    expect(await agent(tok.a, AGENT_RPC.completeCommand, { command_id: queued, status: "boh", result: null, error: null }))
      .toEqual({ ok: false, error: "invalid_payload" });
    await agent(tok.a, AGENT_RPC.fetchCommands, {});
  }, 30_000);

  it("an expired command is never delivered and reads expired", async () => {
    const stale = await newCommand(org.a, hub.a, ids.a["a1"] ?? null);
    await must(admin.from("commands").update({ expires_at: new Date(Date.now() - 1_000).toISOString() }).eq("id", stale));
    const taken = (await agent(tok.a, AGENT_RPC.fetchCommands, { max: 50 }))["commands"] as Command[];
    expect(taken.map((command) => command.id)).not.toContain(stale);
    expect((await commandRow(stale))["status"]).toBe("expired");
  });

  it("a command type outside the allowed list is never delivered", async () => {
    const odd = await newCommand(org.a, hub.a, ids.a["a1"] ?? null, "debug.reboot");
    const taken = (await agent(tok.a, AGENT_RPC.fetchCommands, { max: 50 }))["commands"] as Command[];
    expect(taken.map((command) => command.id)).not.toContain(odd);
    expect((await commandRow(odd))["status"]).toBe("queued");
  });

  it("read-only: a real StreamHub accepts and delivers no command until its firmware is approved", async () => {
    const refused = await admin.from("commands").insert({ org_id: org.a, streamhub_id: hub.real, type: "files.list" });
    expect(refused.error?.message).toBe("streamhub_read_only");
    const info = { version: "9.9.9-acceptance", isoVersion: "1", abusAPIVersion: "3.3.0", capabilities: { sdi: 4 } };
    const beat = await agent(tok.real, AGENT_RPC.heartbeat, { agent_version: "acc", hub_status: "ok", hub_last_error: null, hub_info: info });
    expect((beat["config"] as Json)["read_only"]).toBe(true);
    const stored = await must<Json>(admin.from("streamhubs").select("firmware_version, api_version, capabilities").eq("id", hub.real).single());
    expect(stored).toEqual({ firmware_version: "9.9.9-acceptance", api_version: "3.3.0", capabilities: { sdi: 4, isoVersion: "1" } });
    expect(await agent(tok.real, AGENT_RPC.fetchCommands, {})).toEqual({ ok: true, commands: [] });

    // What approve_streamhub_firmware does for an owner or admin.
    await must(admin.from("streamhubs").update({ firmware_approved: "9.9.9-acceptance" }).eq("id", hub.real));
    const after = await agent(tok.real, AGENT_RPC.heartbeat, { agent_version: "acc", hub_status: "unreachable", hub_last_error: "timeout", hub_info: null });
    expect((after["config"] as Json)["read_only"]).toBe(false);
    const accepted = await newCommand(org.a, hub.real, null, "files.list");
    const taken = (await agent(tok.real, AGENT_RPC.fetchCommands, {}))["commands"] as Command[];
    expect(taken).toEqual([expect.objectContaining({ id: accepted, type: "files.list", input: null })]);
    const seen = await must<Json>(admin.from("agents").select("hub_status, hub_last_error").eq("streamhub_id", hub.real).single());
    expect(seen).toEqual({ hub_status: "unreachable", hub_last_error: "timeout" });
    expect(await agent(tok.real, AGENT_RPC.heartbeat, { agent_version: "acc", hub_status: "rotto" }))
      .toEqual({ ok: false, error: "invalid_payload" });
  }, 30_000);

  it("the wake broadcast arrives on the Agent's channel when a command is inserted, with no data", async () => {
    const beat = await agent(tok.a, AGENT_RPC.heartbeat, { agent_version: "acc", hub_status: "ok", hub_last_error: null, hub_info: null });
    const topic = (beat["config"] as Json)["wake_topic"] as string;
    const client = createClient(URL_, ANON, { auth: { persistSession: false, autoRefreshToken: false } });
    const received: unknown[] = [];
    const channel = client.channel(topic).on("broadcast", { event: WAKE_EVENT }, (message) => received.push(message["payload"]));
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("wake channel did not join")), 15_000);
      channel.subscribe((status) => {
        if (status === "SUBSCRIBED") {
          clearTimeout(timer);
          resolve();
        }
      });
    });
    const sent = await newCommand(org.a, hub.a, ids.a["a1"] ?? null);
    for (let waited = 0; received.length === 0 && waited < 10_000; waited += 200) await sleep(200);
    await client.removeChannel(channel);
    // Realtime stamps each message with an id of its own; nothing of the command travels.
    expect(received).toHaveLength(1);
    const payload = (received[0] ?? {}) as Record<string, unknown>;
    expect(Object.keys(payload).filter((key) => key !== "id")).toEqual([]);
    expect(JSON.stringify(payload)).not.toContain(sent);
    expect(JSON.stringify(payload)).not.toContain(ids.a["a1"]);
    await agent(tok.a, AGENT_RPC.fetchCommands, { max: 50 });
  }, 40_000);

  it("events: the token is read from the header, and from _token only for compatibility", async () => {
    const header = await agent(tok.a, AGENT_RPC.reportEvent, { _event: "unit.disconnected", _input: ids.a["a1"], _payload: { resolved: true } });
    expect(header["ok"]).toBe(true);
    const legacy = await agent(null, AGENT_RPC.reportEvent, { _token: tok.a, _event: "unit.disconnected", _input: ids.a["a1"], _payload: { resolved: true } });
    expect(legacy["ok"]).toBe(true);
    expect(await agent(tok.a, AGENT_RPC.reportEvent, { _event: "agent.offline", _payload: {} })).toEqual({ ok: false, error: "invalid_event" });
  });

  it("test mode: the heartbeat stores dry_run and started_at, and the database refuses commands with agent_dry_run", async () => {
    const beat = (extra: Json) =>
      agent(tok.b, AGENT_RPC.heartbeat, { agent_version: "acc", hub_status: "ok", hub_last_error: null, hub_info: null, ...extra });
    const started = "2026-12-11T08:00:00.000Z";
    expect((await beat({ dry_run: true, started_at: started }))["ok"]).toBe(true);
    const stored = await must<Json>(admin.from("agents").select("dry_run, started_at").eq("streamhub_id", hub.b).single());
    expect(stored["dry_run"]).toBe(true);
    expect(new Date(String(stored["started_at"])).toISOString()).toBe(started);

    // Nothing stays queued: the command is refused when it is sent.
    const before = await must<unknown[]>(admin.from("commands").select("id").eq("streamhub_id", hub.b));
    const refused = await admin.from("commands").insert({ org_id: org.b, streamhub_id: hub.b, input_id: ids.b["b1"], type: "live.start" });
    expect(refused.error?.message).toBe("agent_dry_run");
    expect(await must<unknown[]>(admin.from("commands").select("id").eq("streamhub_id", hub.b))).toHaveLength(before.length);
    // A wrong type is refused and changes nothing; a heartbeat without the fields keeps them.
    expect(await beat({ dry_run: "yes" })).toEqual({ ok: false, error: "invalid_payload" });
    expect(await beat({ started_at: "not a date" })).toEqual({ ok: false, error: "invalid_payload" });
    expect(await beat({ started_at: 12 })).toEqual({ ok: false, error: "invalid_payload" });
    expect((await beat({}))["ok"]).toBe(true);
    expect((await must<Json>(admin.from("agents").select("dry_run").eq("streamhub_id", hub.b).single()))["dry_run"]).toBe(true);

    // Commands on: the same command is accepted.
    expect((await beat({ dry_run: false }))["ok"]).toBe(true);
    const accepted = await newCommand(org.b, hub.b, ids.b["b1"] ?? null);
    expect((await commandRow(accepted))["status"]).toBe("queued");
    await agent(tok.b, AGENT_RPC.fetchCommands, { max: 50 });
  });

  it("diagnostic events: stored without an alert, with no URL, query or key in them", async () => {
    const report = (event: string, payload: Json, inputId?: string) =>
      agent(tok.b, AGENT_RPC.reportEvent, { _event: event, _payload: payload, ...(inputId ? { _input: inputId } : {}) });
    const shape = { endpoint: "/inputs/{id}/live/info", field: "liveInfo.delay", expected: "number", got: "string" };
    const ok = await report("hub.unexpected_response", { ...shape, extra: "https://10.0.0.5/secret" });
    expect(ok).toMatchObject({ ok: true, alert_id: null });
    const row = await must<Json>(admin.from("agent_events").select("event, payload, input_id").eq("id", ok["event_id"]).single());
    // Only the four fields are kept (plus the StreamHub id the database adds).
    expect(row).toEqual({ event: "hub.unexpected_response", input_id: null, payload: { ...shape, streamhub_id: hub.b } });

    for (const bad of [
      { ...shape, endpoint: "/inputs?api_key=abc" },
      { ...shape, endpoint: "https://10.0.0.5/inputs" },
      { ...shape, field: "api_key" },
      { ...shape, endpoint: "/".padEnd(81, "x") },
      { ...shape, got: 12 },
      { endpoint: "/inputs" },
    ]) {
      expect(await report("hub.unexpected_response", bad), JSON.stringify(bad)).toEqual({ ok: false, error: "invalid_payload" });
    }

    const dropped = await report("agent.events_dropped", { count: 7, note: "x" });
    expect(dropped).toMatchObject({ ok: true, alert_id: null });
    const stored = await must<Json>(admin.from("agent_events").select("payload").eq("id", dropped["event_id"]).single());
    expect(stored["payload"]).toEqual({ count: 7, streamhub_id: hub.b });
    for (const bad of [{ count: "7" }, { count: 0 }, { count: 1.5 }, {}]) {
      expect(await report("agent.events_dropped", bad), JSON.stringify(bad)).toEqual({ ok: false, error: "invalid_payload" });
    }
    // Neither event concerns one input.
    expect(await report("agent.events_dropped", { count: 1 }, ids.b["b1"])).toEqual({ ok: false, error: "invalid_payload" });
    const alerts = await must<unknown[]>(
      admin.from("alerts").select("id").eq("org_id", org.b).in("event", ["hub.unexpected_response", "agent.events_dropped"]),
    );
    expect(alerts).toEqual([]);
  });

  it("a full snapshot without an output marks it not present, keeps its name and refuses commands to it", async () => {
    const outputs = [
      { kind: "sdi", hub_key: "1", name: "SDI 1", status: 2, input_uid: "a1", lockstate: false },
      { kind: "ip", hub_key: "yt", name: "YouTube", status: 1, input_uid: null, mode: "RTMP" },
    ];
    const inputs = [input("a1", 3, true), input("a2", 2), input("a3", 1)];
    const outputRow = () =>
      must<{ id: string; name: string; present: boolean; input_id: string | null } | null>(
        admin.from("outputs").select("id, name, present, input_id").eq("id", ids.outA["sdi/1"]).maybeSingle(),
      );
    await agent(tok.a, AGENT_RPC.syncState, { poll_ok: true, full: true, inputs, outputs });
    expect(await outputRow()).toEqual({ id: ids.outA["sdi/1"], name: "SDI 1", present: true, input_id: ids.a["a1"] });
    const logged = await newCommand(org.a, hub.a, ids.a["a1"] ?? null, "route.sdi", { output_id: ids.outA["sdi/1"] });
    await agent(tok.a, AGENT_RPC.fetchCommands, { max: 50 });

    // A partial sync that leaves the output out changes nothing.
    await agent(tok.a, AGENT_RPC.syncState, { poll_ok: true, full: false, inputs: [], outputs: [outputs[1]] });
    expect((await outputRow())?.present).toBe(true);

    // A full one marks it: the row stays with its name, it carries no input any more.
    const snapshot = await agent(tok.a, AGENT_RPC.syncState, { poll_ok: true, full: true, inputs, outputs: [outputs[1]] });
    expect(snapshot["ok"]).toBe(true);
    expect((snapshot["outputs"] as { id: string }[]).map((row) => row.id)).toContain(ids.outA["sdi/1"]);
    expect(await outputRow()).toEqual({ id: ids.outA["sdi/1"], name: "SDI 1", present: false, input_id: null });
    expect((await commandRow(logged))["params"]).toEqual({ output_id: ids.outA["sdi/1"] });
    const other = await must<{ present: boolean }>(admin.from("outputs").select("present").eq("id", ids.outA["ip/yt"]).single());
    expect(other.present).toBe(true);

    // No command goes to an output that is not there.
    const refused = await admin.from("commands")
      .insert({ org_id: org.a, streamhub_id: hub.a, input_id: ids.a["a1"], type: "route.sdi", params: { output_id: ids.outA["sdi/1"] } })
      .select("id");
    expect(refused.error?.message).toBe("output_not_present");

    // It comes back with the same id as soon as the Agent reports it again, even in a partial sync.
    await agent(tok.a, AGENT_RPC.syncState, { poll_ok: true, full: false, inputs: [], outputs: [outputs[0]] });
    expect(await outputRow()).toEqual({ id: ids.outA["sdi/1"], name: "SDI 1", present: true, input_id: ids.a["a1"] });
  }, 40_000);

  it("x-agent-ip counts wrong tokens per Agent address, and only from the service role key", async () => {
    const stampIp = (n: number) => `198.51.100.${(stamp % 200) + n}`;
    const blocked = { "x-agent-ip": stampIp(1) };
    const authorize = (token: string, extra: Record<string, string>, key = SERVICE) =>
      key === SERVICE
        ? agent(token, "agent_authorize_preview", { _input_id: ids.a["a1"], _mode: "live" }, SERVICE, extra)
        : agent(token, AGENT_RPC.fetchCommands, {}, key, extra);
    for (let attempt = 1; attempt <= 10; attempt += 1) {
      expect(await authorize(randomToken(), blocked), `attempt ${attempt}`).toEqual({ ok: false, error: "unauthorized" });
    }
    // That address is blocked, even with a good token...
    expect(await authorize(tok.a, blocked)).toEqual({ ok: false, error: "rate_limited" });
    // ...the previews of an Agent at another address are not.
    expect((await authorize(tok.a, { "x-agent-ip": stampIp(2) }))["ok"]).toBe(true);
    // Sent by anybody else the header counts for nothing: the caller cannot pass for the blocked address...
    expect((await authorize(tok.a, blocked, ANON))["ok"]).toBe(true);
    // ...nor move its own wrong tokens onto somebody else's address.
    const victim = { "x-agent-ip": stampIp(3) };
    expect(await authorize(randomToken(), victim, ANON)).toEqual({ ok: false, error: "unauthorized" });
    const failures = await must<unknown[]>(admin.from("agent_auth_failures").select("ip").eq("ip", stampIp(3)));
    expect(failures).toEqual([]);
  }, 40_000);

  it("a live preview reaches whoever is watching and never grows realtime.messages", async () => {
    const inputId = ids.a["a1"] ?? "";
    const topic = `preview:${inputId}`;
    const viewer = await must<{ id: string }[]>(admin.from("profiles").select("id").limit(1));
    expect(viewer.length, "one existing account is needed to hold the watch session").toBe(1);
    await must(admin.from("watch_sessions").upsert({ input_id: inputId, user_id: viewer[0]?.id }));
    const stored = () => must<number>(admin.rpc("realtime_message_count", { _topic: topic }));
    const before = await stored();

    const client = createClient(URL_, SERVICE, { auth: { persistSession: false, autoRefreshToken: false } });
    const received: { jpeg_base64?: string; audio_levels?: unknown }[] = [];
    const channel = client
      .channel(topic, { config: { private: true } })
      .on("broadcast", { event: "frame" }, (message) => received.push(message["payload"]));
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("preview channel did not join")), 15_000);
      channel.subscribe((status) => {
        if (status === "SUBSCRIBED") {
          clearTimeout(timer);
          resolve();
        }
      });
    });

    const frame = new Uint8Array(140 * 1024);
    frame.set([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00]);
    frame.set([0xff, 0xd9], frame.length - 2);
    const FRAMES = 5;
    for (let sent = 0; sent < FRAMES; sent += 1) {
      await must(admin.from("watch_sessions").upsert({ input_id: inputId, user_id: viewer[0]?.id }));
      const response = await fetch(`${PREVIEW_URL}?input_id=${inputId}&mode=live`, {
        method: "POST",
        headers: {
          "content-type": "image/jpeg",
          "x-audio-levels": JSON.stringify([{ peak: -12, decay: -20 }]),
          [AGENT_TOKEN_HEADER]: tok.a,
          ...keyHeaders(ANON),
        },
        body: frame as unknown as BodyInit,
      });
      expect(await response.json(), `frame ${sent + 1}`).toEqual({ ok: true, sent: true });
      await sleep(1_100);
    }
    for (let waited = 0; received.length < FRAMES && waited < 10_000; waited += 200) await sleep(200);
    await client.removeChannel(channel);
    await admin.from("watch_sessions").delete().eq("input_id", inputId);

    expect(received).toHaveLength(FRAMES);
    expect(received[0]?.jpeg_base64?.length).toBe(Math.ceil(frame.length / 3) * 4);
    expect(received[0]?.audio_levels).toEqual([{ peak: -12, decay: -20 }]);
    // Five frames of about 190 KB went out: not one row was written for them.
    expect(await stored()).toBe(before);
    // The database refuses to carry a live frame at all.
    expect(await agent(tok.a, "agent_commit_preview", { _input_id: inputId, _mode: "live", _frame: { jpeg_base64: "x" } }, SERVICE))
      .toEqual({ ok: false, error: "invalid_payload" });
  }, 60_000);

  it("agent-preview refuses a non-JPEG and a file over 150 KB; live on an unwatched input sends nothing", async () => {
    const jpeg = (size: number) => {
      const bytes = new Uint8Array(size);
      bytes.set([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00]);
      bytes.set([0xff, 0xd9], size - 2);
      return bytes;
    };
    const post = (mode: string, body: Uint8Array, type = "image/jpeg", token = tok.a, inputId = ids.a["a1"]) =>
      fetch(`${PREVIEW_URL}?input_id=${inputId}&mode=${mode}`, {
        method: "POST",
        headers: { "content-type": type, [AGENT_TOKEN_HEADER]: token, ...keyHeaders(ANON) },
        body: body as unknown as BodyInit,
      });
    const png = await post("thumb", new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), "image/png");
    expect(png.status).toBe(415);
    expect(await png.json()).toEqual({ ok: false, error: "invalid_payload" });
    const disguised = await post("thumb", new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    expect(disguised.status).toBe(415);
    const big = await post("thumb", jpeg(150 * 1024 + 1));
    expect(big.status).toBe(413);
    expect(await big.json()).toEqual({ ok: false, error: "invalid_payload" });

    const live = await post("live", jpeg(2_000));
    expect(live.status).toBe(200);
    expect(await live.json()).toEqual({ ok: true, sent: false });

    const thumb = await post("thumb", jpeg(2_000));
    expect(await thumb.json()).toEqual({ ok: true, sent: true });
    const row = await must<{ preview_updated_at: string | null }>(admin.from("inputs").select("preview_updated_at").eq("id", ids.a["a1"]).single());
    expect(row.preview_updated_at).not.toBeNull();
    const file = await admin.storage.from("previews").download(`${org.a}/${ids.a["a1"]}.jpg`);
    expect(file.data?.size).toBe(2_000);
    // One thumbnail every 5 seconds per input.
    const again = await post("thumb", jpeg(2_000));
    expect(again.status).toBe(429);
    expect(await again.json()).toEqual({ ok: false, error: "rate_limited" });
    // Another StreamHub's input, and a wrong token.
    const foreign = await post("thumb", jpeg(2_000), "image/jpeg", tok.a, ids.b["b1"]);
    expect(foreign.status).toBe(403);
    expect(await foreign.json()).toEqual({ ok: false, error: "forbidden" });
    await admin.storage.from("previews").remove([`${org.a}/${ids.a["a1"]}.jpg`]);
  }, 40_000);

  it("the simulator uses the same functions with a token of its own: no direct write to the tables", async () => {
    // The functions that used to write the fake state directly are gone.
    for (const name of ["sim_apply_tick", "sim_complete_command", "sim_fail_command", "sim_late_result", "sim_report_hub", "sim_send_preview", "sim_start_command", "sim_touch_previews"]) {
      const gone = await admin.rpc(name, {});
      expect(gone.error?.code, name).toBe("PGRST202");
    }
    const simHub = await startSimulatedHub(org.sim);
    const rows = await must<Json[]>(admin.from("inputs").select("*").eq("streamhub_id", simHub).order("hub_index"));
    expect(rows).toHaveLength(8);
    const outputs = await must<Json[]>(admin.from("outputs").select("id, kind, hub_key, input_id, lockstate").eq("streamhub_id", simHub));
    expect(outputs).toHaveLength(8);
    const agentRow = await must<Json>(admin.from("agents").select("token_hash, last_seen_at, last_poll_at, hub_status").eq("streamhub_id", simHub).single());
    expect(agentRow["token_hash"]).toMatch(/^[0-9a-f]{64}$/);
    expect(agentRow["hub_status"]).toBe("ok");
    expect(agentRow["last_poll_at"]).not.toBeNull();

    const seeded = seedInputs();
    const simRows = rows.map((row) => ({ ...(row as unknown as SimRow), state: parseInputState(row["state"]) }));
    expect(simRows.map((row) => row.uid)).toEqual(seeded.map((item) => item.uid));
    const plan = simulateTick(simRows, new Map(), { now: Date.now(), rand: () => 0.5 });
    expect(await applySimulatedTick(org.sim, { beat: true, updates: plan.updates, samples: plan.samples })).toEqual({ running: true, inputs: 8 });
    const samples = await must<Json[]>(admin.from("link_samples").select("input_id").in("input_id", rows.map((row) => row["id"] as string)));
    expect(samples.length).toBeGreaterThan(0);

    // A command: taken with agent_fetch_commands, its effect reported with agent_sync_state, then its outcome.
    const target = rows.find((row) => row["connection_status"] === CONNECTION.connected && row["channel_status"] === CHANNEL.idle);
    const record = await newCommand(org.sim, simHub, target?.["id"] as string, "record.streamhub_start");
    const free = outputs.find((output) => output["kind"] === "sdi" && output["input_id"] === null && output["lockstate"] === false);
    const route = await newCommand(org.sim, simHub, target?.["id"] as string, "route.sdi", { output_id: free?.["id"] });
    const taken = await takeSimulatedCommands(org.sim);
    expect(taken.map((command) => command.id).sort()).toEqual([record, route].sort());
    for (const command of taken) expect(await finishSimulatedCommand(org.sim, command, null)).toBe("done");
    expect((await commandRow(record))["status"]).toBe("done");
    const recording = await must<{ recorder_status: number }>(admin.from("inputs").select("recorder_status").eq("id", target?.["id"]).single());
    expect(recording.recorder_status).toBe(RECORDER.running);
    const routed = await must<{ input_id: string | null }>(admin.from("outputs").select("input_id").eq("id", free?.["id"]).single());
    expect(routed.input_id).toBe(target?.["id"]);

    // While StreamHub does not answer, a taken command fails with the Agent's error code.
    const failing = await newCommand(org.sim, simHub, target?.["id"] as string, "live.start");
    const [failed] = await takeSimulatedCommands(org.sim);
    expect(failed?.id).toBe(failing);
    if (failed) expect(await finishSimulatedCommand(org.sim, failed, "unreachable")).toBe("failed");
    expect(await commandRow(failing)).toMatchObject({ status: "failed", error: "hub_unreachable" });

    // A thumbnail, the way agent-preview stores it.
    const tiny = btoa(String.fromCharCode(0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 0xff, 0xd9));
    expect(await storeSimulatedPreviews(org.sim, [{ inputId: target?.["id"] as string, jpeg: tiny }])).toBe(1);
    expect(await removeSimulatedHub(org.sim)).toBe(true);
  }, 90_000);

  it("an outcome sent after the 60-second check goes to late_result and never replaces failed", async () => {
    const slow = await newCommand(org.a, hub.a, ids.a["a1"] ?? null);
    const taken = (await agent(tok.a, AGENT_RPC.fetchCommands, { max: 50 }))["commands"] as Command[];
    expect(taken.map((command) => command.id)).toContain(slow);
    await must(admin.from("commands").update({ started_at: new Date(Date.now() - 61_000).toISOString() }).eq("id", slow));
    // The database's own one-minute check closes it.
    let row = await commandRow(slow);
    for (let waited = 0; row["status"] === "running" && waited < 80_000; waited += 2_000) {
      await sleep(2_000);
      row = await commandRow(slow);
    }
    expect(row).toMatchObject({ status: "failed", error: "agent_no_result" });
    const result = { hub_status_code: 200, hub_response: { ok: true }, verified: true, duration_ms: 70_000 };
    expect(await agent(tok.a, AGENT_RPC.completeCommand, { command_id: slow, status: "done", result, error: null }))
      .toEqual({ ok: true, late: true });
    const late = await commandRow(slow);
    expect(late).toMatchObject({ status: "failed", error: "agent_no_result", late_result: { status: "done", result } });
    expect(late["late_at"]).not.toBeNull();
    expect(await agent(tok.a, AGENT_RPC.completeCommand, { command_id: slow, status: "failed", result: null, error: "again" }))
      .toEqual({ ok: true, late: true });
    expect(await commandRow(slow)).toEqual(late);
  }, 120_000);

  it("delivery receipt: normal, timeout and late writes cannot erase or replace the receiving Agent", async () => {
    const id = await newCommand(org.a, hub.a, ids.a["a1"] ?? null);
    await agent(tok.a, AGENT_RPC.fetchCommands, { max: 50 });
    const receipt = ((await commandRow(id))["result"] as Json)["_agent_id"];
    expect(typeof receipt).toBe("string");
    const different = crypto.randomUUID();
    // Direct writes may neither omit nor change the receipt, even as the service role.
    for (const result of [null, { _agent_id: different }]) {
      const rejected = await admin.from("commands").update({ result }).eq("id", id);
      expect(rejected.error?.message).toBe("command_immutable");
      expect(((await commandRow(id))["result"] as Json)["_agent_id"]).toBe(receipt);
    }
    const done = await agent(tok.a, AGENT_RPC.completeCommand, { command_id: id, status: "done", error: null,
      result: { hub_status_code: 200, hub_response: {}, verified: false, duration_ms: 10, _agent_id: different } });
    expect(done).toEqual({ ok: true, late: false });
    expect(((await commandRow(id))["result"] as Json)["_agent_id"]).toBe(receipt);
    const empty = await newCommand(org.a, hub.a, ids.a["a1"] ?? null);
    await agent(tok.a, AGENT_RPC.fetchCommands, { max: 50 });
    expect(await agent(tok.a, AGENT_RPC.completeCommand, { command_id: empty, status: "done", result: null, error: null }))
      .toEqual({ ok: true, late: false });
    expect(((await commandRow(empty))["result"] as Json)["_agent_id"]).toBe(receipt);
    const timeout = await newCommand(org.a, hub.a, ids.a["a1"] ?? null);
    await agent(tok.a, AGENT_RPC.fetchCommands, { max: 50 });
    expect(await agent(tok.a, AGENT_RPC.completeCommand, { command_id: timeout, status: "failed", result: null, error: "hub_timeout" }))
      .toEqual({ ok: true, late: false });
    expect(((await commandRow(timeout))["result"] as Json)["_agent_id"]).toBe(receipt);
    for (const result of [null, { _agent_id: different }]) {
      const rejected = await admin.from("commands").update({ result }).eq("id", timeout);
      expect(rejected.error?.message).toBe("command_immutable");
    }
    const late = await agent(tok.a, AGENT_RPC.completeCommand, { command_id: timeout, status: "done", error: null,
      result: { hub_status_code: 200, hub_response: {}, verified: true, duration_ms: 45_100, _agent_id: different } });
    expect(late).toEqual({ ok: true, late: true });
    const saved = await commandRow(timeout);
    expect((saved["result"] as Json)["_agent_id"]).toBe(receipt);
    expect(((saved["late_result"] as Json)["result"] as Json)["_agent_id"]).toBe(receipt);
    expect(saved).toMatchObject({ status: "failed", error: "hub_timeout" });
  });

  it("late timeout: only verified execution within five minutes is saved, with timeout preserved", async () => {
    const id = await newCommand(org.a, hub.a, ids.a["a1"] ?? null);
    await agent(tok.a, AGENT_RPC.fetchCommands, { max: 50 });
    expect(await agent(tok.a, AGENT_RPC.completeCommand, { command_id: id, status: "failed", result: null, error: "hub_timeout" }))
      .toEqual({ ok: true, late: false });
    const timedOut = await commandRow(id);
    const result = { hub_status_code: 200, hub_response: { applied: true }, verified: true, duration_ms: 45_100 };
    expect(await agent(tok.a, AGENT_RPC.completeCommand, { command_id: id, status: "done", result: { ...result, verified: false }, error: null }))
      .toEqual({ ok: false, error: "invalid_payload" });
    expect((await commandRow(id))["late_at"]).toBeNull();
    // A command just inside the five-minute window is still accepted.
    await must(admin.from("commands").update({ expires_at: new Date(Date.now() - 295_000).toISOString() }).eq("id", id));
    expect(await agent(tok.a, AGENT_RPC.completeCommand, { command_id: id, status: "done", result, error: null }))
      .toEqual({ ok: true, late: true });
    const late = await commandRow(id);
    expect(late).toMatchObject({ status: "failed", error: "hub_timeout", result: timedOut["result"],
      finished_at: timedOut["finished_at"], late_result: { status: "done", result } });
    expect(late["late_at"]).not.toBeNull();
    const again = await agent(tok.a, AGENT_RPC.completeCommand, { command_id: id, status: "done", result: { ...result, duration_ms: 46_000 }, error: null });
    expect(again).toEqual({ ok: true, late: true });
    expect(await commandRow(id)).toEqual(late);
  });

  it("late timeout: beyond five minutes is refused without changing the timeout", async () => {
    const id = await newCommand(org.a, hub.a, ids.a["a1"] ?? null);
    await agent(tok.a, AGENT_RPC.fetchCommands, { max: 50 });
    await agent(tok.a, AGENT_RPC.completeCommand, { command_id: id, status: "failed", result: null, error: "hub_timeout" });
    await must(admin.from("commands").update({ expires_at: new Date(Date.now() - 301_000).toISOString() }).eq("id", id));
    const before = await commandRow(id);
    expect(await agent(tok.a, AGENT_RPC.completeCommand, { command_id: id, status: "done", error: null,
      result: { hub_status_code: 200, hub_response: {}, verified: true, duration_ms: 45_100 } }))
      .toEqual({ ok: false, error: "command_expired" });
    expect(await commandRow(id)).toEqual(before);
  });

  it("late timeout: a replacement Agent on the same StreamHub cannot complete its predecessor's command", async () => {
    const organization = (await must<{ id: string }>(admin.from("organizations").insert({ name: `zz-acceptance-late-${stamp}` }).select("id").single())).id;
    try {
      const originalToken = randomToken();
      const replacementToken = randomToken();
      const streamhub = await must<string>(admin.rpc("sim_create_hub", { _org: organization, _token_hash: await sha256Hex(originalToken) }));
      const snapshot = await agent(originalToken, AGENT_RPC.syncState, { poll_ok: true, full: true, inputs: [input("late-unit", 1)], outputs: [] });
      const rows = snapshot["inputs"] as { id: string }[];
      const id = await newCommand(organization, streamhub, rows[0]?.id ?? null);
      await agent(originalToken, AGENT_RPC.fetchCommands, { max: 50 });
      await agent(originalToken, AGENT_RPC.completeCommand, { command_id: id, status: "failed", result: null, error: "hub_timeout" });
      const before = await commandRow(id);
      await must(admin.from("agents").delete().eq("streamhub_id", streamhub));
      await must(admin.from("agents").insert({ org_id: organization, streamhub_id: streamhub, token_hash: await sha256Hex(replacementToken) }));
      expect(await agent(replacementToken, AGENT_RPC.completeCommand, { command_id: id, status: "done", error: null,
        result: { hub_status_code: 200, hub_response: {}, verified: true, duration_ms: 45_100 } }))
        .toEqual({ ok: false, error: "forbidden" });
      expect(await commandRow(id)).toEqual(before);
    } finally {
      await must(admin.from("organizations").delete().eq("id", organization));
    }
  });

  it("with the organization suspended every call answers org_suspended", async () => {
    const pending = await newCommand(org.b, hub.b, ids.b["b1"] ?? null);
    await must(admin.from("organizations").update({ delete_after: new Date(Date.now() + 30 * 86_400_000).toISOString() }).eq("id", org.b));
    for (const [name, call] of everyCall(tok.b, ids.b["b1"] ?? "", pending)) {
      expect(await call(), name).toEqual({ ok: false, error: "org_suspended" });
    }
    expect((await commandRow(pending))["status"]).toBe("queued");
  }, 30_000);

  it("no call works without x-agent-token", async () => {
    for (const [name, call] of everyCall(null, ids.a["a1"] ?? "", crypto.randomUUID())) {
      expect(await call(), name).toEqual({ ok: false, error: "unauthorized" });
    }
    // Seven failed attempts from this address: let the minute pass before the next check.
    await sleep(61_000);
  }, 90_000);

  it("no call works with a revoked token", async () => {
    await must(admin.from("agents").update({ revoked_at: new Date().toISOString() }).eq("streamhub_id", hub.real));
    for (const [name, call] of everyCall(tok.real, ids.a["a1"] ?? "", crypto.randomUUID())) {
      expect(await call(), name).toEqual({ ok: false, error: "unauthorized" });
    }
    await sleep(61_000);
  }, 90_000);

  it("eleven attempts with a wrong token in a minute from one address: the eleventh is rate_limited", async () => {
    for (let attempt = 1; attempt <= 10; attempt += 1) {
      expect(await agent(randomToken(), AGENT_RPC.heartbeat, { hub_status: "ok" }), `attempt ${attempt}`)
        .toEqual({ ok: false, error: "unauthorized" });
    }
    expect(await agent(randomToken(), AGENT_RPC.heartbeat, { hub_status: "ok" })).toEqual({ ok: false, error: "rate_limited" });
    // Nothing is compared any more from that address: not even a good token.
    expect(await agent(tok.a, AGENT_RPC.fetchCommands, {})).toEqual({ ok: false, error: "rate_limited" });
  }, 60_000);
});
