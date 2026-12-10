import { useMutation } from "@tanstack/react-query";
import { Plus, ShieldCheck, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { ConfirmSheet } from "@/components/streamplus";
import { supabase } from "@/integrations/supabase/client";
import { useI18n } from "@/i18n";
import type { Authenticator } from "@/lib/access";
import { errorKey } from "@/lib/errors";
import { MAX_AUTHENTICATORS, requiresAuthenticator } from "@/lib/roles";

import { useAccess } from "./access-context";
import { AuthenticatorEnroll } from "./authenticator-forms";
import { ActionButton, Panel } from "./fields";

/** The person's authenticator apps: up to two, the last one kept while their role requires it. */
export function AuthenticatorsPanel() {
  const { t, localeTag } = useI18n();
  const { authenticators, memberships, refresh } = useAccess();
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<Authenticator>();

  const mustKeepOne = memberships.some((m) => requiresAuthenticator(m.role));
  const canAdd = authenticators.length < MAX_AUTHENTICATORS;
  const dateFormat = new Intl.DateTimeFormat(localeTag, { dateStyle: "medium" });

  const remove = useMutation({
    mutationFn: async (factorId: string) => {
      const { error } = await supabase.auth.mfa.unenroll({ factorId });
      if (error) throw error;
    },
    onSuccess: async () => {
      setRemoving(undefined);
      toast.success(t("mfa.removed"));
      await refresh();
    },
    onError: (error) => toast.error(t(errorKey(error))),
  });

  return (
    <Panel
      title={t("mfa.panel.title")}
      description={t(mustKeepOne ? "mfa.panel.required" : "mfa.panel.optional", {
        max: MAX_AUTHENTICATORS,
      })}
    >
      {authenticators.length === 0 ? (
        <p className="text-sm text-text-muted">{t("mfa.panel.empty")}</p>
      ) : (
        <ul className="grid grid-cols-1 gap-2">
          {authenticators.map((app, index) => {
            const locked = mustKeepOne && authenticators.length === 1;
            return (
              <li
                key={app.id}
                className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-button border border-line bg-bg p-3"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <ShieldCheck aria-hidden="true" className="size-5 shrink-0 text-ready" />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">
                      {app.name || t("mfa.appNumber", { n: index + 1 })}
                    </p>
                    <p className="text-xs text-text-muted">
                      {t("mfa.addedOn", { date: dateFormat.format(new Date(app.createdAt)) })}
                    </p>
                  </div>
                </div>
                {locked ? null : (
                  <button
                    type="button"
                    aria-label={t("mfa.remove", { name: app.name })}
                    onClick={() => setRemoving(app)}
                    className="focus-ring inline-flex size-12 cursor-pointer items-center justify-center rounded-button border border-line-strong text-error"
                  >
                    <Trash2 aria-hidden="true" className="size-5" />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {adding ? (
        <AuthenticatorEnroll
          defaultName={t("mfa.appNumber", { n: authenticators.length + 1 })}
          onCancel={() => setAdding(false)}
          onEnrolled={async () => {
            setAdding(false);
            toast.success(t("mfa.added"));
            await refresh();
          }}
        />
      ) : canAdd ? (
        <ActionButton tone="secondary" onClick={() => setAdding(true)}>
          <Plus aria-hidden="true" className="size-5" />
          {t(authenticators.length === 0 ? "mfa.addFirst" : "mfa.addSecond")}
        </ActionButton>
      ) : (
        <p className="text-sm text-text-muted">
          {t("mfa.panel.full", { max: MAX_AUTHENTICATORS })}
        </p>
      )}

      <ConfirmSheet
        open={removing !== undefined}
        onOpenChange={(open) => {
          if (!open) setRemoving(undefined);
        }}
        title={t("mfa.remove.title")}
        description={t("mfa.remove.body", { name: removing?.name ?? "" })}
        confirmLabel={t("mfa.remove.confirm")}
        tone="error"
        icon={Trash2}
        pending={remove.isPending}
        onConfirm={() => {
          if (removing) remove.mutate(removing.id);
        }}
      />
    </Panel>
  );
}
