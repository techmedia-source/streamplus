import { useMutation, useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { MailCheck } from "lucide-react";
import { useEffect, useState } from "react";
import type { FormEvent } from "react";

import { AuthFrame } from "@/components/account/auth-frame";
import { SignInBrand, SignInHeading, SignInPresentation } from "@/components/account/sign-in-presentation";
import { ActionButton, FormError, TextField } from "@/components/account/fields";
import { supabase } from "@/integrations/supabase/client";
import { useI18n, type MessageKey } from "@/i18n";
import { errorKey } from "@/lib/errors";
import { readInvitation } from "@/lib/invitation";
import { useSession } from "@/lib/session";

const INVITE_TOKEN = /^[0-9a-f]{64}$/;

export const Route = createFileRoute("/auth")({
  validateSearch: (search: Record<string, unknown>): { invite?: string } => {
    const invite = search["invite"];
    return typeof invite === "string" && INVITE_TOKEN.test(invite) ? { invite } : {};
  },
  head: () => ({
    meta: [
      { title: "Accedi · StreamPlus" },
      { name: "description", content: "Accedi a StreamPlus o crea il tuo account." },
      { property: "og:title", content: "Accedi · StreamPlus" },
      { property: "og:description", content: "Accedi a StreamPlus o crea il tuo account." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: AuthPage,
});

type Mode = "signin" | "signup" | "forgot";
type Sent = "confirm" | "magic" | "reset";

const linkClass =
  "focus-ring inline-flex min-h-11 cursor-pointer items-center rounded-button font-semibold text-info underline-offset-4 hover:underline";

function AuthPage() {
  const { t, locale } = useI18n();
  const { invite } = Route.useSearch();
  const navigate = Route.useNavigate();
  const { session, ready } = useSession();

  const [mode, setMode] = useState<Mode>(invite ? "signup" : "signin");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [sent, setSent] = useState<Sent>();
  const [localError, setLocalError] = useState<MessageKey>();

  // Anyone already signed in goes on: to the invitation they opened, else into the app.
  useEffect(() => {
    if (!ready || !session) return;
    if (invite) void navigate({ to: "/invite/$token", params: { token: invite }, replace: true });
    else void navigate({ to: "/dirette", replace: true });
  }, [ready, session, invite, navigate]);

  const invitation = useQuery({
    queryKey: ["invitation", invite],
    enabled: invite !== undefined,
    queryFn: () => readInvitation(invite ?? ""),
  });
  const invitedEmail = invitation.data?.status === "valid" ? invitation.data.email : undefined;
  useEffect(() => {
    if (invitedEmail) setEmail(invitedEmail);
  }, [invitedEmail]);

  // Links in emails come back to this public page, which then moves on once signed in.
  const returnUrl = () => `${window.location.origin}/auth${invite ? `?invite=${invite}` : ""}`;

  const submit = useMutation({
    mutationFn: async (): Promise<Sent | undefined> => {
      if (mode === "signin") {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        return undefined;
      }
      if (mode === "signup") {
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: {
            emailRedirectTo: returnUrl(),
            data: { display_name: name.trim(), locale },
          },
        });
        if (error) throw error;
        return data.session ? undefined : "confirm";
      }
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/reset-password`,
      });
      if (error && error.code !== "user_not_found") throw error;
      return "reset";
    },
    onSuccess: setSent,
  });

  const magic = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.auth.signInWithOtp({
        email,
        options: { shouldCreateUser: false, emailRedirectTo: returnUrl() },
      });
      // An unknown address gets the same answer as a known one.
      if (error && error.code !== "otp_disabled" && error.code !== "user_not_found") {
        if (error.status === 429 || error.code?.includes("rate_limit")) throw error;
      }
    },
    onSuccess: () => setSent("magic"),
  });

  const change = (next: Mode) => {
    setMode(next);
    setSent(undefined);
    setLocalError(undefined);
    submit.reset();
    magic.reset();
  };

  if (sent) {
    return (
      <AuthFrame title={t("auth.sent.title")} presentationBrand={<SignInBrand />} presentationHeading={<SignInHeading />} presentation={<SignInPresentation />}>
        <div className="flex items-start gap-3">
          <MailCheck aria-hidden="true" className="mt-0.5 size-6 shrink-0 text-ready" />
          <p className="text-base">{t(`auth.sent.${sent}`, { email })}</p>
        </div>
        <ActionButton tone="secondary" onClick={() => change("signin")}>
          {t("auth.back")}
        </ActionButton>
      </AuthFrame>
    );
  }

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    setLocalError(undefined);
    submit.mutate();
  };
  const failure = submit.error ?? magic.error;
  const title: Record<Mode, MessageKey> = {
    signin: "auth.signIn.title",
    signup: "auth.signUp.title",
    forgot: "auth.forgot.title",
  };

  return (
    <AuthFrame
      presentationBrand={<SignInBrand />}
      presentationHeading={<SignInHeading />}
      presentation={<SignInPresentation />}
      title={t(title[mode])}
      description={
        invitation.data?.status === "valid"
          ? t("auth.invitedTo", {
              org: invitation.data.organizationName,
              role: t(`role.${invitation.data.role}`),
            })
          : mode === "forgot"
            ? t("auth.forgot.body")
            : undefined
      }
      footer={
        mode === "signin" ? (
          <p>
            {t("auth.noAccount")}{" "}
            <button type="button" className={linkClass} onClick={() => change("signup")}>
              {t("auth.signUp")}
            </button>
          </p>
        ) : (
          <p>
            {mode === "signup" ? `${t("auth.haveAccount")} ` : null}
            <button type="button" className={linkClass} onClick={() => change("signin")}>
              {mode === "signup" ? t("auth.signIn") : t("auth.back")}
            </button>
          </p>
        )
      }
    >
      <form onSubmit={onSubmit} className="grid gap-4">
        {mode === "signup" ? (
          <TextField
            label={t("auth.name")}
            autoComplete="name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={80}
            required
          />
        ) : null}
        <TextField
          label={t("auth.email")}
          type="email"
          autoComplete="email"
          inputMode="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          readOnly={invitedEmail !== undefined}
          required
        />
        {mode === "forgot" ? null : (
          <TextField
            label={t("auth.password")}
            type="password"
            autoComplete={mode === "signup" ? "new-password" : "current-password"}
            hint={mode === "signup" ? t("auth.password.hint") : undefined}
            minLength={mode === "signup" ? 8 : undefined}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
          />
        )}
        <FormError>{localError ? t(localError) : failure ? t(errorKey(failure)) : null}</FormError>
        <ActionButton type="submit" pending={submit.isPending}>
          {t(
            mode === "signin"
              ? "auth.signIn"
              : mode === "signup"
                ? "auth.signUp"
                : "auth.forgot.send",
          )}
        </ActionButton>
      </form>

      {mode === "signin" ? (
        <div className="grid gap-2">
          <ActionButton
            tone="secondary"
            pending={magic.isPending}
            onClick={() => {
              if (!/^\S+@\S+\.\S+$/.test(email)) {
                setLocalError("auth.magic.needEmail");
                return;
              }
              setLocalError(undefined);
              magic.mutate();
            }}
          >
            {t("auth.magic")}
          </ActionButton>
          <button type="button" className={linkClass} onClick={() => change("forgot")}>
            {t("auth.forgot")}
          </button>
        </div>
      ) : null}
    </AuthFrame>
  );
}
