import { useMutation } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Download, RotateCcw, TriangleAlert } from "lucide-react";
import { useState } from "react";

import { supabase } from "@/integrations/supabase/client";
import { useI18n } from "@/i18n";
import { errorKey } from "@/lib/errors";
import { daysUntilDeletion } from "@/lib/org-deletion";

import { useAccess } from "./access-context";
import { AuthFrame } from "./auth-frame";
import { ActionButton, FormError } from "./fields";
import { SignOutLink } from "./gate-screens";
import { OrgSwitcher } from "./org-switcher";

/** A member who is not an owner gets nothing of a suspended organization but this notice. */
export function SuspendedMemberScreen() {
  const { t } = useI18n();
  const { current, memberships, email } = useAccess();
  return (
    <AuthFrame
      title={t("suspended.member.title")}
      description={current?.orgName}
      footer={<SignOutLink email={email} />}
    >
      <p className="flex items-start gap-2 text-sm font-medium">
        <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warn" />
        <span>{t("suspended.member.body")}</span>
      </p>
      {memberships.length > 1 ? <OrgSwitcher /> : null}
    </AuthFrame>
  );
}

/** An owner sees when the organization goes away, exports the log and may bring it back. */
export function SuspendedOwnerPanel({ now = Date.now() }: { now?: number }) {
  const { t, localeTag } = useI18n();
  const { current, refresh } = useAccess();
  const [confirming, setConfirming] = useState(false);
  const restore = useMutation({
    mutationFn: async () => {
      if (!current) throw new Error("no organization");
      const { error } = await supabase.rpc("cancel_organization_deletion", { _org: current.orgId });
      if (error) throw error;
    },
    onSuccess: () => refresh(),
  });
  if (!current?.deleteAfter) return null;

  const date = new Intl.DateTimeFormat(localeTag, { dateStyle: "long", timeStyle: "short" }).format(
    new Date(current.deleteAfter),
  );
  return (
    <section
      data-suspended="owner"
      className="mx-auto grid max-w-3xl grid-cols-1 gap-4 rounded-card border border-warn bg-surface p-4"
    >
      <div className="grid gap-1">
        <h1 className="flex items-start gap-2 text-xl font-semibold">
          <TriangleAlert aria-hidden="true" className="mt-1 size-5 shrink-0 text-warn" />
          <span>{t("suspended.owner.title", { name: current.orgName })}</span>
        </h1>
        <p className="text-sm text-text-muted tabular-nums">
          {t("suspended.owner.body", { date, days: daysUntilDeletion(current.deleteAfter, now) })}
        </p>
        <p className="text-sm text-text-muted">{t("suspended.owner.rules")}</p>
      </div>
      <FormError>{restore.error ? t(errorKey(restore.error)) : null}</FormError>
      <div className="flex flex-wrap gap-2">
        <Link
          to="/altro/registro"
          className="focus-ring inline-flex min-h-12 items-center gap-2 rounded-button border border-line-strong bg-surface px-4 text-base font-semibold"
        >
          <Download aria-hidden="true" className="size-5" />
          {t("suspended.owner.export")}
        </Link>
        {confirming ? (
          <>
            <ActionButton onClick={() => restore.mutate()} pending={restore.isPending}>
              {t("suspended.owner.restore.confirm")}
            </ActionButton>
            <ActionButton tone="secondary" onClick={() => setConfirming(false)}>
              {t("confirm.cancel")}
            </ActionButton>
          </>
        ) : (
          <ActionButton onClick={() => setConfirming(true)}>
            <RotateCcw aria-hidden="true" className="size-5" />
            {t("suspended.owner.restore")}
          </ActionButton>
        )}
      </div>
    </section>
  );
}
