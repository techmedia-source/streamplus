import { describe, expect, it } from "vitest";

import {
  ALERT_EVENTS,
  alertBadge,
  alertNumbers,
  alertReaches,
  alertCloseKind,
  alertStatus,
  isAlertNoteValid,
  canCloseAlert,
  untakenAlertCount,
  alertTitleKey,
  DEFAULT_ALERT_RULES,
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
  it("starts every organization with the five requested rules plus the command with no response", () => {
    expect(ALERT_EVENTS).toEqual([
      "live.dropped",
      "unit.disconnected",
      "loss.high",
      "output.error",
      "agent.offline",
      "command.no_response",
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
    expect(alertCloseKind("unit.disconnected")).toBe("silence");
    expect(alertCloseKind("loss.high")).toBe("silence");
    expect(alertCloseKind("output.error")).toBe("silence");
    expect(alertCloseKind("agent.offline")).toBe("silence");
    expect(alertCloseKind("live.dropped")).toBe("close");
    expect(alertCloseKind("command.no_response")).toBe("close");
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
