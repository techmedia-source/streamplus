import { useMutation, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Ban, CircleCheck, LoaderCircle, RefreshCw } from "lucide-react";
import { useEffect } from "react";
import { toast } from "sonner";

import { ActionButton, FormError, Panel } from "@/components/account/fields";
import { CommandSnippet } from "@/components/streamplus";
import { AGENT_ENV_FILE, AGENT_ENV_FILE_MODE } from "@/contracts/agent-contract";
import { useI18n } from "@/i18n";
import { supabase } from "@/integrations/supabase/client";
import {
  dockerRunCommand,
  envFileContents,
  envFileCreateCommand,
  forgetEnrollment,
  minutesLeft,
  recallEnrollment,
  registeredWith,
  rememberEnrollment,
  STREAMHUB_API_KEY_PLACEHOLDER,
  STREAMHUB_HOST_PLACEHOLDER,
  STREAMHUB_TLS_FINGERPRINT_PLACEHOLDER,
} from "@/lib/agent-install";
import { getAgentInstallConfig } from "@/lib/agent-install.functions";
import { errorKey } from "@/lib/errors";
import { useNow } from "@/lib/freshness";
import { useRefreshSettings, useSettingsHubs } from "@/lib/settings-data";

/**
 * Guided installation of one StreamHub's Agent: the command with the one-time token, then the
 * page waits and turns green when the Agent registers. The StreamHub API key is never asked.
 */
