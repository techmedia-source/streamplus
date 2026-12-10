import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect } from "react";

import { supabase } from "@/integrations/supabase/client";

import { ALERT_HISTORY_LIMIT, alertStatus, type AlertRow } from "./alerts";
import { deliverAlertPush } from "./push.functions";

const COLUMNS =
  "id, org_id, event, input_id, streamhub_id, input_label, streamhub_label, payload, opened_at, acknowledged_by, acknowledged_by_name, acknowledged_at, resolved_at";

export const alertsKey = (orgId: string) => ["alerts", orgId] as const;

/** Every open alert plus the most recent closed ones. The database returns only what the role may see. */
async function loadAlerts(orgId: string): Promise<AlertRow[]> {
  const [open, recent] = await Promise.all([
    supabase
      .from("alerts")
      .select(COLUMNS)
      .eq("org_id", orgId)
      .is("acknowledged_at", null)
      .is("resolved_at", null)
      .order("opened_at", { ascending: false })
      .limit(200),
    supabase
      .from("alerts")
      .select(COLUMNS)
      .eq("org_id", orgId)
      .order("opened_at", { ascending: false })
      .limit(ALERT_HISTORY_LIMIT),
  ]);
  if (open.error) throw open.error;
  if (recent.error) throw recent.error;
  const byId = new Map<string, AlertRow>();
  for (const row of [...open.data, ...recent.data]) byId.set(row.id, row);
  return [...byId.values()];
}

export function useAlerts(orgId: string | undefined) {
  return useQuery({
    queryKey: alertsKey(orgId ?? ""),
    queryFn: () => loadAlerts(orgId ?? ""),
    enabled: Boolean(orgId),
    staleTime: 30_000,
  });
}

/**
 * Keeps the alerts of the organization current without reloading: new and changed alerts patch
 * the list. Mounted once, by the frame, which also shows the number of open alerts.
 */
export function useAlertsRealtime(orgId: string | undefined) {
  const queryClient = useQueryClient();
  const deliver = useServerFn(deliverAlertPush);
  useEffect(() => {
    if (!orgId) return;
    const patch = (payload: { new: unknown; eventType?: string }) => {
      const row = payload.new as AlertRow & { notified_at?: string | null };
      if (!row.id) return;
      // An alert the database opened by itself has nobody to send its notifications: the first
      // open app that sees it asks the server to. The database lets them go out only once.
      if (payload.eventType === "INSERT" && !row.notified_at) {
        void deliver({ data: { alertId: row.id } }).catch(() => undefined);
      }
      queryClient.setQueryData<AlertRow[]>(alertsKey(orgId), (current) =>
        current ? [...current.filter((item) => item.id !== row.id), row] : current,
      );
    };
    const filter = `org_id=eq.${orgId}`;
    const channel = supabase
      .channel(`alerts-${orgId}-${Math.random().toString(36).slice(2)}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "alerts", filter }, patch)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "alerts", filter }, patch)
      .subscribe((status) => {
        // Whatever happened while the channel was not listening is read again.
        if (status === "SUBSCRIBED") void queryClient.invalidateQueries({ queryKey: alertsKey(orgId) });
      });
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [orgId, queryClient, deliver]);
}

export function openAlertCount(rows: readonly AlertRow[] | undefined): number {
  return rows ? rows.filter((row) => alertStatus(row) === "open").length : 0;
}

/** "Ci penso io": once per alert; the database refuses a second person. */
export function useAcknowledgeAlert(orgId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (alertId: string) => {
      const { error } = await supabase.rpc("acknowledge_alert", { _id: alertId });
      if (error) throw error;
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: alertsKey(orgId) }),
  });
}

export interface AlertRule {
  id: string;
  event: string;
  enabled: boolean;
  threshold: number | null;
  duration_s: number;
  notify_roles: string[];
}

export const alertRulesKey = (orgId: string) => ["alert-rules", orgId] as const;

export function useAlertRules(orgId: string) {
  return useQuery({
    queryKey: alertRulesKey(orgId),
    queryFn: async (): Promise<AlertRule[]> => {
      const { data, error } = await supabase
        .from("alert_rules")
        .select("id, event, enabled, threshold, duration_s, notify_roles")
        .eq("org_id", orgId);
      if (error) throw error;
      return data;
    },
    staleTime: 60_000,
  });
}

/** Owner and admin turn a rule on or off; the database refuses everyone else. */
export function useToggleAlertRule(orgId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, enabled }: { id: string; enabled: boolean }) => {
      const { data, error } = await supabase
        .from("alert_rules")
        .update({ enabled })
        .eq("id", id)
        .select("id");
      if (error) throw error;
      if (data.length === 0) throw { code: "forbidden" };
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: alertRulesKey(orgId) }),
  });
}
