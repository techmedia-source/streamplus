import { describe, expect, it } from "vitest";

import { AGENT_NO_RESULT, commandErrorKey, commandLabelKey, lateResultKey } from "@/lib/command-text";
import { logSearch } from "@/lib/command-log";
import {
  confirmsOrgName,
  daysUntilDeletion,
  isOpenWhileSuspended,
  ORG_DELETION_DAYS,
  suspensionView,
} from "@/lib/org-deletion";
import { SIM_ALERTS, SIM_HIGH_LOSS_PCT, simCommandPlan } from "@/lib/simulator";
import { DEFAULT_ALERT_RULES } from "@/lib/alerts";

describe("organization deletion", () => {
  it("suspends for 30 days", () => {
    expect(ORG_DELETION_DAYS).toBe(30);
  });

  it("lets only owners into a suspended organization", () => {
    const after = "2027-01-09T10:00:00Z";
    expect(suspensionView("owner", after)).toBe("owner");
    for (const role of ["admin", "regia", "operatore", "viewer"] as const) {
      expect(suspensionView(role, after)).toBe("member");
    }
    expect(suspensionView("admin", null)).toBe("active");
  });

  it("counts the days left, the last partial day included", () => {
    const now = Date.parse("2026-12-10T10:00:00Z");
    expect(daysUntilDeletion("2027-01-09T10:00:00Z", now)).toBe(30);
    expect(daysUntilDeletion("2026-12-11T09:00:00Z", now)).toBe(1);
    expect(daysUntilDeletion("2026-12-10T09:00:00Z", now)).toBe(0);
  });

  it("asks for the organization's name, ignoring case and outer spaces", () => {
    expect(confirmsOrgName("  mirror news ", "Mirror News")).toBe(true);
    expect(confirmsOrgName("Mirror", "Mirror News")).toBe(false);
    expect(confirmsOrgName("", "")).toBe(false);
  });

  it("keeps only the log open to an owner while suspended", () => {
    expect(isOpenWhileSuspended("/altro/registro")).toBe(true);
    expect(isOpenWhileSuspended("/dirette")).toBe(false);
    expect(isOpenWhileSuspended("/altro")).toBe(false);
  });

  it("names the two organization events of the log", () => {
    expect(commandLabelKey("org.deletion_requested")).toBe("cmd.orgDeletionRequested");
    expect(commandLabelKey("org.deletion_cancelled")).toBe("cmd.orgDeletionCancelled");
  });
});

describe("commands with no result", () => {
  it("names the error the database writes after 60 seconds", () => {
    expect(commandErrorKey(AGENT_NO_RESULT)).toBe("cmd.error.noResult");
    // An error the app does not know is told in words too, never shown as written.
    expect(commandErrorKey("StreamHub did not answer")).toBe("cmd.error.unknown");
    expect(commandErrorKey(null)).toBeUndefined();
  });

  it("shows a late result beside the outcome", () => {
    expect(lateResultKey("done")).toBe("cmd.late.done");
    expect(lateResultKey("failed")).toBe("cmd.late.failed");
    expect(lateResultKey(null)).toBeUndefined();
  });

  it("searches names up to 80 characters and ignores empty text", () => {
    expect(logSearch("  Zaino 7 ")).toBe("Zaino 7");
    expect(logSearch("   ")).toBeUndefined();
    expect(logSearch(7)).toBeUndefined();
    expect(logSearch("x".repeat(200))).toHaveLength(80);
  });
});

describe("simulator: commands and alerts", () => {
  it("decides what the fake Agent does with a new command", () => {
    const none = { mute: false, hubFault: null, noResponse: false };
    expect(simCommandPlan(none)).toBe("complete");
    expect(simCommandPlan({ ...none, hubFault: "unreachable" })).toBe("fail");
    expect(simCommandPlan({ ...none, noResponse: true })).toBe("stall");
    // A silent Agent never takes the command: it expires in the queue.
    expect(simCommandPlan({ mute: true, hubFault: "unreachable", noResponse: true })).toBe("ignore");
  });

  it("reports the faults as the alert events of the default rules", () => {
    expect(SIM_ALERTS.liveDrop).toMatchObject({ event: "live.dropped", delayMs: 0, clears: false });
    expect(SIM_ALERTS.disconnected).toMatchObject({ event: "unit.disconnected", clears: true });
    // High loss passes the rule: above its threshold, for at least its duration.
    const rule = DEFAULT_ALERT_RULES["loss.high"];
    expect(SIM_HIGH_LOSS_PCT).toBeGreaterThan(rule.threshold ?? 0);
    expect(SIM_ALERTS.highLoss.durationS).toBeGreaterThanOrEqual(rule.durationS);
    expect(SIM_ALERTS.highLoss.delayMs).toBe(rule.durationS * 1000);
    expect(SIM_ALERTS.mute.durationS).toBeGreaterThanOrEqual(DEFAULT_ALERT_RULES["agent.offline"].durationS);
  });
});
