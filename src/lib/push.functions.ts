import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

import { notifyAlert, pushText, sendPush, vapidKeys } from "./alert-dispatch.server";

/** The public half of the Web Push key: the browser needs it to subscribe. */
export const getPushPublicKey = createServerFn({ method: "GET" }).handler(async () => {
  const keys = await vapidKeys();
  return { publicKey: keys?.publicKey ?? null };
});

/** A test notification to one of the caller's own devices: the database returns it only if it is theirs. */
export const sendTestPush = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) => z.object({ endpoint: z.url().max(2000) }).parse(data))
  .handler(async ({ data, context }) => {
    const keys = await vapidKeys();
    if (!keys) return { sent: false };
    const own = await context.supabase
      .from("push_subscriptions")
      .select("endpoint, p256dh, auth")
      .eq("endpoint", data.endpoint)
      .maybeSingle();
    if (own.error || !own.data) return { sent: false };
    const profile = await context.supabase
      .from("profiles")
      .select("locale")
      .eq("id", context.userId)
      .maybeSingle();
    const text = pushText({
      locale: profile.data?.locale ?? "it",
      event: "test",
      org_name: null,
      input_label: null,
      streamhub_label: null,
    });
    const result = await sendPush(keys, own.data, {
      ...text,
      tag: "streamplus-test",
      url: "/altro/notifiche",
    });
    return { sent: result.sent };
  });

/**
 * Sends the notifications of an alert the database opened by itself (a command with no result,
 * a silent Agent), when no database webhook did it first. Any member who sees the alert may ask:
 * the database marks it as notified once, so asking twice sends nothing more.
 */
export const deliverAlertPush = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) => z.object({ alertId: z.uuid() }).parse(data))
  .handler(async ({ data, context }) => {
    // Read as the caller: the row comes back only if their role may see this alert.
    const seen = await context.supabase
      .from("alerts")
      .select("id, notified_at")
      .eq("id", data.alertId)
      .maybeSingle();
    if (seen.error || !seen.data || seen.data.notified_at) return { notified: 0 };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    try {
      return { notified: await notifyAlert(supabaseAdmin, data.alertId) };
    } catch {
      return { notified: 0 };
    }
  });
