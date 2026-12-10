import { useMutation } from "@tanstack/react-query";
import { LogOut } from "lucide-react";
import { useState } from "react";

import { supabase } from "@/integrations/supabase/client";
import { useI18n } from "@/i18n";
import { errorKey } from "@/lib/errors";
import { useSignOut } from "@/lib/session";

import { AuthFrame } from "./auth-frame";
import { AuthenticatorChallenge, AuthenticatorEnroll } from "./authenticator-forms";
import { ActionButton, FormError, TextField } from "./fields";

export function SignOutLink({ email }: { email: string }) {
  const { t } = useI18n();
  const signOut = useSignOut();
  return (
    <>
      <p>{t("gate.signedInAs", { email })}</p>
      <button
        type="button"
        onClick={() => void signOut()}
        className="focus-ring inline-flex min-h-11 cursor-pointer items-center gap-2 justify-self-start rounded-button font-semibold text-text"
      >
        <LogOut aria-hidden="true" className="size-4" />
        {t("account.signOut")}
      </button>
    </>
  );
}

/** First step for someone who belongs to no organization: create their own and become its owner. */
export function OnboardingScreen({
  email,
  onDone,
}: {
  email: string;
  onDone: () => Promise<void>;
}) {
  const { t } = useI18n();
  const [name, setName] = useState("");
  const create = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc("create_organization", { _name: name });
      if (error) throw error;
    },
    onSuccess: onDone,
  });

  return (
    <AuthFrame
      title={t("onboarding.title")}
      description={t("onboarding.body")}
      footer={
        <>
          <p>{t("onboarding.inviteHint")}</p>
          <SignOutLink email={email} />
        </>
      }
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          create.mutate();
        }}
        className="grid gap-4"
      >
        <TextField
          label={t("onboarding.name")}
          value={name}
          onChange={(event) => setName(event.target.value)}
          minLength={2}
          maxLength={80}
          required
          autoFocus
        />
        <FormError>{create.error ? t(errorKey(create.error)) : null}</FormError>
        <ActionButton type="submit" pending={create.isPending} disabled={name.trim().length < 2}>
          {t("onboarding.create")}
        </ActionButton>
      </form>
    </AuthFrame>
  );
}

export function VerifyCodeScreen({
  email,
  onDone,
}: {
  email: string;
  onDone: () => Promise<void>;
}) {
  const { t } = useI18n();
  return (
    <AuthFrame
      title={t("mfa.verify.title")}
      description={t("mfa.verify.body")}
      footer={
        <>
          <p>{t("mfa.lostApp")}</p>
          <SignOutLink email={email} />
        </>
      }
    >
      <AuthenticatorChallenge onVerified={onDone} />
    </AuthFrame>
  );
}

export function EnrollAuthenticatorScreen({
  email,
  onDone,
}: {
  email: string;
  onDone: () => Promise<void>;
}) {
  const { t } = useI18n();
  return (
    <AuthFrame
      title={t("mfa.enroll.title")}
      description={t("mfa.enroll.required")}
      footer={<SignOutLink email={email} />}
    >
      <AuthenticatorEnroll defaultName={t("mfa.appNumber", { n: 1 })} onEnrolled={onDone} />
    </AuthFrame>
  );
}
