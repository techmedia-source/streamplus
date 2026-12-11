import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";

import {
  parsePreviewFrame,
  PREVIEW_EVENT,
  previewTopic,
  type AudioLevel,
} from "@/contracts/agent-contract";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";

import { LINK_CHART_WINDOW_MS, linkSeries } from "./link-samples";
import { WATCH_SESSION_RENEW_MS } from "./watch-sessions";

/** A live preview frame older than this is no longer shown as live. */
export const LIVE_FRAME_MAX_AGE_MS = 5_000;
/** The link chart reads new samples this often. */
const LINK_SAMPLES_REFRESH_MS = 4_000;
/** Commands of an input kept on screen. */
export const COMMAND_LOG_SIZE = 5;

export type CommandRow = Pick<
  Database["public"]["Tables"]["commands"]["Row"],
  "id" | "type" | "status" | "error" | "params" | "created_at" | "expires_at" | "result" | "late_result"
>;
const COMMAND_COLUMNS = "id, type, status, error, params, created_at, expires_at, result, late_result";

export function isLiveFrameFresh(receivedAt: number | null, now: number): boolean {
  return receivedAt !== null && now - receivedAt <= LIVE_FRAME_MAX_AGE_MS;
}

/**
 * While the detail of an input is open, tells the Agent somebody is watching it: one row in
 * `watch_sessions`, renewed every 10 seconds (the database sets the 20-second expiry) and deleted
 * on the way out.
 */
export function useWatchSession(inputId: string, userId: string) {
  useEffect(() => {
    const renew = () =>
      void supabase
        .from("watch_sessions")
        .upsert({ user_id: userId, input_id: inputId }, { onConflict: "user_id,input_id" })
        .then(() => undefined);
    renew();
    const id = window.setInterval(renew, WATCH_SESSION_RENEW_MS);
    return () => {
      window.clearInterval(id);
      void supabase
        .from("watch_sessions")
        .delete()
        .eq("user_id", userId)
        .eq("input_id", inputId)
        .then(() => undefined);
    };
  }, [inputId, userId]);
}

export interface LivePreview {
  /** Data URL of the last frame. */
  src: string;
  audioLevels: AudioLevel[];
  receivedAt: number;
}

/** Last frame received on the private Broadcast topic `preview:{input_id}`. */
export function useLivePreview(inputId: string): LivePreview | null {
  const [preview, setPreview] = useState<LivePreview | null>(null);
  useEffect(() => {
    setPreview(null);
    let active = true;
    let channel: ReturnType<typeof supabase.channel> | null = null;
    void supabase.realtime.setAuth().then(() => {
      if (!active) return;
      channel = supabase
        .channel(previewTopic(inputId), { config: { private: true } })
        .on("broadcast", { event: PREVIEW_EVENT }, (message) => {
          const frame = parsePreviewFrame(message["payload"]);
          if (!frame) return;
          setPreview({
            src: `data:image/jpeg;base64,${frame.jpeg_base64}`,
            audioLevels: frame.audio_levels,
            receivedAt: Date.now(),
          });
        })
        .subscribe();
    });
    return () => {
      active = false;
      if (channel) void supabase.removeChannel(channel);
    };
  }, [inputId]);
  return preview;
}

/** Link samples of the last 5 minutes, one series per link. */
export function useLinkSeries(inputId: string, now: number) {
  const query = useQuery({
    queryKey: ["link-samples", inputId] as const,
    queryFn: async () => {
      const since = new Date(Date.now() - LINK_CHART_WINDOW_MS).toISOString();
      const { data, error } = await supabase
        .from("link_samples")
        .select("ts, link_name, rtt_ms, loss_pct")
        .eq("input_id", inputId)
        .gte("ts", since)
        .order("ts")
        .limit(1000);
      if (error) throw error;
      return data;
    },
    refetchInterval: LINK_SAMPLES_REFRESH_MS,
  });
  // The window slides with the clock, in steps of 5 seconds.
  const step = Math.floor(now / 5_000) * 5_000;
  const series = useMemo(() => linkSeries(query.data ?? [], step + 5_000), [query.data, step]);
  return { series, isPending: query.isPending, isError: query.isError };
}

const commandsKey = (inputId: string) => ["commands", inputId] as const;

function upsertCommand(rows: CommandRow[], row: CommandRow): CommandRow[] {
  const next = rows.some((item) => item.id === row.id)
    ? rows.map((item) => (item.id === row.id ? { ...item, ...row } : item))
    : [row, ...rows];
  return next
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .slice(0, COMMAND_LOG_SIZE);
}

/**
 * Last commands of an input, kept current by Realtime, and the way to send one: a row in
 * `commands`. Nothing about the live is changed here: the app waits for the real data.
 */
export function useInputCommands(input: { id: string; org_id: string; streamhub_id: string }) {
  const queryClient = useQueryClient();
  const key = commandsKey(input.id);

  const query = useQuery({
    queryKey: key,
    queryFn: async (): Promise<CommandRow[]> => {
      const { data, error } = await supabase
        .from("commands")
        .select(COMMAND_COLUMNS)
        .eq("input_id", input.id)
        .order("created_at", { ascending: false })
        .limit(COMMAND_LOG_SIZE);
      if (error) throw error;
      return data;
    },
  });

  useEffect(() => {
    const onChange = (payload: { new: unknown }) => {
      const row = payload.new as Partial<CommandRow>;
      if (!row?.id || !row.type || !row.status || !row.created_at || !row.expires_at) return;
      const command: CommandRow = {
        id: row.id,
        type: row.type,
        status: row.status,
        error: row.error ?? null,
        result: row.result ?? null,
        late_result: row.late_result ?? null,
        params: row.params ?? {},
        created_at: row.created_at,
        expires_at: row.expires_at,
      };
      queryClient.setQueryData<CommandRow[]>(commandsKey(input.id), (current) =>
        upsertCommand(current ?? [], command),
      );
    };
    const filter = `input_id=eq.${input.id}`;
    const channel = supabase
      .channel(`commands-${input.id}-${Math.random().toString(36).slice(2)}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "commands", filter }, onChange)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "commands", filter }, onChange)
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [input.id, queryClient]);

  const send = useMutation({
    mutationFn: async ({ type, params }: { type: string; params?: Record<string, number> }) => {
      const { data, error } = await supabase
        .from("commands")
        .insert({
          org_id: input.org_id,
          streamhub_id: input.streamhub_id,
          input_id: input.id,
          type,
          params: params ?? {},
        })
        .select(COMMAND_COLUMNS)
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: (command) => {
      queryClient.setQueryData<CommandRow[]>(key, (current) => upsertCommand(current ?? [], command));
    },
  });

  return { commands: query.data ?? [], send };
}
