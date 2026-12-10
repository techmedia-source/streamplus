import { useMutation, useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import type { FormEvent } from "react";
import { toast } from "sonner";

import { AuthFrame } from "@/components/account/auth-frame";
import { AuthenticatorChallenge } from "@/components/account/authenticator-forms";
import { ActionButton, FormError, TextField } from "@/components/account/fields";
import { supabase } from "@/integrations/supabase/client";
import { useI18n } from "@/i18n";
import { errorKey } from "@/lib/errors";
import { useSession } from "@/lib/session";

export const Route = createFileRoute("/reset-password")({
  head: () => ({
    meta: [
      { title: "Nuova password · StreamPlus" },
      { name: "description", content: "Scegli una nuova password per StreamPlus." },
      { property: "og:title", content: "Nuova password · StreamPlus" },
      { property: "og:description", content: "Scegli una nuova password per StreamPlus." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ResetPasswordPage,
});

function ResetPasswordPage() {
  const { t } = useI18n();
  const navigate = Route.useNavigate();
  const { session, ready, recovery } = useSession();
  const [password, setPassword] = useState("");

  // With an authenticator app registered, the password changes only after its code.
  const level = useQuery({
    queryKey: ["assurance", session?.access_token],
    enabled: session !== null && recovery,
    queryFn: async () => {
      const { data, error } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      if (error) throw error;
      return data;
    },
  });

  const save = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw error;
    },
    onSuccess: async () => {
      toast.success(t("reset.done"));
      await navigate({ to: "/dirette", replace: true });
    },
  });

  if (!ready || (session && recovery && level.isPending)) {
    return (
      <AuthFrame title={t("reset.title")}>
        <p className="text-sm text-text-muted">{t("common.loading")}</p>
      </AuthFrame>
    );
  }

  if (!session || !recovery) {
    return (
      <AuthFrame title={t("reset.title")}>
        <FormError>{t("reset.invalid")}</FormError>
        <Link
          to="/auth"
          className="focus-ring inline-flex min-h-12 items-center justify-center rounded-button border border-line-strong bg-surface px-4 text-base font-semibold"
        >
          {t("auth.back")}
        </Link>
      </AuthFrame>
    );
  }

  if (level.data?.nextLevel === "aal2" && level.data.currentLevel !== "aal2") {
    return (
      <AuthFrame title={t("mfa.verify.title")} description={t("reset.codeFirst")}>
        <AuthenticatorChallenge onVerified={() => level.refetch().then(() => undefined)} />
      </AuthFrame>
    );
  }

  const submit = (event: FormEvent) => {
    event.preventDefault();
    save.mutate();
  };

  return (
    <AuthFrame title={t("reset.title")}>
      <form onSubmit={submit} className="grid gap-4">
        <TextField
          label={t("reset.new")}
          type="password"
          autoComplete="new-password"
          hint={t("auth.password.hint")}
          minLength={8}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          required
          autoFocus
        />
        <FormError>{save.error ? t(errorKey(save.error)) : null}</FormError>
        <ActionButton type="submit" pending={save.isPending}>
          {t("reset.save")}
        </ActionButton>
      </form>
    </AuthFrame>
  );
}
