import { describe, expect, it } from "vitest";

import {
  ALERT_EVENTS,
  alertBadge,
  alertNumbers,
  alertReaches,
  alertStatus,
  alertTitleKey,
  DEFAULT_ALERT_RULES,
  splitAlerts,
  type AlertRow,
} from "@/lib/alerts";
import { parseDispatchBody } from "@/lib/alert-dispatch.server";
import { applicationServerKey, pushAvailability, type PushEnvironment } from "@/lib/push";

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

  it("keeps an alert open until someone takes it or the condition ends", () => {
    expect(alertStatus({ acknowledged_at: null, resolved_at: null })).toBe("open");
    expect(alertStatus({ acknowledged_at: "2026-12-10T10:00:00Z", resolved_at: null })).toBe("taken");
    expect(alertStatus({ acknowledged_at: null, resolved_at: "2026-12-10T10:00:00Z" })).toBe("resolved");
    expect(
      alertStatus({ acknowledged_at: "2026-12-10T10:00:00Z", resolved_at: "2026-12-10T10:05:00Z" }),
    ).toBe("taken");
  });

  it("lists open alerts on top, newest first, then the history", () => {
    const rows = [
      alert("a", "2026-12-10T10:00:00Z"),
      alert("b", "2026-12-10T10:02:00Z", { acknowledged_at: "2026-12-10T10:03:00Z" }),
      alert("c", "2026-12-10T10:04:00Z"),
      alert("d", "2026-12-10T09:00:00Z", { resolved_at: "2026-12-10T09:10:00Z" }),
    ];
    const { open, history } = splitAlerts(rows);
    expect(open.map((row) => row.id)).toEqual(["c", "a"]);
    expect(history.map((row) => row.id)).toEqual(["b", "d"]);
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

describe("dispatch-alerts body", () => {
  const org = "11111111-1111-4111-8111-111111111111";
  const input = "22222222-2222-4222-8222-222222222222";

  it("accepts { org_id, event, input_id, payload }", () => {
    expect(parseDispatchBody({ org_id: org, event: "loss.high", input_id: input, payload: { value: 6 } })).toEqual({
      kind: "event",
      orgId: org,
      event: "loss.high",
      inputId: input,
      payload: { value: 6 },
    });
    expect(parseDispatchBody({ org_id: org, event: "agent.offline" })).toMatchObject({
      inputId: null,
      payload: {},
    });
  });

  it("accepts a database webhook for a new alert and refuses anything else", () => {
    expect(parseDispatchBody({ type: "INSERT", table: "alerts", record: { id: input } })).toEqual({
      kind: "alert",
      alertId: input,
    });
    expect(parseDispatchBody({ type: "INSERT", table: "commands", record: { id: input } })).toBeNull();
    expect(parseDispatchBody({ org_id: org, event: "made.up" })).toBeNull();
    expect(parseDispatchBody({ org_id: "nope", event: "loss.high" })).toBeNull();
    expect(parseDispatchBody(null)).toBeNull();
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
});
