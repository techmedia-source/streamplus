import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CircleCheck, Clock, Copy, Hourglass, Send, XCircle } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useState } from "react";
import type { FormEvent } from "react";
import { toast } from "sonner";

import { ConfirmSheet } from "@/components/streamplus";
import { supabase } from "@/integrations/supabase/client";
import { useI18n } from "@/i18n";
import { errorKey } from "@/lib/errors";
import { useNow } from "@/lib/freshness";
import {
  assignableRoles,
  INVITE_VALID_DAYS,
  invitationStatus,
  type InvitationStatus,
  type OrgRole,
} from "@/lib/roles";

import { useAccess } from "./access-context";
import { ActionButton, FormError, Panel, SelectField, TextField } from "./fields";

const statusIcon: Record<InvitationStatus, LucideIcon> = {
  pending: Hourglass,
  expired: Clock,
  used: CircleCheck,
  revoked: XCircle,
};

interface Invitation {
  id: string;
  email: string;
  role: OrgRole;
  expires_at: string;
  accepted_at: string | null;
  revoked_at: string | null;
}

/** Invitations by link: created here, copied and sent by the person who invites. */
export function InvitationsPanel() {
  const { t, localeTag } = useI18n();
  const { current } = useAccess();
  const queryClient = useQueryClient();
  const now = useNow(30_000);
  const orgId = current?.orgId ?? "";
  const roles = assignableRoles(current?.role);

  const [email, setEmail] = useState("");
  const [role, setRole] = useState<OrgRole>("operatore");
  const [link, setLink] = useState<{ url: string; email: string }>();
  const [revoking, setRevoking] = useState<Invitation>();

  const key = ["invitations", orgId] as const;
  const invitations = useQuery({
    queryKey: key,
    enabled: orgId !== "",
    queryFn: async (): Promise<Invitation[]> => {
      const { data, error } = await supabase
        .from("invitations")
        .select("id, email, role, expires_at, accepted_at, revoked_at")
        .eq("org_id", orgId)
        .order("created_at", { ascending: false })
        .limit(50);
      if (error) throw error;
      return data;
    },
  });

  const create = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.rpc("create_invitation", {
        _org: orgId,
        _email: email,
        _role: role,
      });
      if (error) throw error;
      const token = (data as { token?: unknown } | null)?.token;
      if (typeof token !== "string") throw new Error("generic");
      return {
        url: `${window.location.origin}/invite/${token}`,
        email: email.trim().toLowerCase(),
      };
    },
    onSuccess: (created) => {
      setLink(created);
      setEmail("");
      return queryClient.invalidateQueries({ queryKey: key });
    },
  });

  const revoke = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.rpc("revoke_invitation", { _id: id });
      if (error) throw error;
    },
    onSuccess: () => {
      setRevoking(undefined);
      toast.success(t("invites.revoked"));
    },
    onError: (error) => toast.error(t(errorKey(error))),
    onSettled: () => queryClient.invalidateQueries({ queryKey: key }),
  });

  const copy = (url: string) =>
    navigator.clipboard.writeText(url).then(
      () => toast.success(t("common.copied")),
      () => toast.error(t("invites.copyFailed")),
    );

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setLink(undefined);
    create.mutate();
  };
  const dateFormat = new Intl.DateTimeFormat(localeTag, {
    dateStyle: "medium",
    timeStyle: "short",
  });

  return (
    <Panel title={t("invites.title")} description={t("invites.body", { days: INVITE_VALID_DAYS })}>
      <form onSubmit={submit} className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_12rem]">
        <TextField
          label={t("auth.email")}
          type="email"
          autoComplete="off"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          required
        />
        <SelectField
          label={t("invites.role")}
          value={role}
          onChange={(event) => setRole(event.target.value as OrgRole)}
        >
          {roles.map((option) => (
            <option key={option} value={option}>
              {t(`role.${option}`)}
            </option>
          ))}
        </SelectField>
        <div className="grid gap-3 sm:col-span-2">
          <FormError>{create.error ? t(errorKey(create.error)) : null}</FormError>
          <ActionButton type="submit" pending={create.isPending}>
            <Send aria-hidden="true" className="size-5" />
            {t("invites.create")}
          </ActionButton>
        </div>
      </form>

      {link ? (
        <div className="grid grid-cols-1 gap-2 rounded-button border border-info bg-bg p-3">
          <p className="text-sm font-semibold">{t("invites.linkReady", { email: link.email })}</p>
          <p className="text-xs text-text-muted">{t("invites.linkOnce")}</p>
          <div className="flex items-center gap-2">
            <code className="min-w-0 flex-1 truncate rounded-button border border-line bg-surface px-3 py-3 font-mono text-xs">
              {link.url}
            </code>
            <ActionButton onClick={() => void copy(link.url)}>
              <Copy aria-hidden="true" className="size-5" />
              {t("invites.copy")}
            </ActionButton>
          </div>
        </div>
      ) : null}

      {invitations.isError ? <FormError>{t(errorKey(invitations.error))}</FormError> : null}
      {invitations.data && invitations.data.length > 0 ? (
        <ul className="grid grid-cols-1 gap-2">
          {invitations.data.map((invitation) => {
            const status = invitationStatus(invitation, now);
            const Icon = statusIcon[status];
            return (
              <li
                key={invitation.id}
                className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-button border border-line bg-bg p-3"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">{invitation.email}</p>
                  <p className="flex flex-wrap items-center gap-x-2 text-xs text-text-muted">
                    <span>{t(`role.${invitation.role}`)}</span>
                    <span className="inline-flex items-center gap-1">
                      <Icon aria-hidden="true" className="size-3.5" />
                      {status === "pending"
                        ? t("invites.status.pending", {
                            date: dateFormat.format(new Date(invitation.expires_at)),
                          })
                        : t(`invites.status.${status}`)}
                    </span>
                  </p>
                </div>
                {status === "pending" ? (
                  <button
                    type="button"
                    onClick={() => setRevoking(invitation)}
                    className="focus-ring inline-flex min-h-12 cursor-pointer items-center rounded-button border border-error px-3 text-sm font-semibold text-error"
                  >
                    {t("invites.revoke")}
                  </button>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}

      <ConfirmSheet
        open={revoking !== undefined}
        onOpenChange={(open) => {
          if (!open) setRevoking(undefined);
        }}
        title={t("invites.revoke.title")}
        description={t("invites.revoke.body", { email: revoking?.email ?? "" })}
        confirmLabel={t("invites.revoke")}
        tone="error"
        icon={XCircle}
        pending={revoke.isPending}
        onConfirm={() => {
          if (revoking) revoke.mutate(revoking.id);
        }}
      />
    </Panel>
  );
}
