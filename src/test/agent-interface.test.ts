import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import {
  AGENT_ENV,
  AGENT_ERRORS,
  AGENT_LIMITS,
  AGENT_RPC,
  AGENT_TOKEN_HEADER,
  EMPTY_INPUT_STATE,
  isAgentCommandType,
  parseInputState,
  PREVIEW_MAX_BYTES,
} from "@/contracts/agent-contract";
import { hubReadOnly } from "@/lib/agent-install";
import { DEFAULT_QUALITY_THRESHOLDS, inputQuality, qualityReason } from "@/lib/quality";
import {
  applyEffectToState,
  seedInputs,
  seedOutputStates,
  SIM_BEAT_MS,
  SIM_COMMAND_ERRORS,
  SIM_TICK_MS,
  simOutputStatus,
  simulateTick,
  toInputState,
  type SimRow,
} from "@/lib/simulator";

describe("Agent interface v1: names of the contract", () => {
  it("keeps the function names, the token header and the error codes of the document", () => {
    expect(AGENT_TOKEN_HEADER).toBe("x-agent-token");
    expect(AGENT_RPC).toEqual({
      heartbeat: "agent_heartbeat",
      syncState: "agent_sync_state",
      reportLinks: "agent_report_links",
      fetchCommands: "agent_fetch_commands",
      completeCommand: "agent_complete_command",
      reportEvent: "agent_report_event",
    });
    for (const code of [
      "unauthorized",
      "org_suspended",
      "rate_limited",
      "forbidden",
      "invalid_payload",
      "invalid_state",
    ] as const) {
      expect(AGENT_ERRORS).toContain(code);
    }
  });

  it("keeps the starting limits of the document", () => {
    expect(AGENT_LIMITS.agent_heartbeat).toEqual({ perMinute: 30, maxBytes: 16 * 1024 });
    expect(AGENT_LIMITS.agent_sync_state).toEqual({
      perMinute: 120,
      maxBytes: 256 * 1024,
      maxInputs: 64,
      maxOutputs: 64,
    });
    expect(AGENT_LIMITS.agent_report_links).toEqual({ perMinute: 30, maxSamples: 64 });
    expect(AGENT_LIMITS.agent_fetch_commands.perMinute).toBe(240);
    expect(AGENT_LIMITS.agent_complete_command).toEqual({ perMinute: 120, maxBytes: 32 * 1024 });
    expect(AGENT_LIMITS.agent_report_event).toEqual({ perMinute: 120, maxBytes: 8 * 1024 });
    expect(PREVIEW_MAX_BYTES).toBe(150 * 1024);
  });

  it("lists the TLS fingerprint among the container variables", () => {
    expect(AGENT_ENV.hubTlsFingerprint).toBe("STREAMHUB_TLS_FINGERPRINT");
  });

  it("hands an Agent only the allowed command types: route.ndi stays out", () => {
    for (const type of [
      "live.start",
      "live.set_bitrate",
      "record.streamhub_start",
      "mojo.start",
      "forward.start",
      "route.sdi",
      "route.ip",
      "files.list",
    ]) {
      expect(isAgentCommandType(type)).toBe(true);
    }
    for (const type of ["route.ndi", "org.deletion_requested", "distribute.start", "files.delete", ""]) {
      expect(isAgentCommandType(type)).toBe(false);
    }
  });
});

describe("inputs.state: what the Agent adds", () => {
  it("reads the active links and the reason of the grade, and tolerates their absence", () => {
    const parsed = parseInputState({
      agent: { quality: "warn", links_active: 2, quality_reason: "links_lost" },
    });
    expect(parsed.agent.links_active).toBe(2);
    expect(parsed.agent.quality_reason).toBe("links_lost");
    expect(parseInputState({ agent: { quality_reason: "boh" } }).agent.quality_reason).toBeNull();
    expect(EMPTY_INPUT_STATE.agent.links_active).toBeNull();
  });

  it("gives a reason exactly when the grade is not good", () => {
    const cases = [
      { residualLossPct: 0, activeLinks: 3, linksAtStart: 3 },
      { residualLossPct: 0, activeLinks: 0, linksAtStart: 3 },
      { residualLossPct: 2, activeLinks: 3, linksAtStart: 3 },
      { residualLossPct: 0.2, activeLinks: 3, linksAtStart: 3 },
      { residualLossPct: 0, activeLinks: 1, linksAtStart: 4 },
      { residualLossPct: 0, activeLinks: 3, linksAtStart: 4 },
      { residualLossPct: 0, activeLinks: 1, linksAtStart: null },
    ];
    expect(cases.map((health) => qualityReason(health, DEFAULT_QUALITY_THRESHOLDS))).toEqual([
      null,
      "no_links",
      "residual_loss",
      "residual_loss",
      "links_lost",
      "links_lost",
      null,
    ]);
    for (const health of cases) {
      expect(qualityReason(health) === null).toBe(inputQuality(health) === "good");
    }
  });
});

