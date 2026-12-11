import { useMutation } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  ArrowRight,
  Ban,
  CircleCheck,
  HardDriveDownload,
  Hourglass,
  Pencil,
  Plus,
  ShieldCheck,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useState } from "react";
import type { FormEvent } from "react";
import { toast } from "sonner";

import { useAccess } from "@/components/account/access-context";
import { ActionButton, FormError, Panel, TextField } from "@/components/account/fields";
import { ConfirmSheet, DryRunNotice } from "@/components/streamplus";
import { useI18n, type MessageKey } from "@/i18n";
import { supabase } from "@/integrations/supabase/client";
import {
  HUB_LOCATION_MAX,
  HUB_NAME_MAX,
  hubReadOnly,
  hubSettingsState,
  isHubNameValid,
  rememberEnrollment,
  type HubSettingsState,
} from "@/lib/agent-install";
import { errorKey } from "@/lib/errors";
import { useNow } from "@/lib/freshness";
import { canManageSettings } from "@/lib/roles";
import {
  useRefreshSettings,
  useSettingsHubs,
  type SettingsAgent,
  type SettingsHub,
} from "@/lib/settings-data";

import { SettingsFrame } from "./settings-frame";

const stateView: Record<HubSettingsState, { icon: LucideIcon; tone: string; label: MessageKey }> = {
  ok: { icon: CircleCheck, tone: "text-ready", label: "hubs.state.ok" },
  not_installed: { icon: HardDriveDownload, tone: "text-info", label: "hubs.state.not_installed" },
  waiting: { icon: Hourglass, tone: "text-info", label: "hubs.state.waiting" },
  registered: { icon: Hourglass, tone: "text-info", label: "hubs.state.registered" },
  agent_starting: { icon: Hourglass, tone: "text-info", label: "hubs.state.agent_starting" },
  revoked: { icon: Ban, tone: "text-offline", label: "hubs.state.revoked" },
  agent_unreachable: {
    icon: TriangleAlert,
    tone: "text-error",
    label: "hubs.state.agent_unreachable",
  },
  hub_unreachable: { icon: TriangleAlert, tone: "text-error", label: "hubs.state.hub_unreachable" },
  hub_auth_error: { icon: TriangleAlert, tone: "text-error", label: "hubs.state.hub_auth_error" },
};

const smallButton =
  "focus-ring inline-flex min-h-12 cursor-pointer items-center gap-2 rounded-button border px-3 text-sm font-semibold";

type Pending =
  | { kind: "revoke"; hub: SettingsHub; agent: SettingsAgent }
  | { kind: "remove"; hub: SettingsHub }
  | { kind: "approve"; hub: SettingsHub };

const pendingView = {
  revoke: { title: "hubs.revoke.title", body: "hubs.revoke.body", confirm: "hubs.revoke", done: "hubs.revoked", icon: Ban },
  remove: { title: "hubs.remove.title", body: "hubs.remove.body", confirm: "hubs.remove", done: "hubs.removed", icon: Trash2 },
  approve: { title: "hubs.approve.title", body: "hubs.approve.body", confirm: "hubs.approve", done: "hubs.approved", icon: ShieldCheck },
} as const satisfies Record<
  Pending["kind"],
  { title: MessageKey; body: MessageKey; confirm: MessageKey; done: MessageKey; icon: LucideIcon }
>;

export function StreamhubsPage() {
  const { t } = useI18n();
  const { current } = useAccess();
  const allowed = canManageSettings(current?.role);
  return (
    <SettingsFrame back="settings" title={t("settings.hubs")} allowed={allowed && !!current}>
      {current ? <Hubs key={current.orgId} orgId={current.orgId} /> : null}
    </SettingsFrame>
  );
}

