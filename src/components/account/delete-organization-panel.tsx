import { useMutation } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { useState } from "react";
import type { FormEvent } from "react";

import { supabase } from "@/integrations/supabase/client";
import { useI18n } from "@/i18n";
import { errorKey } from "@/lib/errors";
import { confirmsOrgName, ORG_DELETION_DAYS } from "@/lib/org-deletion";

import { useAccess } from "./access-context";
import { ActionButton, CodeField, FormError, Panel, SelectField, TextField } from "./fields";

/**
 * Owner only: starts the deletion of the organization. It asks for the organization's name and a
 * fresh authenticator code; the database checks both and suspends the organization for 30 days.
 */
export function DeleteOrganizationPanel() {
  const { t } = useI18n();
  const { current, authenticators, refresh } = useAccess();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [factorId, setFactorId] = useState<string>();
  const selected = factorId ?? authenticators[0]?.id;

  const start = useMutation({
    mutationFn: async () => {
      if (!current || !selected) throw new Error("no factor");
      const verified = await supabase.auth.mfa.challengeAndVerify({ factorId: selected, code });
      if (verified.error) throw verified.error;
      const { error } = await supabase.rpc("request_organization_deletion", {
        _org: current.orgId,
        _name: name,
      });
      if (error) throw error;
    },
    onSuccess: () => refresh(),
    onError: () => setCode(""),
  });

  if (!current || current.role !== "owner") return null;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    start.mutate();
  };

  return (
    <Panel title={t("orgDelete.title")} description={t("orgDelete.body", { days: ORG_DELETION_DAYS })}>
      {open ? (
        <form onSubmit={submit} className="grid gap-4">
          <TextField
            label={t("orgDelete.name", { name: current.orgName })}
            value={name}
            onChange={(event) => setName(event.target.value)}
            autoComplete="off"
            required
          />
          {authenticators.length > 1 ? (
            <SelectField
              label={t("mfa.whichApp")}
              value={selected}
              onChange={(event) => setFactorId(event.target.value)}
            >
              {authenticators.map((app, index) => (
                <option key={app.id} value={app.id}>
                  {app.name || t("mfa.appNumber", { n: index + 1 })}
                </option>
              ))}
            </SelectField>
          ) : null}
          <CodeField
            label={t("orgDelete.code")}
            value={code}
            onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))}
          />
          <FormError>{start.error ? t(errorKey(start.error)) : null}</FormError>
          <div className="flex flex-wrap gap-2">
            <ActionButton
              type="submit"
              tone="error"
              pending={start.isPending}
              disabled={!confirmsOrgName(name, current.orgName) || code.length !== 6}
            >
              {start.isPending ? null : <Trash2 aria-hidden="true" className="size-5" />}
              {t("orgDelete.confirm")}
            </ActionButton>
            <ActionButton tone="secondary" onClick={() => setOpen(false)}>
              {t("confirm.cancel")}
            </ActionButton>
          </div>
        </form>
      ) : (
        <ActionButton tone="error" onClick={() => setOpen(true)} className="justify-self-start">
          <Trash2 aria-hidden="true" className="size-5" />
          {t("orgDelete.start")}
        </ActionButton>
      )}
    </Panel>
  );
}
