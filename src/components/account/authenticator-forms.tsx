import { useMutation, useQuery } from "@tanstack/react-query";
import { Copy } from "lucide-react";
import { useState } from "react";
import type { FormEvent } from "react";
import { toast } from "sonner";

import { supabase } from "@/integrations/supabase/client";
import { useI18n } from "@/i18n";
import { errorKey } from "@/lib/errors";

import { ActionButton, CodeField, FormError, SelectField, TextField } from "./fields";

/** Asks for the six-digit code of an authenticator app already registered. */
export function AuthenticatorChallenge({ onVerified }: { onVerified: () => void | Promise<void> }) {
  const { t } = useI18n();
  const [code, setCode] = useState("");
  const [factorId, setFactorId] = useState<string>();

  const factors = useQuery({
    queryKey: ["authenticators", "challenge"],
    queryFn: async () => {
      const { data, error } = await supabase.auth.mfa.listFactors();
      if (error) throw error;
      return data.totp;
    },
    staleTime: 0,
  });
  const selected = factorId ?? factors.data?.[0]?.id;

  const verify = useMutation({
    mutationFn: async () => {
      if (!selected) throw new Error("no factor");
      const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: selected, code });
      if (error) throw error;
    },
    onSuccess: () => onVerified(),
    onError: () => setCode(""),
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    verify.mutate();
  };

  return (
    <form onSubmit={submit} className="grid gap-4">
      {factors.data && factors.data.length > 1 ? (
        <SelectField
          label={t("mfa.whichApp")}
          value={selected}
          onChange={(event) => setFactorId(event.target.value)}
        >
          {factors.data.map((factor, index) => (
            <option key={factor.id} value={factor.id}>
              {factor.friendly_name || t("mfa.appNumber", { n: index + 1 })}
            </option>
          ))}
        </SelectField>
      ) : null}
      <CodeField
        label={t("mfa.code")}
        value={code}
        onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))}
        autoFocus
      />
      <FormError>{verify.error ? t(errorKey(verify.error)) : null}</FormError>
      <ActionButton type="submit" pending={verify.isPending} disabled={code.length !== 6}>
        {t("mfa.verify")}
      </ActionButton>
    </form>
  );
}

interface Enrollment {
  id: string;
  qr: string;
  secret: string;
}

/** Registers an authenticator app: name it, scan the QR code, confirm with a first code. */
export function AuthenticatorEnroll({
  defaultName,
  onEnrolled,
  onCancel,
}: {
  defaultName: string;
  onEnrolled: () => void | Promise<void>;
  onCancel?: (() => void) | undefined;
}) {
  const { t } = useI18n();
  const [name, setName] = useState(defaultName);
  const [code, setCode] = useState("");
  const [enrollment, setEnrollment] = useState<Enrollment>();

  const start = useMutation({
    mutationFn: async (): Promise<Enrollment> => {
      // A registration left half-way would block a new one with the same name.
      const existing = await supabase.auth.mfa.listFactors();
      if (existing.error) throw existing.error;
      for (const factor of existing.data.all) {
        if (factor.status === "unverified") {
          await supabase.auth.mfa.unenroll({ factorId: factor.id });
        }
      }
      const { data, error } = await supabase.auth.mfa.enroll({
        factorType: "totp",
        friendlyName: name.trim(),
      });
      if (error) throw error;
      return { id: data.id, qr: data.totp.qr_code, secret: data.totp.secret };
    },
    onSuccess: setEnrollment,
  });

  const confirm = useMutation({
    mutationFn: async () => {
      if (!enrollment) throw new Error("no enrollment");
      const { error } = await supabase.auth.mfa.challengeAndVerify({
        factorId: enrollment.id,
        code,
      });
      if (error) throw error;
    },
    onSuccess: () => onEnrolled(),
    onError: () => setCode(""),
  });

  if (!enrollment) {
    return (
      <form
        onSubmit={(event) => {
          event.preventDefault();
          start.mutate();
        }}
        className="grid gap-4"
      >
        <TextField
          label={t("mfa.appName")}
          hint={t("mfa.appName.hint")}
          value={name}
          onChange={(event) => setName(event.target.value)}
          maxLength={40}
          required
        />
        <FormError>{start.error ? t(errorKey(start.error)) : null}</FormError>
        <div className="grid gap-2 sm:grid-cols-2">
          {onCancel ? (
            <ActionButton tone="secondary" onClick={onCancel}>
              {t("confirm.cancel")}
            </ActionButton>
          ) : null}
          <ActionButton type="submit" pending={start.isPending} disabled={name.trim().length === 0}>
            {t("mfa.start")}
          </ActionButton>
        </div>
      </form>
    );
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        confirm.mutate();
      }}
      className="grid gap-4"
    >
      <ol className="grid list-decimal gap-1 pl-5 text-sm text-text-muted">
        <li>{t("mfa.step.scan")}</li>
        <li>{t("mfa.step.code")}</li>
      </ol>
      {/* The QR code needs a white ground to be read, in either theme. */}
      <img
        src={enrollment.qr}
        alt={t("mfa.qrAlt")}
        className="mx-auto size-48 rounded-button border border-line bg-white p-2"
      />
      <div className="grid gap-1.5">
        <p className="text-xs text-text-muted">{t("mfa.manual")}</p>
        <div className="flex items-center gap-2">
          <code className="min-w-0 flex-1 break-all rounded-button border border-line bg-bg px-3 py-2 font-mono text-sm">
            {enrollment.secret}
          </code>
          <button
            type="button"
            aria-label={t("mfa.copySecret")}
            onClick={() => {
              void navigator.clipboard
                .writeText(enrollment.secret)
                .then(() => toast.success(t("common.copied")));
            }}
            className="focus-ring inline-flex size-12 shrink-0 cursor-pointer items-center justify-center rounded-button border border-line-strong"
          >
            <Copy aria-hidden="true" className="size-5" />
          </button>
        </div>
      </div>
      <CodeField
        label={t("mfa.code")}
        value={code}
        onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))}
      />
      <FormError>{confirm.error ? t(errorKey(confirm.error)) : null}</FormError>
      <ActionButton type="submit" pending={confirm.isPending} disabled={code.length !== 6}>
        {t("mfa.confirm")}
      </ActionButton>
    </form>
  );
}
