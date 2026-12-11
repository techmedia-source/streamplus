import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";

import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";

import { PREVIEW_BUCKET, previewPath } from "./inputs";
import { thresholdsFrom } from "./quality";

export type InputRow = Database["public"]["Tables"]["inputs"]["Row"];
export interface HubRow {
  id: string;
  name: string;
  status: string;
  is_simulated: boolean;
}
export interface AgentRow {
  id: string;
  streamhub_id: string;
  last_seen_at: string | null;
  /** Time of the last successful StreamHub poll: the freshness of the StreamHub's inputs. */
  last_poll_at: string | null;
  hub_status: string | null;
  hub_last_error: string | null;
  status: string;
  /** The Agent runs in test mode: it executes no command. Null until it says so. */
  dry_run: boolean | null;
}
export interface LiveBoard {
  hubs: HubRow[];
  inputs: InputRow[];
}

/** Safety net behind Realtime: picks up removed rows and anything missed while offline. */
const BOARD_RESYNC_MS = 30_000;
/** Agent heartbeats are also read on an interval, so a silent Realtime never hides an alarm. */
const AGENTS_RESYNC_MS = 5_000;

export const boardKey = (orgId: string) => ["live", orgId, "board"] as const;
export const agentsKey = (orgId: string) => ["live", orgId, "agents"] as const;

const AGENT_COLUMNS =
  "id, streamhub_id, last_seen_at, last_poll_at, hub_status, hub_last_error, status, dry_run";

/** Open Realtime channels by organization, shared by every `useLiveBoard` on screen. */
const liveChannels = new Map<string, { users: number; stop: () => void }>();

function releaseLiveChannel(orgId: string) {
  const entry = liveChannels.get(orgId);
  if (!entry) return;
  entry.users -= 1;
  if (entry.users > 0) return;
  entry.stop();
  liveChannels.delete(orgId);
}

function upsert<T extends { id: string }>(rows: T[], row: T): T[] {
  const index = rows.findIndex((item) => item.id === row.id);
  if (index === -1) return [...rows, row];
  const next = [...rows];
  next[index] = { ...rows[index], ...row };
  return next;
}

/**
 * Inputs, StreamHubs and Agents of one organization. Read once, then kept current row by row by
 * Supabase Realtime: the list is never reloaded while it is on screen.
 */
