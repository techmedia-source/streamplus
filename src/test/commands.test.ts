import { describe, expect, it } from "vitest";

import { COMMAND, COMMAND_ERROR } from "@/contracts/agent-contract";
import { en } from "@/i18n/en";
import { it as it_ } from "@/i18n/it";
import { AGENT_NO_RESULT, commandErrorKey } from "@/lib/command-text";
import {
  canSendCommand,
  COMMAND_TTL_MS,
  COMMAND_UNVERIFIED,
  commandPhase,
  hubDryRun,
  inputControls,
  isCommandPending,
  pendingGroups,
} from "@/lib/commands";
import { errorKey } from "@/lib/errors";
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

  it("accepted by StreamHub but not confirmed is never a success: it reads 'not confirmed'", () => {
    expect(COMMAND_UNVERIFIED).toBe("unverified");
    expect(commandPhase({ ...command("failed"), error: "unverified" }, sentAt + 11_000)).toBe("unverified");
    // Any other failure stays a failure, and a done command is never touched by the error text.
    expect(commandPhase({ ...command("failed"), error: "hub_error" }, sentAt + 11_000)).toBe("failed");
    expect(commandPhase({ ...command("done"), error: "unverified" }, sentAt + 11_000)).toBe("done");
    expect(isCommandPending("unverified")).toBe(false);
  });

  it("done with verified:false is sent, not confirmed, for both unit recording commands", () => {
    for (const type of [COMMAND.recordUnitStart, COMMAND.recordUnitStop]) {
      expect(commandPhase({ ...command("done", type), result: { verified: false } }, sentAt)).toBe("sent_unverifiable");
      expect(commandPhase({ ...command("done", type), result: { verified: true } }, sentAt)).toBe("done");
      expect(commandPhase({ ...command("failed", type), result: { verified: false } }, sentAt)).toBe("failed");
    }
    expect(isCommandPending("sent_unverifiable")).toBe(false);
  });

  it("a verified late effect updates the display but keeps the original timeout", () => {
    const original = { ...command("failed"), error: "hub_timeout", late_result: { status: "done", result: { verified: true } } };
    expect(commandPhase(original, sentAt)).toBe("done_late");
    expect(original.error).toBe("hub_timeout");
    expect(commandPhase({ ...original, late_result: { status: "done", result: { verified: false } } }, sentAt)).toBe("failed");
  });

  it("every error a command can end with has its own Italian sentence, never the code", () => {
    const required = [
      "dry_run",
      "hub_timeout",
      "unsupported_type",
      "command_expired",
      "hub_error",
      "invalid_params",
      "output_not_found",
      "unverified",
    ];
    // The contract's list and the one the owner asked for are both covered.
    for (const code of [...required, ...Object.values(COMMAND_ERROR), AGENT_NO_RESULT]) {
      const key = commandErrorKey(code);
      expect(key, code).toBeDefined();
      expect(key, code).not.toBe("cmd.error.unknown");
      const text = it_[key as keyof typeof it_];
      expect(text.trim().length, code).toBeGreaterThan(10);
      expect(text, code).not.toContain(code);
      expect(en[key as keyof typeof en], code).not.toContain(code);
    }
    const texts = required.map((code) => it_[commandErrorKey(code) as keyof typeof it_]);
    expect(new Set(texts).size).toBe(required.length);
    expect(it_["cmd.phase.unverified"]).toBe("Non confermato, verifica su StreamHub");
    // An error the app has never heard of is still shown in words.
    expect(commandErrorKey("something_new")).toBe("cmd.error.unknown");
    expect(commandErrorKey(null)).toBeUndefined();
    // The refusal of the database for a StreamHub in test mode.
    expect(errorKey({ message: "agent_dry_run" })).toBe("err.agentDryRun");
    expect(it_["dryRun.notice"]).toBe("StreamHub in modalità prova: comandi non attivi");
    expect(it_["dryRun.label"]).toBe("Modalità prova");
  });

  it("switches the controls off only for the StreamHub whose current Agent is in test mode", () => {
    const agents = [
      { streamhub_id: "h1", last_seen_at: "2026-12-11T09:00:00Z", dry_run: true },
      { streamhub_id: "h2", last_seen_at: "2026-12-11T09:00:00Z", dry_run: false },
      { streamhub_id: "h3", last_seen_at: "2026-12-11T09:00:00Z", dry_run: null },
      // An older Agent of h4 was in test mode; the one talking now is not.
      { streamhub_id: "h4", last_seen_at: "2026-12-10T09:00:00Z", dry_run: true },
      { streamhub_id: "h4", last_seen_at: "2026-12-11T09:00:00Z", dry_run: false },
    ];
    expect(hubDryRun(agents, "h1")).toBe(true);
    expect(hubDryRun(agents, "h2")).toBe(false);
    expect(hubDryRun(agents, "h3")).toBe(false);
    expect(hubDryRun(agents, "h4")).toBe(false);
    expect(hubDryRun(agents, "none")).toBe(false);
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
