import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";

import { useAccess } from "@/components/account/access-context";
import { ActionButton, FormError, Panel } from "@/components/account/fields";
import { useI18n } from "@/i18n";
import { supabase } from "@/integrations/supabase/client";
import { CUSTOM_NAME_MAX } from "@/lib/agent-install";
import { errorKey } from "@/lib/errors";
import { inputSlot } from "@/lib/inputs";
import { canManageSettings } from "@/lib/roles";
import { useRefreshSettings, useSettingsHubs, useSettingsNames } from "@/lib/settings-data";

import { SettingsFrame } from "./settings-frame";

export function NamesPage() {
  const { t } = useI18n();
  const { current } = useAccess();
  const allowed = canManageSettings(current?.role);
  return (
    <SettingsFrame
      back="settings"
      title={t("settings.names")}
      intro={t("names.intro")}
      allowed={allowed && !!current}
    >
      {current ? <Names key={current.orgId} orgId={current.orgId} /> : null}
    </SettingsFrame>
  );
}

function Names({ orgId }: { orgId: string }) {
  const { t } = useI18n();
  const hubs = useSettingsHubs(orgId);
  const names = useSettingsNames(orgId);
  const refresh = useRefreshSettings(orgId);

  if (hubs.isPending || names.isPending) {
    return <p className="text-sm text-text-muted">{t("common.loading")}</p>;
  }
  if (hubs.isError) return <FormError>{t(errorKey(hubs.error))}</FormError>;
  if (names.isError) return <FormError>{t(errorKey(names.error))}</FormError>;
  if (names.data.inputs.length === 0 && names.data.outputs.length === 0) {
    return (
      <p className="rounded-card border border-line bg-surface p-4 text-sm text-text-muted">
        {t("names.empty")}
      </p>
    );
  }

  return (
    <>
      {hubs.data.hubs.map((hub) => {
        const inputs = names.data.inputs.filter((input) => input.streamhub_id === hub.id);
        const outputs = names.data.outputs.filter((output) => output.streamhub_id === hub.id);
        if (inputs.length === 0 && outputs.length === 0) return null;
        return (
          <Panel key={hub.id} title={hub.name}>
            {inputs.length > 0 ? (
              <section className="grid gap-2">
                <h3 className="text-xs font-semibold tracking-wide text-text-muted uppercase">
                  {t("names.inputs")}
                </h3>
                {inputs.map((input) => (
                  <NameRow
                    key={input.id}
                    slot={inputSlot(input.hub_index)}
                    original={input.display_name?.trim() || inputSlot(input.hub_index)}
                    value={input.custom_name}
                    save={(name) => supabase.rpc("rename_input", { _input: input.id, _name: name })}
                    refresh={refresh}
                  />
                ))}
              </section>
            ) : null}
            {outputs.length > 0 ? (
              <section className="grid gap-2 border-t border-line pt-4">
                <h3 className="text-xs font-semibold tracking-wide text-text-muted uppercase">
                  {t("names.outputs")}
                </h3>
                {outputs.map((output) => (
                  <NameRow
                    key={output.id}
                    slot={`${output.kind.toUpperCase()} ${output.hub_key}`}
                    original={output.name?.trim() || `${output.kind.toUpperCase()} ${output.hub_key}`}
                    value={output.custom_name}
                    save={(name) =>
                      supabase.rpc("rename_output", { _output: output.id, _name: name })
                    }
                    refresh={refresh}
                  />
                ))}
              </section>
            ) : null}
          </Panel>
        );
      })}
    </>
  );
}

function NameRow({
  slot,
  original,
  value,
  save,
  refresh,
}: {
  slot: string;
  original: string;
  value: string | null;
  save: (name: string) => PromiseLike<{ error: unknown }>;
  refresh: () => Promise<void>;
}) {
  const { t } = useI18n();
  const saved = value ?? "";
  const [name, setName] = useState(saved);
  const mutation = useMutation({
    mutationFn: async () => {
      const { error } = await save(name.trim());
      if (error) throw error;
    },
    onSuccess: async () => {
      await refresh();
      toast.success(t("names.saved"));
    },
    onError: (error) => toast.error(t(errorKey(error))),
  });
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        mutation.mutate();
      }}
      className="grid grid-cols-1 gap-2 rounded-button border border-line bg-bg p-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_auto] sm:items-center"
    >
      <div className="min-w-0">
        <p className="text-sm font-semibold tabular-nums">{slot}</p>
        <p className="text-xs break-words text-text-muted">{t("names.original", { name: original })}</p>
      </div>
      <input
        aria-label={t("names.custom", { name: original })}
        value={name}
        onChange={(event) => setName(event.target.value)}
        maxLength={CUSTOM_NAME_MAX}
        placeholder={original}
        className="focus-ring min-h-12 w-full rounded-button border border-line-strong bg-surface px-3 text-base text-text placeholder:text-text-muted"
      />
      <ActionButton
        type="submit"
        tone="secondary"
        pending={mutation.isPending}
        disabled={name.trim() === saved}
      >
        {t("names.save")}
      </ActionButton>
    </form>
  );
}