describe("Read-only StreamHub", () => {
  it("is read-only until the firmware it reports is the approved one; never when simulated", () => {
    const hub = { is_simulated: false, firmware_version: "3.9.1", firmware_approved: null };
    expect(hubReadOnly(hub)).toBe(true);
    expect(hubReadOnly({ ...hub, firmware_approved: "3.9.1" })).toBe(false);
    // A new firmware asks again.
    expect(hubReadOnly({ ...hub, firmware_version: "3.10.0", firmware_approved: "3.9.1" })).toBe(true);
    expect(hubReadOnly({ ...hub, firmware_version: null })).toBe(true);
    expect(hubReadOnly({ ...hub, is_simulated: true })).toBe(false);
  });
});

describe("Simulator as a fake Agent", () => {
  it("sends inputs by uid, never custom_name, and outputs with the uid of the input they carry", () => {
    const inputs = seedInputs(() => 0.5);
    const sent = inputs.map(toInputState);
    expect(sent.every((input) => !("custom_name" in input))).toBe(true);
    expect(sent.map((input) => input.uid)).toEqual(inputs.map((input) => input.uid));
    const outputs = seedOutputStates(inputs);
    expect(outputs).toHaveLength(8);
    expect(outputs[0]).toMatchObject({ kind: "sdi", hub_key: "1", input_uid: inputs[0]?.uid, status: 2 });
    expect(outputs.find((output) => output.kind === "ip")).toMatchObject({ input_uid: null, status: 1 });
    expect(outputs.every((output) => !("inputIndex" in output))).toBe(true);
  });

  it("identifies each refreshed input by uid and index", () => {
    const rows: SimRow[] = seedInputs(() => 0.5).map((input, index) => ({ ...input, id: `id-${index}` }));
    const { updates } = simulateTick(rows, new Map(), { now: 1_000, rand: () => 0.5 });
    expect(updates.map((update) => [update.uid, update.hub_index])).toEqual(
      rows.map((row) => [row.uid, row.hub_index]),
    );
  });

  it("beats every 5 seconds, within the heartbeat and link limits of the interface", () => {
    expect(SIM_BEAT_MS).toBe(5_000);
    // A beat goes out on the first refresh after 5 s: one every third 2-second refresh.
    const beatsPerMinute = 60_000 / (Math.ceil(SIM_BEAT_MS / SIM_TICK_MS) * SIM_TICK_MS);
    expect(beatsPerMinute).toBeLessThan(AGENT_LIMITS.agent_heartbeat.perMinute);
    expect(beatsPerMinute).toBeLessThan(AGENT_LIMITS.agent_report_links.perMinute);
    expect(60_000 / SIM_TICK_MS).toBeLessThan(AGENT_LIMITS.agent_sync_state.perMinute);
  });

  it("fails a command with the Agent's error codes while StreamHub fails", () => {
    expect(SIM_COMMAND_ERRORS).toEqual({ unreachable: "hub_unreachable", auth_error: "hub_auth_error" });
  });

  it("applies a command's effect to inputs.state and follows the routed input on the output", () => {
    const state = seedInputs(() => 0.5)[0]?.state ?? EMPTY_INPUT_STATE;
    const next = applyEffectToState(state, { links_at_start: null, live_info: { delay: 2000 } });
    expect(next.agent.links_at_start).toBeNull();
    expect(next.liveInfo?.delay).toBe(2000);
    expect(next.links).toBe(state.links);
    expect(applyEffectToState(state, {})).toEqual(state);
    expect([simOutputStatus(null), simOutputStatus(2), simOutputStatus(1)]).toEqual([0, 2, 1]);
  });

  it("never writes a table directly: only the Agent functions and the three sim_ functions left", () => {
    const source = readFileSync("src/lib/simulator.server.ts", "utf8");
    expect(source).not.toMatch(/\.(insert|update|upsert|delete)\(/);
    const rpcs = [...source.matchAll(/rpc\("([a-z_]+)"/g)].map((match) => match[1]);
    expect([...new Set(rpcs)].sort()).toEqual([
      "can_manage_org",
      "sim_create_hub",
      "sim_remove_hub",
      "sim_report_event",
    ]);
    for (const name of ["heartbeat", "syncState", "reportLinks", "fetchCommands", "completeCommand", "reportEvent"]) {
      expect(source).toContain(`AGENT_RPC.${name}`);
    }
  });
});
