import { describe, expect, it } from "vitest";

import {
  ALERT_EVENTS,
  alertBadge,
  alertNumbers,
  alertReaches,
  ALERT_EVENT_UNCLASSIFIED,
  alertCloseKind,
  alertEventLasting,
  alertStatus,
  isAlertNoteValid,
  canCloseAlert,
  untakenAlertCount,
  alertTitleKey,
  DEFAULT_ALERT_RULES,
  HUB_UNREACHABLE_ROLES,
  ruleCanBeDisabled,
  ruleDraft,
  ruleProblems,
  ruleValues,
  systemCloseReason,
  type RuleDraft,
  splitAlerts,
  type AlertRow,
} from "@/lib/alerts";
import { applicationServerKey, pushAvailability, subscribedWithKey, type PushEnvironment } from "@/lib/push";

const alert = (id: string, opened: string, extra: Partial<AlertRow> = {}): AlertRow => ({
  id,
  org_id: "org",
  event: "live.dropped",
  input_id: null,
  streamhub_id: null,
  input_label: null,
  streamhub_label: null,
  payload: {},
  opened_at: opened,
  acknowledged_by: null,
  acknowledged_by_name: null,
  acknowledged_at: null,
  resolved_by_name: null,
  silenced_at: null,
  silenced_by_name: null,
  close_note: null,
  resolved_at: null,
  ...extra,
});

