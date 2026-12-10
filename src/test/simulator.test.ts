import { describe, expect, it } from "vitest";

import {
  canUseSimulator,
  CHANNEL,
  commandEffect,
  CONNECTION,
  isCommandDue,
  qualityFor,
  RECORDER,
  seedInputs,
  seedOutputs,
  SIM_COMMAND_DELAY_MS,
  SIM_TICK_MS,
  stepInput,
} from "@/lib/simulator";

const preview = "id-preview--cf2a9577-ab92-489b-accd-60bfa3b5d037.lovable.app";

describe("Simulator access", () => {
  it("is for owner and admin, in development only", () => {
    expect(canUseSimulator({ isDev: false, hostname: preview, role: "owner" })).toBe(true);
    expect(canUseSimulator({ isDev: true, hostname: "localhost", role: "admin" })).toBe(true);
    for (const role of ["regia", "operatore", "viewer"] as const) {
      expect(canUseSimulator({ isDev: true, hostname: "localhost", role })).toBe(false);
    }
    expect(canUseSimulator({ isDev: true, hostname: "localhost" })).toBe(false);
  });

  it("is never available on the published site, even to an owner", () => {
    const published = { isDev: false, hostname: "streamplus.example.com" };
    expect(canUseSimulator({ ...published, role: "owner" })).toBe(false);
    expect(canUseSimulator({ ...published, role: "admin" })).toBe(false);
  });
});

describe("Fake StreamHub", () => {
  it("has 8 inputs and 4 SDI outputs", () => {
    const inputs = seedInputs(() => 0.5);
    expect(inputs).toHaveLength(8);
    expect(new Set(inputs.map((input) => input.hub_index)).size).toBe(8);
    const outputs = seedOutputs();
    expect(outputs).toHaveLength(4);
    expect(outputs.every((output) => output.kind === "sdi")).toBe(true);
  });

  it("refreshes every 2 seconds and completes commands after 800 ms", () => {
    expect(SIM_TICK_MS).toBe(2000);
    expect(SIM_COMMAND_DELAY_MS).toBe(800);
    expect(isCommandDue(1_000, 1_799)).toBe(false);
    expect(isCommandDue(1_000, 1_800)).toBe(true);
  });

  it("moves a connected unit and refreshes its links, and silences a disconnected one", () => {
    const [live, , , , , , off] = seedInputs(() => 0.5);
    if (!live || !off) throw new Error("seed");
    const next = stepInput(live, () => 0.9);
    expect(next.connection_status).toBe(CONNECTION.connected);
    expect(next.lat).not.toBe(live.lat);
    expect(next.state.bitrate_kbps).toBe(
      next.state.links.reduce((sum, link) => sum + link.rx_kbps, 0),
    );
    expect(next.quality).not.toBeNull();

    const still = stepInput(off, () => 0.9);
    expect(still.connection_status).toBe(CONNECTION.disconnected);
    expect(still.quality).toBeNull();
    expect(still.state.bitrate_kbps).toBe(0);
  });

  it("grades quality from loss and round-trip time", () => {
    const link = { name: "5G-1", rx_kbps: 2000, rtt_ms: 50, loss_pct: 0.1 };
    expect(qualityFor([link])).toBe("good");
    expect(qualityFor([{ ...link, loss_pct: 1 }])).toBe("warn");
    expect(qualityFor([{ ...link, rtt_ms: 400 }])).toBe("bad");
    expect(qualityFor([{ ...link, rx_kbps: 0 }])).toBe("bad");
  });

  it("applies live and record commands only to a connected unit", () => {
    const on = {
      connection_status: CONNECTION.connected,
      channel_status: CHANNEL.idle,
      recorder_status: RECORDER.off,
    };
    expect(commandEffect("live.start", on)).toEqual({ channel_status: CHANNEL.running });
    expect(commandEffect("live.stop", on)).toEqual({ channel_status: CHANNEL.idle });
    expect(commandEffect("record.start", on)).toEqual({ recorder_status: RECORDER.running });
    expect(commandEffect("live.set_bitrate", on)).toEqual({});
    expect(
      commandEffect("live.start", { ...on, connection_status: CONNECTION.disconnected }),
    ).toEqual({});
  });
});
