import { describe, expect, it } from "vitest";

import { COMMAND } from "@/contracts/agent-contract";
import {
  canSendCommand,
  COMMAND_TTL_MS,
  commandPhase,
  inputControls,
  pendingGroups,
} from "@/lib/commands";
import { isLiveFrameFresh, LIVE_FRAME_MAX_AGE_MS } from "@/lib/input-live";
import {
  chartCeiling,
  chartSegments,
  latestValue,
  LINK_CHART_WINDOW_MS,
  linkSeries,
} from "@/lib/link-samples";
import { ORG_ROLES } from "@/lib/roles";

const every = Object.values(COMMAND);

describe("Who sees which command", () => {
  it("lets owner, admin and regia send everything, on any input", () => {
    for (const role of ["owner", "admin", "regia"] as const) {
      for (const type of every) expect(canSendCommand(role, type, false)).toBe(true);
      expect(canSendCommand(role, "output.route", false)).toBe(true);
    }
  });

  it("lets an operator send live, record and mojo commands only on assigned inputs", () => {
    // Routing belongs to owner, admin and regia (see routing.test.ts).
    for (const type of every.filter((item) => !item.startsWith("route."))) {
      expect(canSendCommand("operatore", type, true)).toBe(true);
      expect(canSendCommand("operatore", type, false)).toBe(false);
    }
    expect(canSendCommand("operatore", "mojo.set_camera", true)).toBe(true);
    expect(canSendCommand("operatore", "output.route", true)).toBe(false);
    expect(canSendCommand("operatore", "live.eject", true)).toBe(false);
  });

  it("lets a viewer send nothing", () => {
    expect(ORG_ROLES).toContain("viewer");
    for (const type of every) expect(canSendCommand("viewer", type, true)).toBe(false);
    expect(canSendCommand(undefined, COMMAND.liveStart, true)).toBe(false);
  });
});

describe("Command state", () => {
  const sentAt = 1_000_000;
  const command = (status: "queued" | "running" | "done" | "failed", type: string = COMMAND.liveStart) => ({
    type,
    status,
    expires_at: new Date(sentAt + COMMAND_TTL_MS).toISOString(),
  });

  it("expires 15 seconds after it was sent when nobody answered", () => {
    expect(COMMAND_TTL_MS).toBe(15_000);
    expect(commandPhase(command("queued"), sentAt + 15_000)).toBe("queued");
    expect(commandPhase(command("queued"), sentAt + 15_001)).toBe("expired");
    // What the Agent wrote stays what it is, a command it is still running included.
    expect(commandPhase(command("running"), sentAt + 15_001)).toBe("running");
    expect(commandPhase(command("done"), sentAt + 60_000)).toBe("done");
    expect(commandPhase(command("failed"), sentAt + 60_000)).toBe("failed");
  });

  it("keeps the controls of the same thing waiting while a command is pending", () => {
    const pending = pendingGroups(
      [command("queued", COMMAND.liveStop), command("done", COMMAND.recordHubStart)],
      sentAt + 1_000,
    );
    expect([...pending]).toEqual(["live"]);
    expect(pendingGroups([command("queued", COMMAND.liveStop)], sentAt + 16_000).size).toBe(0);
  });
});

describe("Controls follow the real state", () => {
  const liveInfo = {
    delay: 1500,
    liveMinLatency: 800,
    liveMaxLatency: 5000,
    videoCappedBitrate: 9000,
    videoMinBitrate: 500,
    videoMaxBitrate: 8000,
  };

  it("offers start only to a connected unit and stop only to a live", () => {
    const connected = inputControls({ stage: "connected", recording: "off", liveInfo });
    expect(connected).toMatchObject({ liveStart: true, liveStop: false, hubRecord: "start" });
    const live = inputControls({ stage: "live", recording: "on", liveInfo });
    expect(live).toMatchObject({ liveStart: false, liveStop: true, hubRecord: "stop" });
  });

  it("offers nothing while the unit is not connected", () => {
    for (const stage of ["connecting", "free"] as const) {
      expect(inputControls({ stage, recording: "off", liveInfo })).toEqual({
        liveStart: false,
        liveStop: false,
        hubRecord: null,
        unitRecord: false,
        latency: null,
        bitrate: null,
      });
    }
  });

  it("takes slider limits from liveInfo and hides a slider without them", () => {
    const controls = inputControls({ stage: "live", recording: "off", liveInfo });
    expect(controls.latency).toEqual({ min: 800, max: 5000, value: 1500 });
    // A reported value outside the limits is shown at the nearest limit.
    expect(controls.bitrate).toEqual({ min: 500, max: 8000, value: 8000 });
    const bare = inputControls({ stage: "live", recording: "off", liveInfo: { delay: 1500 } });
    expect(bare.latency).toBeNull();
    expect(bare.bitrate).toBeNull();
    expect(inputControls({ stage: "live", recording: "off", liveInfo: null }).latency).toBeNull();
  });
});

describe("Link chart", () => {
  const now = 10_000_000;
  const sample = (ago: number, link_name: string, rtt_ms: number | null, loss_pct: number | null) => ({
    ts: new Date(now - ago).toISOString(),
    link_name,
    rtt_ms,
    loss_pct,
  });

  it("covers the last 5 minutes, one line per link", () => {
    expect(LINK_CHART_WINDOW_MS).toBe(300_000);
    const series = linkSeries(
      [
        sample(2_000, "LTE-1", 90, 0),
        sample(4_000, "5G-1", 40, 1),
        sample(2_000, "5G-1", 50, 2),
        sample(300_001, "5G-1", 999, 99),
      ],
      now,
    );
    expect(series.map((item) => item.name)).toEqual(["5G-1", "LTE-1"]);
    expect(series[0]?.points.map((point) => point.rtt)).toEqual([40, 50]);
    expect(latestValue(series[0]?.points ?? [], "loss")).toBe(2);
  });

  it("breaks a line where the link was silent and scales to the largest value", () => {
    const [series] = linkSeries(
      [sample(40_000, "5G-1", 40, 0), sample(38_000, "5G-1", 60, 0), sample(2_000, "5G-1", 230, 0)],
      now,
    );
    expect(chartSegments(series?.points ?? [], "rtt").map((segment) => segment.length)).toEqual([2, 1]);
    expect(chartCeiling(series ? [series] : [], "rtt", 200)).toBe(300);
    expect(chartCeiling([], "loss", 5)).toBe(5);
  });
});

describe("Live preview frame", () => {
  it("counts as live for 5 seconds", () => {
    expect(LIVE_FRAME_MAX_AGE_MS).toBe(5_000);
    expect(isLiveFrameFresh(1_000, 6_000)).toBe(true);
    expect(isLiveFrameFresh(1_000, 6_001)).toBe(false);
    expect(isLiveFrameFresh(null, 0)).toBe(false);
  });
});