describe("alerts", () => {
  it("starts every organization with the five requested rules, the command with no response and StreamHub unreachable", () => {
    expect(ALERT_EVENTS).toEqual([
      "live.dropped",
      "unit.disconnected",
      "loss.high",
      "output.error",
      "agent.offline",
      "command.no_response",
      "hub.unreachable",
    ]);
    // Loss above 5% for 10 seconds.
    expect(DEFAULT_ALERT_RULES["loss.high"]).toEqual({ threshold: 5, durationS: 10 });
  });

  it("keeps an alert open after \"Ci penso io\": only the end of the condition or a hand closes it", () => {
    const at = "2026-12-10T10:00:00Z";
    expect(alertStatus({ acknowledged_at: null, resolved_at: null, silenced_at: null })).toBe("open");
    expect(alertStatus({ acknowledged_at: at, resolved_at: null, silenced_at: null })).toBe("taken");
    expect(alertStatus({ acknowledged_at: null, resolved_at: at, silenced_at: null })).toBe("resolved");
    expect(alertStatus({ acknowledged_at: at, resolved_at: at, silenced_at: null })).toBe("resolved");
  });

  it("keeps a silenced alert out of the open ones until its condition ends", () => {
    const at = "2026-12-10T10:00:00Z";
    expect(alertStatus({ acknowledged_at: null, resolved_at: null, silenced_at: at })).toBe("silenced");
    expect(alertStatus({ acknowledged_at: at, resolved_at: null, silenced_at: at })).toBe("silenced");
    // The condition ended: it closed by itself.
    expect(alertStatus({ acknowledged_at: null, resolved_at: at, silenced_at: at })).toBe("resolved");
    const rows = [
      alert("a", "2026-12-10T10:00:00Z"),
      alert("s", "2026-12-10T10:01:00Z", { silenced_at: at }),
      alert("d", "2026-12-10T09:00:00Z", { silenced_at: at, resolved_at: at }),
    ];
    const { open, silenced, history } = splitAlerts(rows);
    expect(open.map((row) => row.id)).toEqual(["a"]);
    expect(silenced.map((row) => row.id)).toEqual(["s"]);
    expect(history.map((row) => row.id)).toEqual(["d"]);
    expect(untakenAlertCount(rows)).toBe(1);
  });

  it("silences a condition that lasts and closes a momentary event", () => {
    const kinds = new Map([
      ["unit.disconnected", true],
      ["live.dropped", false],
    ]);
    expect(alertCloseKind(kinds, "unit.disconnected")).toBe("silence");
    expect(alertCloseKind(kinds, "live.dropped")).toBe("close");
  });

  it("shows no way to close until the classification has been read", () => {
    expect(alertCloseKind(undefined, "live.dropped")).toBeUndefined();
  });

  it("treats an unclassified event as lasting, and the strict reading refuses it", () => {
    const kinds = new Map([["live.dropped", false]]);
    expect(alertCloseKind(kinds, "something.new")).toBe("silence");
    expect(() => alertEventLasting(kinds, "something.new")).toThrow(ALERT_EVENT_UNCLASSIFIED);
    expect(alertEventLasting(kinds, "live.dropped")).toBe(false);
  });

  it("requires a note of 3 to 500 characters to silence or close by hand", () => {
    expect(isAlertNoteValid("")).toBe(false);
    expect(isAlertNoteValid("  ab  ")).toBe(false);
    expect(isAlertNoteValid("abc")).toBe(true);
    expect(isAlertNoteValid("x".repeat(500))).toBe(true);
    expect(isAlertNoteValid("x".repeat(501))).toBe(false);
  });

  it("lists open alerts on top, those nobody took first, and only closed ones in the history", () => {
    const rows = [
      alert("a", "2026-12-10T10:00:00Z"),
      alert("b", "2026-12-10T10:02:00Z", { acknowledged_at: "2026-12-10T10:03:00Z" }),
      alert("c", "2026-12-10T10:04:00Z"),
      alert("d", "2026-12-10T09:00:00Z", { resolved_at: "2026-12-10T09:10:00Z" }),
      alert("e", "2026-12-10T09:30:00Z", {
        acknowledged_at: "2026-12-10T09:31:00Z",
        resolved_at: "2026-12-10T09:40:00Z",
      }),
    ];
    const { open, history } = splitAlerts(rows);
    expect(open.map((row) => row.id)).toEqual(["c", "a", "b"]);
    expect(history.map((row) => row.id)).toEqual(["e", "d"]);
    // The number on the tab counts only the alerts nobody took.
    expect(untakenAlertCount(rows)).toBe(2);
    expect(untakenAlertCount(undefined)).toBe(0);
  });

  it("lets owner, admin and regia close an alert by hand", () => {
    expect(canCloseAlert("owner")).toBe(true);
    expect(canCloseAlert("admin")).toBe(true);
    expect(canCloseAlert("regia")).toBe(true);
    expect(canCloseAlert("operatore")).toBe(false);
    expect(canCloseAlert("viewer")).toBe(false);
    expect(canCloseAlert(undefined)).toBe(false);
  });

  it("shows the number of open alerts on the tab, nothing when there is none", () => {
    expect(alertBadge(0)).toBeNull();
    expect(alertBadge(3)).toBe("3");
    expect(alertBadge(120)).toBe("99+");
  });

  it("notifies the roles of the rule, and an operator only for inputs assigned to them", () => {
    const roles = ["owner", "admin", "regia", "operatore"];
    expect(alertReaches("regia", roles, { id: "i", assignedToMe: false })).toBe(true);
    expect(alertReaches("operatore", roles, { id: "i", assignedToMe: false })).toBe(false);
    expect(alertReaches("operatore", roles, { id: "i", assignedToMe: true })).toBe(true);
    expect(alertReaches("operatore", roles, { id: null, assignedToMe: true })).toBe(false);
    expect(alertReaches("viewer", roles, { id: "i", assignedToMe: true })).toBe(false);
  });

  it("reads the numbers of an alert and names unknown events generically", () => {
    expect(alertNumbers({ value: 6.2, duration_s: 12 })).toEqual({ value: 6.2, durationS: 12 });
    expect(alertNumbers("x")).toEqual({ value: null, durationS: null });
    expect(alertTitleKey("loss.high")).toBe("alert.event.lossHigh");
    expect(alertTitleKey("something.else")).toBe("alert.event.unknown");
  });
});


describe("notifications on a device", () => {
  const env: PushEnvironment = {
    hasServiceWorker: true,
    hasPushManager: true,
    hasNotification: true,
    isIos: false,
    isStandalone: false,
    inFrame: false,
    permission: "default",
  };

  it("asks an iPhone to add the app to the Home Screen first", () => {
    expect(pushAvailability({ ...env, isIos: true })).toBe("needs-install");
    expect(pushAvailability({ ...env, isIos: true, isStandalone: true })).toBe("available");
  });

  it("tells why notifications cannot be turned on", () => {
    expect(pushAvailability(env)).toBe("available");
    expect(pushAvailability({ ...env, inFrame: true })).toBe("framed");
    expect(pushAvailability({ ...env, hasPushManager: false })).toBe("unsupported");
    expect(pushAvailability({ ...env, permission: "denied" })).toBe("blocked");
  });

  it("turns the server key into bytes", () => {
    expect([...applicationServerKey("AQID-_8")]).toEqual([1, 2, 3, 251, 255]);
  });

  it("keeps a device only when it was subscribed with the current server key", () => {
    const held = new Uint8Array([1, 2, 3, 251, 255]).buffer;
    expect(subscribedWithKey(held, "AQID-_8")).toBe(true);
    expect(subscribedWithKey(held, "AQID-_4")).toBe(false);
    expect(subscribedWithKey(new Uint8Array([1, 2, 3]).buffer, "AQID-_8")).toBe(false);
    expect(subscribedWithKey(null, "AQID-_8")).toBe(false);
  });
});

