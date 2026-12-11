import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";

import type { RouteParams } from "@/contracts/agent-contract";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";

import { COMMAND_LOG_SIZE } from "./input-live";
import { ROUTE_COMMANDS } from "./routing";

export type OutputRow = Pick<
  Database["public"]["Tables"]["outputs"]["Row"],
  | "id"
  | "streamhub_id"
  | "kind"
  | "hub_key"
  | "name"
  | "custom_name"
  | "status"
  | "input_id"
  | "lockstate"
  | "mode"
  | "message"
  | "present"
>;
const OUTPUT_COLUMNS =
  "id, streamhub_id, kind, hub_key, name, custom_name, status, input_id, lockstate, mode, message, present";

/** Safety net behind Realtime: picks up removed rows and anything missed while offline. */
const OUTPUTS_RESYNC_MS = 30_000;

const outputsKey = (orgId: string) => ["live", orgId, "outputs"] as const;

/** Outputs of one organization: read once, then kept current row by row by Realtime. */
export function useLiveOutputs(orgId: string) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: outputsKey(orgId),
    queryFn: async (): Promise<OutputRow[]> => {
      const { data, error } = await supabase
        .from("outputs")
        .select(OUTPUT_COLUMNS)
        .eq("org_id", orgId);
      if (error) throw error;
      return data;
    },
    refetchInterval: OUTPUTS_RESYNC_MS,
  });

  useEffect(() => {
    const onChange = (payload: { new: unknown }) => {
      const row = payload.new as Partial<OutputRow>;
      if (!row?.id || !row.streamhub_id || !row.kind || row.hub_key === undefined) return;
      const output: OutputRow = {
        id: row.id,
        streamhub_id: row.streamhub_id,
        kind: row.kind,
        hub_key: row.hub_key,
        name: row.name ?? null,
        custom_name: row.custom_name ?? null,
        status: row.status ?? 0,
        input_id: row.input_id ?? null,
        lockstate: row.lockstate ?? false,
        mode: row.mode ?? null,
        message: row.message ?? null,
        present: row.present ?? true,
      };
      queryClient.setQueryData<OutputRow[]>(outputsKey(orgId), (current) => {
        if (!current) return current;
        return current.some((item) => item.id === output.id)
          ? current.map((item) => (item.id === output.id ? output : item))
          : [...current, output];
      });
    };
    const filter = `org_id=eq.${orgId}`;
    let subscribedOnce = false;
    const channel = supabase
      .channel(`outputs-${orgId}-${Math.random().toString(36).slice(2)}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "outputs", filter }, onChange)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "outputs", filter }, onChange)
      .subscribe((status) => {
        if (status !== "SUBSCRIBED") return;
        if (subscribedOnce) void queryClient.invalidateQueries({ queryKey: outputsKey(orgId) });
        subscribedOnce = true;
      });
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [orgId, queryClient]);

  return query;
}

export type RouteCommandRow = Pick<
  Database["public"]["Tables"]["commands"]["Row"],
  "id" | "type" | "status" | "error" | "params" | "created_at" | "expires_at" | "input_id" | "result" | "late_result"
>;
const ROUTE_COLUMNS = "id, type, status, error, params, created_at, expires_at, input_id, result, late_result";

const routesKey = (orgId: string) => ["route-commands", orgId] as const;

function upsertRoute(rows: RouteCommandRow[], row: RouteCommandRow): RouteCommandRow[] {
  const next = rows.some((item) => item.id === row.id)
    ? rows.map((item) => (item.id === row.id ? { ...item, ...row } : item))
    : [row, ...rows];
  return next.sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, COMMAND_LOG_SIZE);
}

/**
 * Last route commands of the organization, kept current by Realtime, and the way to send one: a
 * row in `commands`. The matrix itself changes only when the real data of the output arrives.
 */
export function useRouteCommands(orgId: string) {
  const queryClient = useQueryClient();
  const key = routesKey(orgId);

  const query = useQuery({
    queryKey: key,
    queryFn: async (): Promise<RouteCommandRow[]> => {
      const { data, error } = await supabase
        .from("commands")
        .select(ROUTE_COLUMNS)
        .eq("org_id", orgId)
        .in("type", [...ROUTE_COMMANDS])
        .order("created_at", { ascending: false })
        .limit(COMMAND_LOG_SIZE);
      if (error) throw error;
      return data;
    },
  });

  useEffect(() => {
    const onChange = (payload: { new: unknown }) => {
      const row = payload.new as Partial<RouteCommandRow>;
      if (!row?.id || !row.type || !row.status || !row.created_at || !row.expires_at) return;
      if (!ROUTE_COMMANDS.includes(row.type)) return;
      const command: RouteCommandRow = {
        id: row.id,
        type: row.type,
        status: row.status,
        error: row.error ?? null,
        result: row.result ?? null,
        late_result: row.late_result ?? null,
        params: row.params ?? {},
        created_at: row.created_at,
        expires_at: row.expires_at,
        input_id: row.input_id ?? null,
      };
      queryClient.setQueryData<RouteCommandRow[]>(routesKey(orgId), (current) =>
        upsertRoute(current ?? [], command),
      );
    };
    const filter = `org_id=eq.${orgId}`;
    const channel = supabase
      .channel(`routes-${orgId}-${Math.random().toString(36).slice(2)}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "commands", filter }, onChange)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "commands", filter }, onChange)
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [orgId, queryClient]);

  const send = useMutation({
    mutationFn: async (route: {
      type: string;
      streamhubId: string;
      inputId: string;
      outputId: string;
    }) => {
      const { data, error } = await supabase
        .from("commands")
        .insert({
          org_id: orgId,
          streamhub_id: route.streamhubId,
          input_id: route.inputId,
          type: route.type,
          params: { output_id: route.outputId } satisfies RouteParams,
        })
        .select(ROUTE_COLUMNS)
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: (command) => {
      queryClient.setQueryData<RouteCommandRow[]>(key, (current) =>
        upsertRoute(current ?? [], command),
      );
    },
  });

  return { commands: query.data ?? [], send };
}
