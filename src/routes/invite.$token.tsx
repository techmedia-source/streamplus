import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { MailCheck } from "lucide-react";
import { toast } from "sonner";

import { AuthFrame } from "@/components/account/auth-frame";
import { ActionButton, FormError } from "@/components/account/fields";
import { supabase } from "@/integrations/supabase/client";
import { useI18n } from "@/i18n";
import { errorKey } from "@/lib/errors";
import { readInvitation } from "@/lib/invitation";
import { useSession, useSignOut } from "@/lib/session";

export const Route = createFileRoute("/invite/$token")({
  head: () => ({
    meta: [
      { title: "Invito · StreamPlus" },
      { name: "description", content: "Accetta l'invito a un'organizzazione su StreamPlus." },
      { property: "og:title", content: "Invito · StreamPlus" },
      {
        property: "og:description",
        content: "Accetta l'invito a un'organizzazione su StreamPlus.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex, nofollow" },
      { name: "referrer", content: "no-referrer" },
    ],
  }),
  component: InvitePage,
});

function InvitePage() {
  const { t } = useI18n();
  const { token } = Route.useParams();
  const navigate = Route.useNavigate();
  const queryClient = useQueryClient();
  const { session, ready } = useSession();
  const signOut = useSignOut();

  const invitation = useQuery({
    queryKey: ["invitation", token],
    queryFn: () => readInvitation(token),
  });

  const accept = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc("accept_invitation", { _token: token });
      if (error) throw error;
    },
    onSuccess: async () => {
      if (invitation.data?.status === "valid") {
        toast.success(t("invite.accepted", { org: invitation.data.organizationName }));
      }
      await queryClient.invalidateQueries();
      await navigate({ to: "/dirette", replace: true });
    },
  });

  if (invitation.isPending || !ready) {
    return (
      <AuthFrame title={t("invite.title")}>
        <p className="text-sm text-text-muted">{t("common.loading")}</p>
      </AuthFrame>
    );
  }

  const data = invitation.data;
  if (!data || data.status !== "valid") {
    return (
      <AuthFrame title={t("invite.title")}>
        <FormError>
          {data ? t(`invite.status.${data.status}`) : t(errorKey(invitation.error))}
        </FormError>
        <Link
          to="/auth"
          className="focus-ring inline-flex min-h-12 items-center justify-center rounded-button border border-line-strong bg-surface px-4 text-base font-semibold"
        >
          {t("auth.back")}
        </Link>
      </AuthFrame>
    );
  }

  const signedInEmail = session?.user.email?.toLowerCase();

  return (
    <AuthFrame
      title={t("invite.title")}
      description={t("invite.body", { org: data.organizationName, role: t(`role.${data.role}`) })}
    >
      <div className="flex items-start gap-3">
        <MailCheck aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-info" />
        <p className="text-sm">{t("invite.for", { email: data.email })}</p>
      </div>

      {!session ? (
        <>
          <p className="text-sm text-text-muted">{t("invite.needAccount")}</p>
          <Link
            to="/auth"
            search={{ invite: token }}
            className="focus-ring inline-flex min-h-12 items-center justify-center rounded-button bg-info px-4 text-base font-semibold text-on-info"
          >
            {t("auth.signIn")} / {t("auth.signUp")}
          </Link>
        </>
      ) : signedInEmail !== data.email ? (
        <>
          <FormError>
            {t("invite.wrongAccount", { current: signedInEmail ?? "", invited: data.email })}
          </FormError>
          <ActionButton tone="secondary" onClick={() => void signOut()}>
            {t("account.signOut")}
          </ActionButton>
        </>
      ) : (
        <>
          <FormError>{accept.error ? t(errorKey(accept.error)) : null}</FormError>
          <ActionButton pending={accept.isPending} onClick={() => accept.mutate()}>
            {t("invite.accept")}
          </ActionButton>
        </>
      )}
    </AuthFrame>
  );
}
