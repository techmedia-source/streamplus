import { useMutation } from "@tanstack/react-query";
import { Building2 } from "lucide-react";
import { toast } from "sonner";

import { useI18n } from "@/i18n";
import { errorKey } from "@/lib/errors";

import { useAccess } from "./access-context";

/** Shows the organization in use; becomes a selector only for people who belong to several. */
export function OrgSwitcher() {
  const { t } = useI18n();
  const { memberships, current, saveProfile } = useAccess();
  const choose = useMutation({
    mutationFn: (orgId: string) => saveProfile({ last_organization_id: orgId }),
    onError: (error) => toast.error(t(errorKey(error))),
  });

  if (!current) return null;

  if (memberships.length < 2) {
    return (
      <p className="flex min-w-0 items-center gap-2 text-sm font-semibold">
        <Building2 aria-hidden="true" className="size-4 shrink-0 text-text-muted" />
        <span className="truncate">{current.orgName}</span>
      </p>
    );
  }

  return (
    <label className="flex min-w-0 items-center gap-2">
      <Building2 aria-hidden="true" className="size-4 shrink-0 text-text-muted" />
      <span className="sr-only">{t("org.switch")}</span>
      <select
        value={choose.variables ?? current.orgId}
        disabled={choose.isPending}
        onChange={(event) => choose.mutate(event.target.value)}
        className="focus-ring min-h-11 max-w-[14rem] min-w-0 cursor-pointer truncate rounded-button border border-line-strong bg-bg px-3 text-sm font-semibold text-text"
      >
        {memberships.map((membership) => (
          <option key={membership.orgId} value={membership.orgId}>
            {membership.orgName}
          </option>
        ))}
      </select>
    </label>
  );
}
