import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";

import { supabase } from "@/integrations/supabase/client";

import { agentsKey, boardKey } from "./live-data";
import type { OrgRole } from "./roles";

export interface SettingsHub {
  id: string;
  name: string;
  location: string | null;
  firmware_version: string | null;
  /** The firmware version an owner or admin approved; commands flow only when it matches. */
  firmware_approved: string | null;
  api_version: string | null;
  is_simulated: boolean;
}
export interface SettingsAgent {
  id: string;
  streamhub_id: string;
  version: string | null;
  last_seen_at: string | null;
  last_poll_at: string | null;
  hub_status: string | null;
  registered_at: string;
  revoked_at: string | null;
  /** The Agent runs in test mode: it executes no command. */
  dry_run: boolean | null;
}

/** While a settings page is open, the state of the Agents is read again this often. */
const SETTINGS_RESYNC_MS = 3_000;

export const settingsHubsKey = (orgId: string) => ["settings", orgId, "hubs"] as const;

/** StreamHubs of the organization with their Agent, for the settings and the install procedure. */
export function useSettingsHubs(orgId: string) {
  return useQuery({
    queryKey: settingsHubsKey(orgId),
    queryFn: async (): Promise<{ hubs: SettingsHub[]; agents: SettingsAgent[] }> => {
      const [hubs, agents] = await Promise.all([
        supabase
          .from("streamhubs")
          .select("id, name, location, firmware_version, firmware_approved, api_version, is_simulated")
          .eq("org_id", orgId)
          .order("name"),
        supabase
          .from("agents")
          .select(
            "id, streamhub_id, version, last_seen_at, last_poll_at, hub_status, registered_at, revoked_at, dry_run",
          )
          .eq("org_id", orgId),
      ]);
      if (hubs.error) throw hubs.error;
      if (agents.error) throw agents.error;
      return { hubs: hubs.data, agents: agents.data };
    },
    refetchInterval: SETTINGS_RESYNC_MS,
  });
}

/** After a change in the settings, every list that shows StreamHubs, Agents or names reads again. */
export function useRefreshSettings(orgId: string) {
  const queryClient = useQueryClient();
  return useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["settings", orgId] }),
      queryClient.invalidateQueries({ queryKey: boardKey(orgId) }),
      queryClient.invalidateQueries({ queryKey: agentsKey(orgId) }),
      queryClient.invalidateQueries({ queryKey: ["live", orgId] }),
      queryClient.invalidateQueries({ queryKey: ["command-log-inputs", orgId] }),
    ]);
  }, [orgId, queryClient]);
}

export interface NamedInput {
  id: string;
  streamhub_id: string;
  hub_index: number;
  display_name: string | null;
  custom_name: string | null;
}
export interface NamedOutput {
  id: string;
  streamhub_id: string;
  kind: "sdi" | "ndi" | "ip";
  hub_key: string;
  name: string | null;
  custom_name: string | null;
}

export const settingsNamesKey = (orgId: string) => ["settings", orgId, "names"] as const;

export function useSettingsNames(orgId: string) {
  return useQuery({
    queryKey: settingsNamesKey(orgId),
    queryFn: async (): Promise<{ inputs: NamedInput[]; outputs: NamedOutput[] }> => {
      const [inputs, outputs] = await Promise.all([
        supabase
          .from("inputs")
          .select("id, streamhub_id, hub_index, display_name, custom_name")
          .eq("org_id", orgId)
          .order("hub_index"),
        supabase
          .from("outputs")
          .select("id, streamhub_id, kind, hub_key, name, custom_name")
          .eq("org_id", orgId)
          .order("kind")
          .order("hub_key"),
      ]);
      if (inputs.error) throw inputs.error;
      if (outputs.error) throw outputs.error;
      return { inputs: inputs.data, outputs: outputs.data };
    },
  });
}

export interface Operator {
  user_id: string;
  name: string | null;
}

export const operatorsKey = (orgId: string) => ["settings", orgId, "operators"] as const;
export const assignmentsKey = (orgId: string) => ["settings", orgId, "assignments"] as const;

/** Members with the operator role: the only ones whose commands depend on assignments. */
export function useOperators(orgId: string) {
  return useQuery({
    queryKey: operatorsKey(orgId),
    queryFn: async (): Promise<Operator[]> => {
      const { data, error } = await supabase.rpc("list_org_members", { _org: orgId });
      if (error) throw error;
      return (data as { user_id: string; display_name: string; email: string | null; role: OrgRole }[])
        .filter((member) => member.role === "operatore")
        .map((member) => ({
          user_id: member.user_id,
          name: member.display_name.trim() || member.email || null,
        }));
    },
    staleTime: 30_000,
  });
}

export interface Assignment {
  input_id: string;
  user_id: string;
}

export function useAssignments(orgId: string) {
  return useQuery({
    queryKey: assignmentsKey(orgId),
    queryFn: async (): Promise<Assignment[]> => {
      const { data, error } = await supabase
        .from("input_assignments")
        .select("input_id, user_id")
        .eq("org_id", orgId);
      if (error) throw error;
      return data;
    },
  });
}
