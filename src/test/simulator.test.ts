import { describe, expect, it } from "vitest";

import {
  canUseSimulator,
  CHANNEL,
  commandEffect,
  CONNECTION,
  isCommandDue,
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

  it("remembers the links a live started with and grades it on the links it lost", () => {
    const [live] = seedInputs(() => 0.5);
    if (!live) throw new Error("seed");
    expect(live.state.links_at_start).toBe(4);
    // Two of four links gone: at least one lost, but not fewer than half.
    const two = {
      ...live,
      state: {
        ...live.state,
        links: live.state.links.map((link, index) =>
          index < 2 ? { ...link, rx_kbps: 0, rtt_ms: 0, loss_pct: 0 } : link,
        ),
      },
    };
    const next = stepInput(two, () => 0.9);
    expect(next.state.active_links).toBe(2);
    expect(next.state.links_at_start).toBe(4);
    expect(next.quality).toBe("warn");
  });

  it("forgets the starting links when the live ends and sets them when one starts", () => {
    const [live, , , idle] = seedInputs(() => 0.5);
    if (!live || !idle) throw new Error("seed");
    expect(idle.state.links_at_start).toBeNull();
    const stopped = stepInput({ ...live, channel_status: CHANNEL.idle }, () => 0.9);
    expect(stopped.state.links_at_start).toBeNull();
    const started = stepInput({ ...idle, channel_status: CHANNEL.running }, () => 0.9);
    expect(started.state.links_at_start).toBe(2);
    expect(started.quality).toBe("good");
  });

  it("applies live and record commands only to a connected unit", () => {
    const on = {
      connection_status: CONNECTION.connected,
      channel_status: CHANNEL.idle,
      recorder_status: RECORDER.off,
    };
    expect(commandEffect("live.start", { ...on, active_links: 3 })).toEqual({
      channel_status: CHANNEL.running,
      state: { links_at_start: 3 },
    });
    expect(commandEffect("live.stop", on)).toEqual({
      channel_status: CHANNEL.idle,
      state: { links_at_start: null },
    });
    expect(commandEffect("record.start", on)).toEqual({ recorder_status: RECORDER.running });
    expect(commandEffect("live.set_bitrate", on)).toEqual({});
    expect(
      commandEffect("live.start", { ...on, connection_status: CONNECTION.disconnected }),
    ).toEqual({});
  });
});