export function AgentInstall({ orgId, hubId }: { orgId: string; hubId: string }) {
  const { t } = useI18n();
  const now = useNow();
  const data = useSettingsHubs(orgId);
  const refresh = useRefreshSettings(orgId);
  const readConfig = useServerFn(getAgentInstallConfig);
  const config = useQuery({
    queryKey: ["agent-install-config"],
    queryFn: () => readConfig(),
    staleTime: 60_000,
  });
  // A one-time token created earlier (in another tab, or before a reload) is still open in the
  // database, but its text was shown only once and is gone.
  const open = useQuery({
    queryKey: ["settings", orgId, "enrollment", hubId] as const,
    queryFn: async (): Promise<number | null> => {
      const { data: expires, error } = await supabase.rpc("streamhub_enrollment", { _hub: hubId });
      if (error) throw error;
      return typeof expires === "string" ? new Date(expires).getTime() : null;
    },
    refetchInterval: 10_000,
  });

  const generate = useMutation({
    mutationFn: async () => {
      const { data: result, error } = await supabase.rpc("create_agent_enrollment", { _hub: hubId });
      if (error) throw error;
      return result as { token: string; expires_at: string };
    },
    onSuccess: async (result) => {
      rememberEnrollment(hubId, {
        token: result.token,
        expiresAt: new Date(result.expires_at).getTime(),
      });
      await refresh();
    },
    onError: (error) => toast.error(t(errorKey(error))),
  });

  const hub = data.data?.hubs.find((item) => item.id === hubId);
  const agent = data.data?.agents.find((item) => item.streamhub_id === hubId);
  const remembered = recallEnrollment(hubId, now);
  const done = registeredWith(agent, remembered?.expiresAt ?? null);

  // Once the Agent registered with it, the one-time token is worthless: drop it from memory.
  useEffect(() => {
    if (done && remembered) forgetEnrollment(hubId);
  }, [done, remembered, hubId]);

  if (data.isPending) return <p className="text-sm text-text-muted">{t("common.loading")}</p>;
  if (data.isError) return <FormError>{t(errorKey(data.error))}</FormError>;
  if (!hub) return <FormError>{t("setup.notFound")}</FormError>;
  if (hub.is_simulated) {
    return (
      <Panel title={hub.name}>
        <p className="text-sm text-text-muted">{t("install.simulated")}</p>
      </Panel>
    );
  }

  const generateButton = (
    <ActionButton
      tone="secondary"
      onClick={() => generate.mutate()}
      pending={generate.isPending}
      className="justify-self-start"
    >
      {generate.isPending ? null : <RefreshCw aria-hidden="true" className="size-5" />}
      {t("install.generate")}
    </ActionButton>
  );

  if (done) {
    return (
      <Panel title={hub.name} description={hub.location ?? undefined}>
        <div
          role="status"
          data-install="done"
          className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 rounded-button border border-ready p-4"
        >
          <CircleCheck aria-hidden="true" className="mt-0.5 size-6 shrink-0 text-ready" />
          <div className="grid gap-1">
            <p className="text-base font-semibold">{t("install.done")}</p>
            <p className="text-sm text-text-muted">{t("install.done.body")}</p>
            {agent?.version ? (
              <p className="text-sm text-text-muted tabular-nums">
                {t("install.done.version", { version: agent.version })}
              </p>
            ) : null}
          </div>
        </div>
        <p className="text-sm text-text-muted">{t("install.reinstall.body")}</p>
        {generateButton}
      </Panel>
    );
  }

  const waiting = (
    <p role="status" data-install="waiting" className="flex items-center gap-2 text-sm font-semibold">
      <LoaderCircle aria-hidden="true" className="size-5 shrink-0 text-info motion-safe:animate-spin" />
      {t("install.waiting")}
    </p>
  );

  if (remembered) {
    const image = config.data;
    return (
      <Panel title={hub.name} description={hub.location ?? undefined}>
        <section className="grid gap-3">
          <h3 className="text-sm font-semibold">{t("install.step.env", { file: AGENT_ENV_FILE })}</h3>
          <p className="text-sm text-text-muted">
            {t("install.env.create.body", { mode: AGENT_ENV_FILE_MODE })}
          </p>
          <CommandSnippet
            label={t("install.env.create.label")}
            copyLabel={t("install.copy")}
            command={envFileCreateCommand()}
          />
          <p className="text-sm text-text-muted">
            {t("install.env.body", {
              host: STREAMHUB_HOST_PLACEHOLDER,
              key: STREAMHUB_API_KEY_PLACEHOLDER,
              fingerprint: STREAMHUB_TLS_FINGERPRINT_PLACEHOLDER,
            })}
          </p>
          <CommandSnippet
            label={t("install.env.label", { file: AGENT_ENV_FILE })}
            copyLabel={t("install.env.copy")}
            command={envFileContents()}
          />
        </section>
        <section className="grid gap-3 border-t border-line pt-4">
          <h3 className="text-sm font-semibold">{t("install.step.command")}</h3>
          <p className="text-sm text-text-muted">{t("install.command.body")}</p>
          {image ? (
            <CommandSnippet
              label={t("install.command.label")}
              copyLabel={t("install.copy")}
              notice={image.provisional ? t("install.provisional") : undefined}
              command={dockerRunCommand({
                image: image.image,
                backendUrl: import.meta.env["VITE_SUPABASE_URL"] as string,
                backendKey: import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"] as string,
                token: remembered.token,
              })}
            />
          ) : config.isError ? (
            <FormError>{t(errorKey(config.error))}</FormError>
          ) : (
            <p className="text-sm text-text-muted">{t("common.loading")}</p>
          )}
          <p className="text-sm text-text-muted tabular-nums">
            {t("install.expires", { minutes: minutesLeft(remembered.expiresAt, now) })}
          </p>
        </section>
        <div className="grid gap-3 border-t border-line pt-4">
          {waiting}
          {generateButton}
        </div>
      </Panel>
    );
  }

  const hiddenOpen = typeof open.data === "number" && open.data > now;
  return (
    <Panel title={hub.name} description={hub.location ?? undefined}>
      {agent?.revoked_at ? (
        <p className="flex items-start gap-2 text-sm font-semibold">
          <Ban aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-offline" />
          {t("install.revoked")}
        </p>
      ) : (
        <p className="text-sm text-text-muted">{t(hiddenOpen ? "install.hidden" : "install.none")}</p>
      )}
      {hiddenOpen ? waiting : null}
      {generateButton}
    </Panel>
  );
}