function Hubs({ orgId }: { orgId: string }) {
  const { t, localeTag } = useI18n();
  const navigate = useNavigate();
  const now = useNow();
  const data = useSettingsHubs(orgId);
  const refresh = useRefreshSettings(orgId);
  const [pending, setPending] = useState<Pending>();
  const [editing, setEditing] = useState<string>();

  const [name, setName] = useState("");
  const [location, setLocation] = useState("");
  const add = useMutation({
    mutationFn: async () => {
      const { data: result, error } = await supabase.rpc("add_streamhub", {
        _org: orgId,
        _name: name,
        _location: location,
      });
      if (error) throw error;
      return result as { streamhub_id: string; token: string; expires_at: string };
    },
    onSuccess: async (result) => {
      // The one-time token is returned only now: it stays in this page's memory for the next step.
      rememberEnrollment(result.streamhub_id, {
        token: result.token,
        expiresAt: new Date(result.expires_at).getTime(),
      });
      await refresh();
      await navigate({
        to: "/altro/streamhub/$hubId/installazione",
        params: { hubId: result.streamhub_id },
      });
    },
    onError: (error) => toast.error(t(errorKey(error))),
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    add.mutate();
  };

  const act = useMutation({
    mutationFn: async (action: Pending) => {
      const { error } =
        action.kind === "revoke"
          ? await supabase.rpc("revoke_agent", { _agent: action.agent.id })
          : action.kind === "approve"
            ? await supabase.rpc("approve_streamhub_firmware", { _hub: action.hub.id })
            : await supabase.rpc("remove_streamhub", { _hub: action.hub.id });
      if (error) throw error;
    },
    onSuccess: (_data, action) => {
      setPending(undefined);
      toast.success(t(pendingView[action.kind].done));
    },
    onError: (error) => toast.error(t(errorKey(error))),
    onSettled: () => void refresh(),
  });

  const dateTime = (iso: string | null) =>
    iso
      ? new Intl.DateTimeFormat(localeTag, {
          day: "2-digit",
          month: "2-digit",
          year: "numeric",
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
          hour12: false,
        }).format(new Date(iso))
      : t("hubs.never");

  return (
    <>
      {data.isPending ? (
        <p className="text-sm text-text-muted">{t("common.loading")}</p>
      ) : data.isError ? (
        <FormError>{t(errorKey(data.error))}</FormError>
      ) : data.data.hubs.length === 0 ? (
        <p className="rounded-card border border-line bg-surface p-4 text-sm text-text-muted">
          {t("hubs.empty")}
        </p>
      ) : (
        <ul className="grid grid-cols-1 gap-3">
          {data.data.hubs.map((hub) => {
            const agent = data.data.agents.find((item) => item.streamhub_id === hub.id);
            const view = stateView[hubSettingsState(agent, now)];
            const Icon = view.icon;
            return (
              <li
                key={hub.id}
                data-hub={hub.id}
                className="grid grid-cols-1 gap-3 rounded-card border border-line bg-surface p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h2 className="text-base font-semibold break-words">{hub.name}</h2>
                    {hub.location ? (
                      <p className="text-sm break-words text-text-muted">{hub.location}</p>
                    ) : null}
                  </div>
                  <div className="flex shrink-0 flex-wrap justify-end gap-2">
                    {agent && agent.revoked_at === null && agent.dry_run === true ? (
                      <DryRunNotice variant="label" />
                    ) : null}
                    {hub.is_simulated ? (
                      <span className="shrink-0 rounded-full border border-line-strong px-3 py-1 text-xs font-semibold">
                        {t("hubs.simulated")}
                      </span>
                    ) : null}
                  </div>
                </div>

                <p className="flex items-start gap-2 text-sm font-semibold">
                  <Icon aria-hidden="true" className={`mt-0.5 size-4 shrink-0 ${view.tone}`} />
                  {t(view.label)}
                </p>

                <dl className="grid grid-cols-1 gap-x-4 gap-y-2 text-sm sm:grid-cols-3">
                  <div>
                    <dt className="text-xs text-text-muted">{t("hubs.agentVersion")}</dt>
                    <dd className="tabular-nums">{agent?.version ?? t("hubs.unknown")}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-text-muted">{t("hubs.firmware")}</dt>
                    <dd className="tabular-nums">{hub.firmware_version ?? t("hubs.unknown")}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-text-muted">{t("hubs.lastSeen")}</dt>
                    <dd className="tabular-nums">{dateTime(agent?.last_seen_at ?? null)}</dd>
                  </div>
                </dl>

                {agent && agent.revoked_at === null && agent.dry_run === true ? (
                  <p data-dry-run-help={hub.id} className="text-sm text-text-muted">
                    {t("dryRun.help")}
                  </p>
                ) : null}

                {agent && agent.revoked_at === null && hubReadOnly(hub) ? (
                  <div
                    role="status"
                    data-read-only={hub.id}
                    className="grid grid-cols-1 gap-3 rounded-button border border-warn p-3"
                  >
                    <p className="flex items-start gap-2 text-sm font-semibold">
                      <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warn" />
                      <span>
                        {hub.firmware_version === null
                          ? t("hubs.readOnly.unknown")
                          : t("hubs.readOnly", { version: hub.firmware_version })}
                      </span>
                    </p>
                    {hub.firmware_version === null ? null : (
                      <button
                        type="button"
                        onClick={() => setPending({ kind: "approve", hub })}
                        className={`${smallButton} justify-self-start border-line-strong`}
                      >
                        <ShieldCheck aria-hidden="true" className="size-4" />
                        {t("hubs.approve")}
                      </button>
                    )}
                  </div>
                ) : null}

                {editing === hub.id ? (
                  <EditHub hub={hub} onDone={() => setEditing(undefined)} refresh={refresh} />
                ) : hub.is_simulated ? null : (
                  <div className="flex flex-wrap gap-2">
                    <Link
                      to="/altro/streamhub/$hubId/installazione"
                      params={{ hubId: hub.id }}
                      className={`${smallButton} border-line-strong`}
                    >
                      {t("hubs.install")}
                      <ArrowRight aria-hidden="true" className="size-4" />
                    </Link>
                    <button
                      type="button"
                      onClick={() => setEditing(hub.id)}
                      className={`${smallButton} border-line-strong`}
                    >
                      <Pencil aria-hidden="true" className="size-4" />
                      {t("hubs.edit")}
                    </button>
                    {agent && agent.revoked_at === null ? (
                      <button
                        type="button"
                        onClick={() => setPending({ kind: "revoke", hub, agent })}
                        className={`${smallButton} border-error text-error`}
                      >
                        <Ban aria-hidden="true" className="size-4" />
                        {t("hubs.revoke")}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => setPending({ kind: "remove", hub })}
                      className={`${smallButton} border-error text-error`}
                    >
                      <Trash2 aria-hidden="true" className="size-4" />
                      {t("hubs.remove")}
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <Panel title={t("hubs.add")} description={t("hubs.add.body")}>
        <form onSubmit={submit} className="grid grid-cols-1 gap-3">
          <TextField
            label={t("hubs.name")}
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={HUB_NAME_MAX}
            required
          />
          <TextField
            label={t("hubs.location")}
            hint={t("hubs.location.hint")}
            value={location}
            onChange={(event) => setLocation(event.target.value)}
            maxLength={HUB_LOCATION_MAX}
          />
          <ActionButton
            type="submit"
            pending={add.isPending}
            disabled={!isHubNameValid(name)}
            className="justify-self-start"
          >
            {add.isPending ? null : <Plus aria-hidden="true" className="size-5" />}
            {t("hubs.add.submit")}
          </ActionButton>
        </form>
      </Panel>

      <ConfirmSheet
        open={pending !== undefined}
        onOpenChange={(open) => {
          if (!open) setPending(undefined);
        }}
        title={t(pendingView[pending?.kind ?? "remove"].title, {
          name: pending?.hub.name ?? "",
          version: pending?.hub.firmware_version ?? "",
        })}
        description={t(pendingView[pending?.kind ?? "remove"].body)}
        confirmLabel={t(pendingView[pending?.kind ?? "remove"].confirm)}
        tone={pending?.kind === "approve" ? "info" : "error"}
        icon={pendingView[pending?.kind ?? "remove"].icon}
        pending={act.isPending}
        onConfirm={() => {
          if (pending) act.mutate(pending);
        }}
      />
    </>
  );
}

function EditHub({
  hub,
  onDone,
  refresh,
}: {
  hub: SettingsHub;
  onDone: () => void;
  refresh: () => Promise<void>;
}) {
  const { t } = useI18n();
  const [name, setName] = useState(hub.name);
  const [location, setLocation] = useState(hub.location ?? "");
  const save = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc("update_streamhub", {
        _hub: hub.id,
        _name: name,
        _location: location,
      });
      if (error) throw error;
    },
    onSuccess: async () => {
      await refresh();
      toast.success(t("hubs.saved"));
      onDone();
    },
    onError: (error) => toast.error(t(errorKey(error))),
  });
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate();
      }}
      className="grid grid-cols-1 gap-3"
    >
      <TextField
        label={t("hubs.name")}
        value={name}
        onChange={(event) => setName(event.target.value)}
        maxLength={HUB_NAME_MAX}
        required
      />
      <TextField
        label={t("hubs.location")}
        value={location}
        onChange={(event) => setLocation(event.target.value)}
        maxLength={HUB_LOCATION_MAX}
      />
      <div className="flex flex-wrap gap-2">
        <ActionButton type="submit" pending={save.isPending} disabled={!isHubNameValid(name)}>
          {t("hubs.save")}
        </ActionButton>
        <ActionButton tone="secondary" onClick={onDone}>
          {t("hubs.cancel")}
        </ActionButton>
      </div>
    </form>
  );
}
