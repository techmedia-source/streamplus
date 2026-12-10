import { createClient } from "@supabase/supabase-js";
import { createFileRoute } from "@tanstack/react-router";

import type { Database } from "@/integrations/supabase/types";
import { dispatchAlert, parseDispatchBody } from "@/lib/alert-dispatch.server";

const reply = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

/**
 * dispatch-alerts: the StreamPlus Agent (or a database webhook on a new alert) posts here.
 *
 *   POST { org_id, event, input_id?, payload? }           evaluate the rule, open the alert, notify
 *        payload.resolved = true                          close the open alert of that subject
 *        payload.key                                      subject when it is not the input (an output id)
 *        payload.value / payload.duration_s               what the rule's threshold and duration read
 *   POST { type: "INSERT", table: "alerts", record }      notify an alert the database opened itself
 *
 * The caller sends the organization's service key as `Authorization: Bearer`. The handler holds
 * no key of its own: it talks to the database with the caller's key, and the database lets only
 * the service role open, close and claim alerts. Nothing private is returned.
 */
export const Route = createFileRoute("/api/public/dispatch-alerts")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const url = process.env["SUPABASE_URL"];
        const token = (request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
        if (!url) return reply({ error: "not_configured" }, 503);
        if (token.length < 20) return reply({ error: "unauthorized" }, 401);

        let body: unknown;
        try {
          body = await request.json();
        } catch {
          return reply({ error: "invalid_body" }, 400);
        }
        const parsed = parseDispatchBody(body);
        if (!parsed) return reply({ error: "invalid_body" }, 400);

        const db = createClient<Database>(url, token, {
          auth: { persistSession: false, autoRefreshToken: false },
        });
        try {
          const result = await dispatchAlert(db, parsed);
          return reply({
            opened: result.opened,
            resolved: result.resolved,
            alert_id: result.alertId,
            notified: result.notified,
          });
        } catch {
          // Any key that is not the service key is refused by the database.
          return reply({ error: "forbidden" }, 403);
        }
      },
    },
  },
});
