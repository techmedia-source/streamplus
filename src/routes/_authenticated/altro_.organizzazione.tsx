import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";

import { useAccess } from "@/components/account/access-context";
import { DeleteOrganizationPanel } from "@/components/account/delete-organization-panel";
import { InvitationsPanel } from "@/components/account/invitations-panel";
import { MembersPanel } from "@/components/account/members-panel";
import { useI18n } from "@/i18n";
import { canManageMembers } from "@/lib/roles";

export const Route = createFileRoute("/_authenticated/altro_/organizzazione")({
  head: () => ({
    meta: [
      { title: "Organizzazione · StreamPlus" },
      { name: "description", content: "Membri, ruoli e inviti della tua organizzazione." },
      { property: "og:title", content: "Organizzazione · StreamPlus" },
      { property: "og:description", content: "Membri, ruoli e inviti della tua organizzazione." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Organization,
});

function Organization() {
  const { t } = useI18n();
  const { current } = useAccess();
  return (
    <div className="mx-auto grid max-w-3xl grid-cols-1 gap-6">
      <Link
        to="/altro"
        className="focus-ring inline-flex min-h-11 items-center gap-2 justify-self-start rounded-button text-sm font-semibold text-text-muted"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        {t("nav.more")}
      </Link>
      <div className="grid gap-1">
        <h1 className="text-xl font-semibold">{current?.orgName ?? t("more.organization")}</h1>
        {current ? (
          <p className="text-sm text-text-muted">
            {t("invites.role")}: {t(`role.${current.role}`)}
          </p>
        ) : null}
      </div>
      {/* Keyed by organization so nothing from the previous one lingers after a switch. */}
      <MembersPanel key={`members-${current?.orgId}`} />
      {canManageMembers(current?.role) ? (
        <InvitationsPanel key={`invites-${current?.orgId}`} />
      ) : null}
      <DeleteOrganizationPanel key={`delete-${current?.orgId}`} />
    </div>
  );
}
