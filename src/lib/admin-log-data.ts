import { useInfiniteQuery, useQuery } from "@tanstack/react-query";

import { supabase } from "@/integrations/supabase/client";

import type { AdminLogFilters, AdminLogRow } from "./admin-log";
import { LOG_EXPORT_MAX_ROWS, LOG_EXPORT_PAGE_SIZE, LOG_PAGE_SIZE, logRange } from "./command-log";
import type { LogUser } from "./command-log-data";

interface Cursor {
  before: string;
  beforeId: string;
}

/**
 * One page of the administration log, newest first. The database returns only what the caller may
 * read, with the same scope as the commands, and hides email addresses from everyone but owner
 * and admin.
 */
async function fetchAdminPage(
  orgId: string,
  filters: AdminLogFilters,
  cursor: Cursor | null,
  limit: number,
): Promise<AdminLogRow[]> {
  const range = logRange(filters.from, filters.to);
  const { data, error } = await supabase.rpc("list_admin_log", {
    _org: orgId,
    _limit: limit,
    ...(range.from ? { _from: range.from } : {}),
    ...(range.to ? { _to: range.to } : {}),
    ...(filters.user ? { _user: filters.user } : {}),
    ...(filters.action ? { _action: filters.action } : {}),
    ...(filters.search ? { _search: filters.search } : {}),
    ...(cursor ? { _before: cursor.before, _before_id: cursor.beforeId } : {}),
  });
  if (error) throw error;
  return data as AdminLogRow[];
}

const nextCursor = (page: AdminLogRow[], size: number): Cursor | null => {
  const last = page[page.length - 1];
  return last && page.length >= size ? { before: last.created_at, beforeId: last.id } : null;
};

export function useAdminLog(orgId: string, filters: AdminLogFilters) {
  return useInfiniteQuery({
    queryKey: ["admin-log", orgId, filters] as const,
    queryFn: ({ pageParam }) => fetchAdminPage(orgId, filters, pageParam, LOG_PAGE_SIZE),
    initialPageParam: null as Cursor | null,
    getNextPageParam: (page) => nextCursor(page, LOG_PAGE_SIZE),
  });
}

export async function fetchAdminLogForExport(
  orgId: string,
  filters: AdminLogFilters,
): Promise<{ rows: AdminLogRow[]; truncated: boolean }> {
  const rows: AdminLogRow[] = [];
  let cursor: Cursor | null = null;
  for (;;) {
    const page = await fetchAdminPage(orgId, filters, cursor, LOG_EXPORT_PAGE_SIZE);
    rows.push(...page);
    cursor = nextCursor(page, LOG_EXPORT_PAGE_SIZE);
    if (!cursor) return { rows, truncated: false };
    if (rows.length >= LOG_EXPORT_MAX_ROWS) return { rows, truncated: true };
  }
}

/** People who changed something in the organization's settings, former members included. */
export function useAdminLogUsers(orgId: string, enabled: boolean) {
  return useQuery({
    queryKey: ["admin-log-users", orgId] as const,
    queryFn: async (): Promise<LogUser[]> => {
      const { data, error } = await supabase.rpc("list_admin_log_users", { _org: orgId });
      if (error) throw error;
      return data as LogUser[];
    },
    enabled,
    staleTime: 60_000,
  });
}
