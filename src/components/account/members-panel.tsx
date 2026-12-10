import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { KeyRound, ShieldCheck, ShieldOff, Trash2, UserRound } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { ConfirmSheet } from "@/components/streamplus";
import { supabase } from "@/integrations/supabase/client";
import { useI18n } from "@/i18n";
import { errorKey } from "@/lib/errors";
import { resetMemberAuthenticators } from "@/lib/member-mfa.functions";
import {
  assignableRoles,
  canChangeRole,
  canManageMembers,
  canRemoveMember,
  canResetAuthenticator,
  type OrgRole,
} from "@/lib/roles";

import { useAccess } from "./access-context";
import { FormError, Panel } from "./fields";

interface Member {
  user_id: string;
  display_name: string;
  email: string | null;
  role: OrgRole;
  mfa_factors: number | null;
}

type Pending = { kind: "remove" | "reset"; member: Member };

export const membersKey = (orgId: string) => ["members", orgId] as const;

export function MembersPanel() {
  const { t } = useI18n();
  const { current, userId } = useAccess();
  const queryClient = useQueryClient();
  const resetFn = useServerFn(resetMemberAuthenticators);
  const [pending, setPending] = useState<Pending>();

  const orgId = current?.orgId ?? "";
  const myRole = current?.role;
  const manage = canManageMembers(myRole);

  const members = useQuery({
    queryKey: membersKey(orgId),
    enabled: orgId !== "",
    queryFn: async (): Promise<Member[]> => {
      const { data, error } = await supabase.rpc("list_org_members", { _org: orgId });
      if (error) throw error;
      return data;
    },
  });
  const reload = () => queryClient.invalidateQueries({ queryKey: membersKey(orgId) });

  const changeRole = useMutation({
    mutationFn: async ({ member, role }: { member: Member; role: OrgRole }) => {
      const { data, error } = await supabase
        .from("memberships")
        .update({ role })
        .eq("org_id", orgId)
        .eq("user_id", member.user_id)
        .select("id");
      if (error) throw error;
      if (data.length === 0) throw new Error("forbidden");
    },
    onSuccess: () => toast.success(t("members.roleChanged")),
    onError: (error) => toast.error(t(errorKey(error))),
    onSettled: reload,
  });

  const act = useMutation({
    mutationFn: async ({ kind, member }: Pending) => {
      if (kind === "remove") {
        const { data, error } = await supabase
          .from("memberships")
          .delete()
          .eq("org_id", orgId)
          .eq("user_id", member.user_id)
          .select("id");
        if (error) throw error;
        if (data.length === 0) throw new Error("forbidden");
        return;
      }
      const result = await resetFn({ data: { orgId, userId: member.user_id } });
      if (!result.ok) throw new Error("forbidden");
    },
    onSuccess: (_data, { kind }) => {
      setPending(undefined);
      toast.success(t(kind === "remove" ? "members.removed" : "members.resetDone"));
    },
    onError: (error) => toast.error(t(errorKey(error))),
    onSettled: reload,
  });

  const nameOf = (member: Member) => member.display_name || member.email || t("members.noName");

  return (
    <Panel title={t("members.title")} description={t("members.body")}>
      {members.isPending ? (
        <p className="text-sm text-text-muted">{t("common.loading")}</p>
      ) : members.isError ? (
        <FormError>{t(errorKey(members.error))}</FormError>
      ) : (
        <ul className="grid grid-cols-1 gap-2">
          {members.data.map((member) => {
            const target = { role: member.role, isSelf: member.user_id === userId };
            const roles = canChangeRole(myRole, target) ? assignableRoles(myRole) : [];
            return (
              <li
                key={member.user_id}
                className="grid grid-cols-1 gap-3 rounded-button border border-line bg-bg p-3"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <UserRound aria-hidden="true" className="size-5 shrink-0 text-text-muted" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">
                      {nameOf(member)}
                      {target.isSelf ? (
                        <span className="font-normal text-text-muted"> · {t("members.you")}</span>
                      ) : null}
                    </p>
                    {member.email && member.display_name ? (
                      <p className="truncate text-xs text-text-muted">{member.email}</p>
                    ) : null}
                  </div>
                  {roles.length === 0 ? (
                    <span className="shrink-0 rounded-full border border-line-strong px-3 py-1 text-xs font-semibold">
                      {t(`role.${member.role}`)}
                    </span>
                  ) : null}
                </div>

                {manage ? (
                  <div className="flex flex-wrap items-center gap-2">
                    {member.mfa_factors !== null ? (
                      <span className="mr-auto flex items-center gap-1.5 text-xs text-text-muted">
                        {member.mfa_factors > 0 ? (
                          <ShieldCheck aria-hidden="true" className="size-4 text-ready" />
                        ) : (
                          <ShieldOff aria-hidden="true" className="size-4 text-offline" />
                        )}
                        {t(member.mfa_factors > 0 ? "members.mfaOn" : "members.mfaOff")}
                      </span>
                    ) : null}
                    {roles.length > 0 ? (
                      <label className="flex items-center gap-2">
                        <span className="sr-only">
                          {t("members.roleOf", { name: nameOf(member) })}
                        </span>
                        <select
                          value={member.role}
                          disabled={changeRole.isPending}
                          onChange={(event) =>
                            changeRole.mutate({ member, role: event.target.value as OrgRole })
                          }
                          className="focus-ring min-h-12 cursor-pointer rounded-button border border-line-strong bg-surface px-3 text-sm font-semibold text-text"
                        >
                          {roles.map((role) => (
                            <option key={role} value={role}>
                              {t(`role.${role}`)}
                            </option>
                          ))}
                        </select>
                      </label>
                    ) : null}
                    {canResetAuthenticator(myRole, target) && (member.mfa_factors ?? 0) > 0 ? (
                      <button
                        type="button"
                        onClick={() => setPending({ kind: "reset", member })}
                        className="focus-ring inline-flex min-h-12 cursor-pointer items-center gap-2 rounded-button border border-line-strong px-3 text-sm font-semibold"
                      >
                        <KeyRound aria-hidden="true" className="size-4" />
                        {t("members.reset")}
                      </button>
                    ) : null}
                    {canRemoveMember(myRole, target) ? (
                      <button
                        type="button"
                        onClick={() => setPending({ kind: "remove", member })}
                        className="focus-ring inline-flex min-h-12 cursor-pointer items-center gap-2 rounded-button border border-error px-3 text-sm font-semibold text-error"
                      >
                        <Trash2 aria-hidden="true" className="size-4" />
                        {t("members.remove")}
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      <ConfirmSheet
        open={pending !== undefined}
        onOpenChange={(open) => {
          if (!open) setPending(undefined);
        }}
        title={t(pending?.kind === "reset" ? "members.reset.title" : "members.remove.title")}
        description={t(pending?.kind === "reset" ? "members.reset.body" : "members.remove.body", {
          name: pending ? nameOf(pending.member) : "",
          org: current?.orgName ?? "",
        })}
        confirmLabel={t(pending?.kind === "reset" ? "members.reset.confirm" : "members.remove")}
        tone="error"
        icon={pending?.kind === "reset" ? KeyRound : Trash2}
        pending={act.isPending}
        onConfirm={() => {
          if (pending) act.mutate(pending);
        }}
      />
    </Panel>
  );
}
