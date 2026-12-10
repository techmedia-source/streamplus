import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowLeft,
  CircleCheck,
  Clock,
  FlaskConical,
  LoaderCircle,
  RefreshCw,
  Send,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { useAccess } from "@/components/account/access-context";
import { ActionButton, FormError, Panel } from "@/components/account/fields";
import { ConfirmSheet, FreshnessIndicator, StatusBadge } from "@/components/streamplus";
import type { StreamStatus } from "@/components/streamplus/status";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { useI18n, type MessageKey } from "@/i18n";
import { errorKey } from "@/lib/errors";
import { formatBitrate, formatClock } from "@/lib/format";
import { inputName, inputSlot, inputStage } from "@/lib/inputs";
import { renderFakePreview } from "@/lib/simulator-preview";
import {
  canUseSimulator,
  CHANNEL,
  CONNECTION,
  RECORDER,
  SIM_COMMAND_DELAY_MS,
  SIM_PREVIEW_MS,
  SIM_TICK_MS,
  wantsPreview,
  type SimState,
} from "@/lib/simulator";
import {
  completeSimulatorCommand,
  removeSimulator,
  startSimulator,
  storeSimulatorPreviews,
  tickSimulator,
} from "@/lib/simulator.functions";

export const Route = createFileRoute("/_authenticated/altro_/simulatore")({
  head: () => ({
    meta: [
      { title: "Simulatore · StreamPlus" },
      { name: "description", content: "StreamHub finto per provare StreamPlus in sviluppo." },
      { property: "og:title", content: "Simulatore · StreamPlus" },
      {
        property: "og:description",
        content: "StreamHub finto per provare StreamPlus in sviluppo.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: SimulatorPage,
});

type InputRow = Database["public"]["Tables"]["inputs"]["Row"];
type CommandStatus = Database["public"]["Enums"]["command_status"];

const hubKey = (orgId: string) => ["simulator", orgId, "hub"] as const;
const stateKey = (hubId: string) => ["simulator", "state", hubId] as const;
const formatPercent = (value: number, localeTag: string) =>
  new Intl.NumberFormat(localeTag, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(
    value,
  );
const commandsKey = (hubId: string) => ["simulator", "commands", hubId] as const;

function inputStatus(input: InputRow): StreamStatus {
  if (input.connection_status !== CONNECTION.connected) return "offline";
  if (input.channel_status === CHANNEL.error || input.quality === "bad") return "error";
  if (input.channel_status === CHANNEL.running) return "onair";
  return input.quality === "warn" ? "warn" : "ready";
}

const connectionLabel: Record<number, MessageKey> = {
  [CONNECTION.disconnected]: "sim.conn.disconnected",
  [CONNECTION.connected]: "sim.conn.connected",
  [CONNECTION.connecting]: "sim.conn.connecting",
  [CONNECTION.disconnecting]: "sim.conn.disconnecting",
};

const commandView: Record<CommandStatus, { icon: LucideIcon; label: MessageKey; tone: string }> = {
  queued: { icon: Clock, label: "sim.cmd.queued", tone: "text-text-muted" },
  running: { icon: LoaderCircle, label: "sim.cmd.running", tone: "text-info" },
  done: { icon: CircleCheck, label: "sim.cmd.done", tone: "text-ready" },
  failed: { icon: TriangleAlert, label: "sim.cmd.failed", tone: "text-error" },
  expired: { icon: Clock, label: "sim.cmd.expired", tone: "text-text-muted" },
  rejected: { icon: TriangleAlert, label: "sim.cmd.rejected", tone: "text-error" },
};

function SimulatorPage() {
  const { t } = useI18n();
  const { current } = useAccess();
  const allowed = canUseSimulator({
    isDev: import.meta.env.DEV,
    hostname: window.location.hostname,
    role: current?.role,
  });

  return (
    <div className="mx-auto grid max-w-3xl grid-cols-1 gap-6">
      <Link
        to="/altro"
        className="focus-ring inline-flex min-h-11 items-center gap-2 justify-self-start rounded-button text-sm font-semibold text-text-muted"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        {t("nav.more")}
      </Link>
      <h1 className="text-xl font-semibold">{t("sim.title")}</h1>
      {allowed && current ? (
        <Simulator orgId={current.orgId} />
      ) : (
        <FormError>{t("sim.notAllowed")}</FormError>
      )}
    </div>
  );
}

function Simulator({ orgId }: { orgId: string }) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const start = useServerFn(startSimulator);
  const remove = useServerFn(removeSimulator);
  const [confirmRemove, setConfirmRemove] = useState(false);

  const hub = useQuery({
    queryKey: hubKey(orgId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("streamhubs")
        .select("id, name")
        .eq("org_id", orgId)
        .eq("is_simulated", true)
        .limit(1)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  const create = useMutation({
    mutationFn: () => start({ data: { orgId } }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: hubKey(orgId) }),
    onError: (error) => toast.error(t(errorKey(error))),
  });
  const destroy = useMutation({
    mutationFn: () => remove({ data: { orgId } }),
    onSuccess: async () => {
      setConfirmRemove(false);
      await queryClient.invalidateQueries({ queryKey: hubKey(orgId) });
      toast.success(t("sim.removed"));
    },
    onError: (error) => toast.error(t(errorKey(error))),
  });

  if (hub.isPending) return <p className="text-sm text-text-muted">{t("common.loading")}</p>;
  if (hub.isError) return <FormError>{t(errorKey(hub.error))}</FormError>;

  if (!hub.data) {
    return (
      <Panel title={t("sim.create.title")} description={t("sim.create.body")}>
        <ActionButton
          onClick={() => create.mutate()}
          pending={create.isPending}
          className="justify-self-start"
        >
          <FlaskConical aria-hidden="true" className="size-5" />
          {t("sim.create.action")}
        </ActionButton>
      </Panel>
    );
  }

  return (
    <>
      <RunningHub orgId={orgId} hubId={hub.data.id} hubName={hub.data.name} />
      <ActionButton
        tone="error"
        onClick={() => setConfirmRemove(true)}
        className="justify-self-start"
      >
        <Trash2 aria-hidden="true" className="size-5" />
        {t("sim.remove.action")}
      </ActionButton>
      <ConfirmSheet
        open={confirmRemove}
        onOpenChange={setConfirmRemove}
        title={t("sim.remove.title")}
        description={t("sim.remove.body")}
        confirmLabel={t("sim.remove.action")}
        tone="error"
        icon={Trash2}
        pending={destroy.isPending}
        onConfirm={() => destroy.mutate()}
      />
    </>
  );
}

function RunningHub({ orgId, hubId, hubName }: { orgId: string; hubId: string; hubName: string }) {
  const { t, localeTag } = useI18n();
  const queryClient = useQueryClient();
  const tick = useServerFn(tickSimulator);
  const complete = useServerFn(completeSimulatorCommand);
  const [lastTick, setLastTick] = useState<number | null>(null);
  const [tickError, setTickError] = useState(false);

  const state = useQuery({
    queryKey: stateKey(hubId),
    queryFn: async () => {
      const [inputs, outputs] = await Promise.all([
        supabase.from("inputs").select("*").eq("streamhub_id", hubId).order("hub_index"),
        supabase
          .from("outputs")
          .select("id, name, status, input_id, hub_key")
          .eq("streamhub_id", hubId)
          .order("hub_key"),
      ]);
      if (inputs.error) throw inputs.error;
      if (outputs.error) throw outputs.error;
      return { inputs: inputs.data, outputs: outputs.data };
    },
  });
  const commands = useQuery({
    queryKey: commandsKey(hubId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("commands")
        .select("id, type, status, input_id, created_at")
        .eq("streamhub_id", hubId)
        .order("created_at", { ascending: false })
        .limit(8);
      if (error) throw error;
      return data;
    },
  });

  // The loop lives only while this page is open: one refresh every 2 seconds, never overlapping.
  useEffect(() => {
    let busy = false;
    let active = true;
    const run = async () => {
      if (busy) return;
      busy = true;
      try {
        await tick({ data: { orgId } });
        if (!active) return;
        setLastTick(Date.now());
        setTickError(false);
        await queryClient.invalidateQueries({ queryKey: stateKey(hubId) });
      } catch {
        if (active) setTickError(true);
      } finally {
        busy = false;
      }
    };
    void run();
    const id = window.setInterval(() => void run(), SIM_TICK_MS);
    return () => {
      active = false;
      window.clearInterval(id);
    };
  }, [tick, orgId, hubId, queryClient]);

  // Every new command is completed 800 ms after it arrives, as the real Agent would report back.
  useEffect(() => {
    const timers = new Set<number>();
    const refresh = () => void queryClient.invalidateQueries({ queryKey: commandsKey(hubId) });
    const channel = supabase
      .channel(`sim-commands-${hubId}-${Math.random().toString(36).slice(2)}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "commands",
          filter: `streamhub_id=eq.${hubId}`,
        },
        (payload) => {
          refresh();
          const commandId = (payload.new as { id?: string }).id;
          if (!commandId) return;
          const timer = window.setTimeout(() => {
            timers.delete(timer);
            void complete({ data: { orgId, commandId } })
              .then(() => queryClient.invalidateQueries({ queryKey: stateKey(hubId) }))
              .catch(() => undefined);
          }, SIM_COMMAND_DELAY_MS);
          timers.add(timer);
        },
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "commands",
          filter: `streamhub_id=eq.${hubId}`,
        },
        refresh,
      )
      .subscribe();
    return () => {
      timers.forEach((timer) => window.clearTimeout(timer));
      void supabase.removeChannel(channel);
    };
  }, [complete, orgId, hubId, queryClient]);

  const inputs = state.data?.inputs ?? [];

  // A fake preview image every 5 seconds for the inputs that are connected or on air.
  const storePreviews = useServerFn(storeSimulatorPreviews);
  const latestInputs = useRef(inputs);
  latestInputs.current = inputs;
  useEffect(() => {
    let busy = false;
    const run = async () => {
      if (busy) return;
      const previews = latestInputs.current.filter(wantsPreview).map((input) => ({
        inputId: input.id,
        jpeg: renderFakePreview(
          inputName(input),
          inputSlot(input.hub_index),
          inputStage(input) === "live",
          Date.now(),
        ),
      }));
      if (previews.length === 0) return;
      busy = true;
      try {
        await storePreviews({ data: { orgId, previews } });
      } catch {
        // The next round tries again; the refresh error above already tells when the server is away.
      } finally {
        busy = false;
      }
    };
    const first = window.setTimeout(() => void run(), 1500);
    const id = window.setInterval(() => void run(), SIM_PREVIEW_MS);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(id);
    };
  }, [storePreviews, orgId]);

  const sourceName = (id: string | null) =>
    inputs.find((input) => input.id === id)?.display_name ?? t("sim.none");
  const target = inputs.find((input) => input.connection_status === CONNECTION.connected);
  const testType = target?.recorder_status === RECORDER.running ? "record.stop" : "record.start";

  const send = useMutation({
    mutationFn: async () => {
      if (!target) return;
      const { error } = await supabase.from("commands").insert({
        org_id: orgId,
        streamhub_id: hubId,
        input_id: target.id,
        type: testType,
      });
      if (error) throw error;
      await queryClient.invalidateQueries({ queryKey: commandsKey(hubId) });
    },
    onError: (error) => toast.error(t(errorKey(error))),
  });

  return (
    <>
      <Panel title={hubName} description={t("sim.running.body")}>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
          <span className="inline-flex items-center gap-2 font-semibold">
            <RefreshCw aria-hidden="true" className="size-4 text-info" />
            {t("sim.running")}
          </span>
          {lastTick ? <FreshnessIndicator updatedAt={lastTick} /> : null}
        </div>
        {tickError ? <FormError>{t("sim.tickError")}</FormError> : null}
      </Panel>

      <Panel title={t("sim.inputs", { count: inputs.length })}>
        {state.isError ? <FormError>{t(errorKey(state.error))}</FormError> : null}
        <ul className="grid grid-cols-1 gap-2">
          {inputs.map((input) => {
            const sim = input.state as Partial<SimState> | null;
            const bitrate = sim?.bitrate_kbps ?? 0;
            const connected = input.connection_status === CONNECTION.connected;
            return (
              <li
                key={input.id}
                className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 rounded-button border border-line bg-bg px-3 py-2"
              >
                <span className="min-w-0 truncate text-sm font-semibold">
                  <span className="tabular-nums text-text-muted">{input.hub_index}</span>{" "}
                  {input.display_name}
                </span>
                <StatusBadge status={inputStatus(input)} />
                <span className="col-span-2 flex flex-wrap gap-x-3 text-xs tabular-nums text-text-muted">
                  <span>
                    {t(connectionLabel[input.connection_status] ?? "sim.conn.disconnected")}
                  </span>
                  <span>{formatBitrate(bitrate, localeTag)}</span>
                  {input.quality ? <span>{t(`sim.quality.${input.quality}`)}</span> : null}
                  {connected && sim?.active_links !== undefined ? (
                    <span>
                      {sim.links_at_start
                        ? t("sim.links.ofStart", {
                            active: sim.active_links,
                            start: sim.links_at_start,
                          })
                        : t("sim.links", { active: sim.active_links })}
                    </span>
                  ) : null}
                  {connected && sim?.residual_loss_pct !== undefined ? (
                    <span>
                      {t("sim.residualLoss", {
                        value: formatPercent(sim.residual_loss_pct, localeTag),
                      })}
                    </span>
                  ) : null}
                  {input.recorder_status === RECORDER.running ? (
                    <span>{t("sim.recording")}</span>
                  ) : null}
                  {input.lat !== null && input.lon !== null ? (
                    <span>
                      {input.lat.toFixed(5)}, {input.lon.toFixed(5)}
                    </span>
                  ) : null}
                </span>
              </li>
            );
          })}
        </ul>
      </Panel>

      <Panel title={t("sim.outputs", { count: state.data?.outputs.length ?? 0 })}>
        <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {(state.data?.outputs ?? []).map((output) => (
            <li
              key={output.id}
              className="grid grid-cols-1 gap-0.5 rounded-button border border-line bg-bg px-3 py-2"
            >
              <span className="text-sm font-semibold">{output.name}</span>
              <span className="truncate text-xs text-text-muted">{sourceName(output.input_id)}</span>
            </li>
          ))}
        </ul>
      </Panel>

      <Panel title={t("sim.commands")} description={t("sim.commands.body")}>
        <ActionButton
          tone="secondary"
          onClick={() => send.mutate()}
          pending={send.isPending}
          disabled={!target}
          className="justify-self-start"
        >
          <Send aria-hidden="true" className="size-5" />
          {t("sim.commands.send", { type: testType })}
        </ActionButton>
        {commands.isError ? <FormError>{t(errorKey(commands.error))}</FormError> : null}
        {commands.data && commands.data.length === 0 ? (
          <p className="text-sm text-text-muted">{t("sim.commands.empty")}</p>
        ) : null}
        <ul className="grid grid-cols-1 gap-2">
          {(commands.data ?? []).map((command) => {
            const view = commandView[command.status];
            const Icon = view.icon;
            return (
              <li
                key={command.id}
                className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 rounded-button border border-line bg-bg px-3 py-2"
              >
                <span className="min-w-0 truncate font-mono text-sm">{command.type}</span>
                <span
                  className={`inline-flex items-center gap-1.5 text-xs font-semibold ${view.tone}`}
                >
                  <Icon aria-hidden="true" className="size-3.5" />
                  {t(view.label)}
                </span>
                <span className="col-span-2 flex flex-wrap gap-x-3 text-xs tabular-nums text-text-muted">
                  <span className="truncate">{sourceName(command.input_id)}</span>
                  <span>{formatClock(new Date(command.created_at).getTime(), localeTag)}</span>
                </span>
              </li>
            );
          })}
        </ul>
      </Panel>
    </>
  );
}
