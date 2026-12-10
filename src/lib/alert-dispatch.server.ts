import { buildPushPayload } from "@block65/webcrypto-web-push";
import { p256 } from "@noble/curves/nist.js";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

import type { Database, Json } from "@/integrations/supabase/types";

import { ALERT_EVENTS, type AlertEvent } from "./alerts";

type Client = SupabaseClient<Database>;

const base64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

export interface VapidKeys {
  subject: string;
  publicKey: string;
  privateKey: string;
}

/**
 * The Web Push key pair, derived from the secret `VAPID_KEY_SEED`: the private key exists only
 * in the server's memory and is never stored, logged or returned.
 */
export async function vapidKeys(): Promise<VapidKeys | null> {
  const seed = process.env["VAPID_KEY_SEED"];
  const subject = process.env["VAPID_SUBJECT"] ?? process.env["SUPABASE_URL"];
  if (!seed || !subject) return null;
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const digest = new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${seed}:${attempt}`)),
    );
    if (!p256.utils.isValidSecretKey(digest)) continue;
    return {
      subject,
      privateKey: base64url(digest),
      publicKey: base64url(p256.getPublicKey(digest, false)),
    };
  }
  return null;
}

const TITLES: Record<AlertEvent | "test", { it: string; en: string }> = {
  "live.dropped": { it: "Diretta caduta", en: "Live feed dropped" },
  "unit.disconnected": { it: "Unità disconnessa", en: "Unit disconnected" },
  "loss.high": { it: "Perdita alta", en: "High loss" },
  "output.error": { it: "Uscita in errore", en: "Output in error" },
  "agent.offline": { it: "Agent non raggiungibile", en: "Agent unreachable" },
  "command.no_response": { it: "Comando senza risposta", en: "Command with no response" },
  test: { it: "Notifica di prova", en: "Test notification" },
};

/** Title and text of a notification, in the language of the person who receives it. */
export function pushText(row: {
  locale: string | null;
  event: string;
  org_name: string | null;
  input_label: string | null;
  streamhub_label: string | null;
}): { title: string; body: string } {
  const lang = row.locale === "en" ? "en" : "it";
  const known = TITLES[row.event as AlertEvent | "test"] as { it: string; en: string } | undefined;
  const title = known ? known[lang] : row.event;
  const subject = [row.input_label, row.streamhub_label].filter(Boolean).join(" · ");
  return {
    title: row.org_name ? `StreamPlus · ${row.org_name}` : "StreamPlus",
    body: subject ? `${title}: ${subject}` : title,
  };
}

export interface PushTarget {
  endpoint: string;
  p256dh: string;
  auth: string;
}

/** Sends one notification; `gone` tells that the device no longer exists and can be forgotten. */
export async function sendPush(
  vapid: VapidKeys,
  target: PushTarget,
  data: { title: string; body: string; tag: string; url: string },
): Promise<{ sent: boolean; gone: boolean }> {
  try {
    const init = await buildPushPayload(
      { data, options: { ttl: 300, urgency: "high" } },
      { endpoint: target.endpoint, expirationTime: null, keys: { p256dh: target.p256dh, auth: target.auth } },
      vapid,
    );
    const response = await fetch(target.endpoint, init);
    return { sent: response.ok, gone: response.status === 404 || response.status === 410 };
  } catch {
    return { sent: false, gone: false };
  }
}

const uuid = z.uuid();

/** An event from the Agent or the simulator. */
const eventBody = z.object({
  org_id: uuid,
  event: z.enum(ALERT_EVENTS as [AlertEvent, ...AlertEvent[]]),
  input_id: uuid.nullish(),
  payload: z.record(z.string(), z.unknown()).default({}),
});
/** A database webhook on a new row of `alerts`: an alert the database opened by itself. */
const webhookBody = z.object({
  type: z.literal("INSERT"),
  table: z.literal("alerts"),
  record: z.object({ id: uuid }),
});

export type DispatchRequest =
  | { kind: "event"; orgId: string; event: AlertEvent; inputId: string | null; payload: Record<string, unknown> }
  | { kind: "alert"; alertId: string };

export function parseDispatchBody(body: unknown): DispatchRequest | null {
  const webhook = webhookBody.safeParse(body);
  if (webhook.success) return { kind: "alert", alertId: webhook.data.record.id };
  const event = eventBody.safeParse(body);
  if (!event.success) return null;
  return {
    kind: "event",
    orgId: event.data.org_id,
    event: event.data.event,
    inputId: event.data.input_id ?? null,
    payload: event.data.payload,
  };
}

export interface DispatchResult {
  /** A new alert was opened by this event. */
  opened: boolean;
  /** Open alerts closed by a `resolved` event. */
  resolved: number;
  alertId: string | null;
  /** Devices that received the notification. */
  notified: number;
}

/**
 * Sends the notifications of an alert. The database marks it as notified and returns the
 * recipients only to the first caller, so an alert is never notified twice.
 */
export async function notifyAlert(db: Client, alertId: string): Promise<number> {
  const vapid = await vapidKeys();
  if (!vapid) return 0;
  const claimed = await db.rpc("claim_alert_push", { _alert: alertId });
  if (claimed.error) throw claimed.error;
  let notified = 0;
  const gone: string[] = [];
  await Promise.all(
    claimed.data.map(async (target) => {
      const result = await sendPush(vapid, target, { ...pushText(target), tag: alertId, url: "/allarmi" });
      if (result.sent) notified += 1;
      if (result.gone) gone.push(target.subscription_id);
    }),
  );
  if (gone.length > 0) await db.from("push_subscriptions").delete().in("id", gone);
  return notified;
}

/**
 * Lets the database evaluate the active rule (threshold, duration, time window) and open or
 * close the alert, then notifies. `db` must act as the service role: the database refuses
 * everyone else.
 */
export async function dispatchAlert(db: Client, request: DispatchRequest): Promise<DispatchResult> {
  if (request.kind === "alert") {
    return {
      opened: false,
      resolved: 0,
      alertId: request.alertId,
      notified: await notifyAlert(db, request.alertId),
    };
  }
  const rawKey = request.payload["key"];
  const key = typeof rawKey === "string" ? rawKey.slice(0, 200) : "";
  if (request.payload["resolved"] === true) {
    const resolved = await db.rpc("resolve_alert", {
      _org: request.orgId,
      _event: request.event,
      // The generated types call every argument required; the database accepts none.
      _input: request.inputId as string,
      _key: key,
    });
    if (resolved.error) throw resolved.error;
    return { opened: false, resolved: resolved.data, alertId: null, notified: 0 };
  }
  const raised = await db.rpc("raise_alert", {
    _org: request.orgId,
    _event: request.event,
    _input: request.inputId as string,
    _payload: request.payload as Json,
    _key: key,
  });
  if (raised.error) throw raised.error;
  const alertId = (raised.data as string | null) ?? null;
  if (!alertId) return { opened: false, resolved: 0, alertId: null, notified: 0 };
  return { opened: true, resolved: 0, alertId, notified: await notifyAlert(db, alertId) };
}
