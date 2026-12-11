import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";

import { supabase } from "@/integrations/supabase/client";

import { ALERT_HISTORY_LIMIT, type AlertEventKinds, type AlertRow, type RuleValues } from "./alerts";

const COLUMNS =
  "id, org_id, event, input_id, streamhub_id, input_label, streamhub_label, payload, opened_at, acknowledged_by, acknowledged_by_name, acknowledged_at, resolved_at, resolved_by_name, silenced_at, silenced_by_name, close_note";

export const alertsKey = (orgId: string) => ["alerts", orgId] as const;

/** Every open alert plus the most recent closed ones. The database returns only what the role may see. */
async function loadAlerts(orgId: string): Promise<AlertRow[]> {
  const [open, recent] = await Promise.all([
    supabase
      .from("alerts")
      .select(COLUMNS)
      .eq("org_id", orgId)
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
  useEffect(() => {
    if (!orgId) return;
    const patch = (payload: { new: unknown }) => {
      const row = payload.new as AlertRow;
      if (!row.id) return;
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
  }, [orgId, queryClient]);
}

/** "Ci penso io": once per alert; the database refuses a second person. The alert stays open. */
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

/**
 * Silencing or closing by hand, with a note: owner, admin and regia; the database decides which
 * of the two it is, refuses everyone else and keeps the name.
 */
export function useCloseAlert(orgId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ alertId, note }: { alertId: string; note: string }) => {
      const { error } = await supabase.rpc("close_alert", { _id: alertId, _note: note });
      if (error) throw error;
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: alertsKey(orgId) }),
  });
}

/** Which events last, from the one table that says it; it changes only with a database migration. */
export function useAlertEventKinds() {
  return useQuery({
    queryKey: ["alert-event-kinds"],
    queryFn: async (): Promise<AlertEventKinds> => {
      const { data, error } = await supabase.from("alert_event_kinds").select("event, lasting");
      if (error) throw error;
      return new Map(data.map((row) => [row.event, row.lasting]));
    },
    staleTime: Infinity,
  });
}

export interface AlertRule {
  id: string;
  event: string;
  enabled: boolean;
  threshold: number | null;
  duration_s: number;
  /** Time window as the database returns it (HH:MM:SS); both empty: active all day. */
  active_from: string | null;
  active_to: string | null;
  notify_roles: string[];
}

export const alertRulesKey = (orgId: string) => ["alert-rules", orgId] as const;

export function useAlertRules(orgId: string) {
  return useQuery({
    queryKey: alertRulesKey(orgId),
    queryFn: async (): Promise<AlertRule[]> => {
      const { data, error } = await supabase
        .from("alert_rules")
        .select("id, event, enabled, threshold, duration_s, active_from, active_to, notify_roles")
        .eq("org_id", orgId);
      if (error) throw error;
      return data;
    },
    staleTime: 60_000,
  });
}

/**
 * Owner and admin change a rule; the database refuses everyone else, values outside the limits
 * and switching off the rules that are always on, and writes the change to the log.
 */
export function useUpdateAlertRule(orgId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, values }: { id: string; values: RuleValues }) => {
      const { data, error } = await supabase
        .from("alert_rules")
        .update({ ...values, notify_roles: values.notify_roles as never })
        .eq("id", id)
        .select("id");
      if (error) throw error;
      if (data.length === 0) throw { code: "forbidden" };
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: alertRulesKey(orgId) }),
  });
}