describe("alert rule settings", () => {
  const base: RuleDraft = {
    enabled: true,
    threshold: "5",
    durationS: "10",
    windowOn: false,
    from: "",
    to: "",
    roles: ["owner", "admin"],
  };

  it("loss threshold is accepted from 1 to 50 percent only", () => {
    for (const ok of ["1", "50", "12,5"]) {
      expect(ruleProblems("loss.high", { ...base, threshold: ok })).toEqual([]);
    }
    for (const bad of ["0.9", "50.1", "", "abc"]) {
      expect(ruleProblems("loss.high", { ...base, threshold: bad })).toContain("threshold");
    }
  });

  it("only the high loss has a threshold", () => {
    expect(ruleProblems("live.dropped", { ...base, threshold: "" })).toEqual([]);
    expect(ruleValues("live.dropped", { ...base, threshold: "9" }).threshold).toBeNull();
  });

  it("duration is accepted from 0 to 600 seconds only", () => {
    for (const ok of ["0", "600"]) {
      expect(ruleProblems("agent.offline", { ...base, durationS: ok })).toEqual([]);
    }
    for (const bad of ["601", "-1", "", "1.5"]) {
      expect(ruleProblems("agent.offline", { ...base, durationS: bad })).toContain("duration");
    }
  });

  it("Agent and StreamHub unreachable cannot be switched off, the others can", () => {
    expect(ruleCanBeDisabled("agent.offline")).toBe(false);
    expect(ruleCanBeDisabled("hub.unreachable")).toBe(false);
    expect(ruleProblems("hub.unreachable", { ...base, enabled: false })).toContain("locked");
    expect(ruleProblems("live.dropped", { ...base, enabled: false })).toEqual([]);
  });

  it("a time window needs two different times; without one the rule is active all day", () => {
    expect(ruleProblems("live.dropped", { ...base, windowOn: true, from: "08:00", to: "" })).toContain("window");
    expect(ruleProblems("live.dropped", { ...base, windowOn: true, from: "08:00", to: "08:00" })).toContain("window");
    const night = { ...base, windowOn: true, from: "22:00", to: "06:00" };
    expect(ruleProblems("live.dropped", night)).toEqual([]);
    expect(ruleValues("live.dropped", night)).toMatchObject({ active_from: "22:00", active_to: "06:00" });
    expect(ruleValues("live.dropped", base)).toMatchObject({ active_from: null, active_to: null });
  });

  it("at least one role is notified and the viewer never is", () => {
    expect(ruleProblems("live.dropped", { ...base, roles: [] })).toContain("roles");
    expect(ruleProblems("live.dropped", { ...base, roles: ["viewer"] })).toContain("roles");
    expect(ruleValues("live.dropped", { ...base, roles: ["viewer", "regia"] }).notify_roles).toEqual(["regia"]);
  });

  it("StreamHub unreachable starts at 30 seconds for owner, admin and regia", () => {
    expect(DEFAULT_ALERT_RULES["hub.unreachable"]).toEqual({ threshold: null, durationS: 30 });
    expect(HUB_UNREACHABLE_ROLES).toEqual(["owner", "admin", "regia"]);
  });

  it("reads a stored rule back into the same values", () => {
    const stored = {
      enabled: true,
      threshold: 5,
      duration_s: 10,
      active_from: "08:00:00",
      active_to: "20:00:00",
      notify_roles: ["regia", "owner"],
    };
    expect(ruleValues("loss.high", ruleDraft(stored))).toEqual({
      enabled: true,
      threshold: 5,
      duration_s: 10,
      active_from: "08:00",
      active_to: "20:00",
      notify_roles: ["owner", "regia"],
    });
  });

  it("an alert closed because its StreamHub was removed or its Agent revoked is not shown as ended", () => {
    const closed = { resolved_at: "2026-12-11T20:00:00Z", resolved_by_name: null };
    expect(systemCloseReason({ ...closed, close_note: "streamhub_removed" })).toBe("streamhub_removed");
    expect(systemCloseReason({ ...closed, close_note: "agent_revoked" })).toBe("agent_revoked");
    expect(systemCloseReason({ ...closed, close_note: null })).toBeNull();
    // A person's note that happens to read the same is still a person's note.
    expect(systemCloseReason({ ...closed, resolved_by_name: "Rita", close_note: "agent_revoked" })).toBeNull();
  });
});