export function useLiveBoard(orgId: string) {
  const queryClient = useQueryClient();

  const board = useQuery({
    queryKey: boardKey(orgId),
    queryFn: async (): Promise<LiveBoard> => {
      const [hubs, inputs] = await Promise.all([
        supabase
          .from("streamhubs")
          .select("id, name, status, is_simulated")
          .eq("org_id", orgId)
          .order("name"),
        supabase.from("inputs").select("*").eq("org_id", orgId).order("hub_index"),
      ]);
      if (hubs.error) throw hubs.error;
      if (inputs.error) throw inputs.error;
      return { hubs: hubs.data, inputs: inputs.data };
    },
    refetchInterval: BOARD_RESYNC_MS,
  });

  const agents = useQuery({
    queryKey: agentsKey(orgId),
    queryFn: async (): Promise<AgentRow[]> => {
      const { data, error } = await supabase
        .from("agents")
        .select(AGENT_COLUMNS)
        .eq("org_id", orgId);
      if (error) throw error;
      return data;
    },
    refetchInterval: AGENTS_RESYNC_MS,
  });

  useEffect(() => {
    const filter = `org_id=eq.${orgId}`;
    const onInput = (payload: { new: unknown }) => {
      const row = payload.new as InputRow;
      if (!row?.id) return;
      queryClient.setQueryData<LiveBoard>(boardKey(orgId), (current) =>
        current ? { ...current, inputs: upsert(current.inputs, row) } : current,
      );
    };
    const onAgent = (payload: { new: unknown }) => {
      const row = payload.new as Partial<AgentRow>;
      if (!row?.id || !row.streamhub_id) return;
      const agent: AgentRow = {
        id: row.id,
        streamhub_id: row.streamhub_id,
        last_seen_at: row.last_seen_at ?? null,
        last_poll_at: row.last_poll_at ?? null,
        hub_status: row.hub_status ?? null,
        hub_last_error: row.hub_last_error ?? null,
        status: row.status ?? "offline",
        dry_run: row.dry_run ?? null,
      };
      queryClient.setQueryData<AgentRow[]>(agentsKey(orgId), (current) =>
        current ? upsert(current, agent) : current,
      );
    };

    // The frame (living logo) and the section on screen read the same organization: one channel.
    const shared = liveChannels.get(orgId);
    if (shared) {
      shared.users += 1;
      return () => releaseLiveChannel(orgId);
    }

    let subscribedOnce = false;
    const channel = supabase
      .channel(`live-${orgId}-${Math.random().toString(36).slice(2)}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "inputs", filter }, onInput)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "inputs", filter }, onInput)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "agents", filter }, onAgent)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "agents", filter }, onAgent)
      .subscribe((status) => {
        if (status !== "SUBSCRIBED") return;
        // After a reconnection, read once more to recover what happened while disconnected.
        if (subscribedOnce) {
          void queryClient.invalidateQueries({ queryKey: boardKey(orgId) });
          void queryClient.invalidateQueries({ queryKey: agentsKey(orgId) });
        }
        subscribedOnce = true;
      });
    liveChannels.set(orgId, { users: 1, stop: () => void supabase.removeChannel(channel) });
    return () => releaseLiveChannel(orgId);
  }, [orgId, queryClient]);

  return { board, agents };
}

/** Ids of the inputs assigned to the signed-in person in this organization. */
export function useMyInputs(orgId: string, userId: string) {
  const query = useQuery({
    queryKey: ["live", orgId, "mine", userId] as const,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("input_assignments")
        .select("input_id")
        .eq("org_id", orgId)
        .eq("user_id", userId);
      if (error) throw error;
      return data.map((row) => row.input_id);
    },
    refetchInterval: BOARD_RESYNC_MS,
  });
  return useMemo(() => new Set(query.data ?? []), [query.data]);
}

export function useQualityThresholds(orgId: string) {
  const query = useQuery({
    queryKey: ["quality-settings", orgId] as const,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("org_quality_settings")
        .select("*")
        .eq("org_id", orgId)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
    staleTime: 60_000,
  });
  return useMemo(() => thresholdsFrom(query.data), [query.data]);
}

async function fetchPreview(orgId: string, inputId: string, version: string): Promise<Blob | null> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) return null;
  // The bucket is private: the file is read with the person's own session, and the time the
  // file was written is the cache-busting parameter.
  const url = `${import.meta.env["VITE_SUPABASE_URL"]}/storage/v1/object/authenticated/${PREVIEW_BUCKET}/${previewPath(orgId, inputId)}?v=${encodeURIComponent(version)}`;
  const response = await fetch(url, {
    headers: {
      Authorization: `Bearer ${token}`,
      apikey: import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"],
    },
  });
  if (!response.ok) return null;
  const blob = await response.blob();
  return blob.type.startsWith("image/") ? blob : null;
}

/**
 * Address of the current preview image of an input, or null when there is none to show. The
 * previous image stays on screen while the next one loads.
 */
export function useInputPreview(
  orgId: string,
  inputId: string,
  previewUpdatedAt: string | null,
  fresh: boolean,
): string | null {
  const enabled = fresh && previewUpdatedAt !== null;
  const query = useQuery({
    queryKey: ["preview", orgId, inputId, previewUpdatedAt] as const,
    queryFn: () => fetchPreview(orgId, inputId, previewUpdatedAt ?? ""),
    enabled,
    staleTime: Infinity,
    gcTime: 10_000,
    retry: false,
    placeholderData: (previous) => previous,
  });
  const blob = enabled ? (query.data ?? null) : null;
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!blob) {
      setUrl(null);
      return;
    }
    const next = URL.createObjectURL(blob);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [blob]);
  return url;
}
