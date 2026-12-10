import { useInfiniteQuery, useQuery } from "@tanstack/react-query";

import { supabase } from "@/integrations/supabase/client";

import {
  LOG_EXPORT_MAX_ROWS,
  LOG_EXPORT_PAGE_SIZE,
  LOG_PAGE_SIZE,
  logRange,
  type LogFilters,
  type LogRow,
} from "./command-log";

interface Cursor {
  before: string;
  beforeId: string;
}

/**
 * One page of the command log, newest first. The database returns only what the caller may read:
 * everything to owner, admin and regia, their own commands to an operator, nothing to a viewer.
 */
async function fetchLogPage(
  orgId: string,
  filters: LogFilters,
  cursor: Cursor | null,
  limit: number,
): Promise<LogRow[]> {
  const range = logRange(filters.from, filters.to);
  const { data, error } = await supabase.rpc("list_command_log", {
    _org: orgId,
    _limit: limit,
    ...(range.from ? { _from: range.from } : {}),
    ...(range.to ? { _to: range.to } : {}),
    ...(filters.user ? { _user: filters.user } : {}),
    ...(filters.input ? { _input: filters.input } : {}),
    ...(filters.type ? { _type: filters.type } : {}),
    ...(filters.phase ? { _phase: filters.phase } : {}),
    ...(filters.search ? { _search: filters.search } : {}),
    ...(cursor ? { _before: cursor.before, _before_id: cursor.beforeId } : {}),
  });
  if (error) throw error;
  // The generated types call every column present; several are empty in real rows.
  return data as LogRow[];
}

const nextCursor = (page: LogRow[], size: number): Cursor | null => {
  const last = page[page.length - 1];
  return last && page.length >= size ? { before: last.created_at, beforeId: last.id } : null;
};

export function useCommandLog(orgId: string, filters: LogFilters) {
  return useInfiniteQuery({
    queryKey: ["command-log", orgId, filters] as const,
    queryFn: ({ pageParam }) => fetchLogPage(orgId, filters, pageParam, LOG_PAGE_SIZE),
    initialPageParam: null as Cursor | null,
    getNextPageParam: (page) => nextCursor(page, LOG_PAGE_SIZE),
  });
}

/** Every row matching the filters, for the export; `truncated` when the log is longer than the cap. */
export async function fetchLogForExport(
  orgId: string,
  filters: LogFilters,
): Promise<{ rows: LogRow[]; truncated: boolean }> {
  const rows: LogRow[] = [];
  let cursor: Cursor | null = null;
  for (;;) {
    const page = await fetchLogPage(orgId, filters, cursor, LOG_EXPORT_PAGE_SIZE);
    rows.push(...page);
    cursor = nextCursor(page, LOG_EXPORT_PAGE_SIZE);
    if (!cursor) return { rows, truncated: false };
    if (rows.length >= LOG_EXPORT_MAX_ROWS) return { rows, truncated: true };
  }
}

export interface LogUser {
  user_id: string;
  user_name: string | null;
  user_email: string | null;
}

/** People who sent commands in the organization, former members included. */
export function useLogUsers(orgId: string, enabled: boolean) {
  return useQuery({
    queryKey: ["command-log-users", orgId] as const,
    queryFn: async (): Promise<LogUser[]> => {
      const { data, error } = await supabase.rpc("list_command_log_users", { _org: orgId });
      if (error) throw error;
      return data as LogUser[];
    },
    enabled,
    staleTime: 60_000,
  });
}

export interface LogInput {
  id: string;
  custom_name: string | null;
  display_name: string | null;
  hub_index: number;
}

export function useLogInputs(orgId: string) {
  return useQuery({
    queryKey: ["command-log-inputs", orgId] as const,
    queryFn: async (): Promise<LogInput[]> => {
      const { data, error } = await supabase
        .from("inputs")
        .select("id, custom_name, display_name, hub_index")
        .eq("org_id", orgId)
        .order("hub_index");
      if (error) throw error;
      return data;
    },
    staleTime: 60_000,
  });
}
