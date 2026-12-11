import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAccess } from "@/components/account/access-context";
import { canViewMap, type PositionRow } from "./map";

export const positionKey = (org: string, user: string) => ["positions", org, user] as const;
/** Reads and Realtime both use the person's session; RLS filters coordinates, not just markers. */
export function usePositions(orgId: string) {
  const { userId, current } = useAccess();
  const enabled = canViewMap(current?.role);
  const qc = useQueryClient();
  const key = positionKey(orgId, userId);
  const query = useQuery({
    queryKey: key,
    enabled,
    queryFn: async (): Promise<PositionRow[]> => {
      const { data, error } = await supabase.from("input_positions").select("*").eq("org_id", orgId);
      if (error) throw error;
      return data;
    },
    refetchInterval: 30_000,
  });
  useEffect(() => {
    if (!enabled) return;
    const patch = ({ new: value }: { new: unknown }) => {
      const row = value as PositionRow;
      if (!row.input_id) return;
      qc.setQueryData<PositionRow[]>(positionKey(orgId, userId), (rows) =>
        rows ? [...rows.filter((p) => p.input_id !== row.input_id), row] : rows);
    };
    let joined = false;
    const channel = supabase.channel(`positions-${orgId}-${userId}-${Math.random().toString(36).slice(2)}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "input_positions", filter: `org_id=eq.${orgId}` }, patch)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "input_positions", filter: `org_id=eq.${orgId}` }, patch)
      .subscribe((status) => {
        if (status !== "SUBSCRIBED") return;
        if (joined) void qc.invalidateQueries({ queryKey: positionKey(orgId, userId) });
        joined = true;
      });
    return () => { void supabase.removeChannel(channel); };
  }, [orgId, userId, enabled, qc]);
  return { ...query, data: enabled ? query.data : undefined };
}
