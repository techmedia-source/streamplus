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
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { useAccess } from "@/components/account/access-context";
import { ActionButton, FormError, Panel } from "@/components/account/fields";
import { ConfirmSheet, FreshnessIndicator, StatusBadge } from "@/components/streamplus";
import type { StreamStatus } from "@/components/streamplus/status";
import {
  activeLinkCount,
  COMMAND,
  parseInputState,
  totalRxBitrate,
  type Command,
} from "@/contracts/agent-contract";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { useI18n, type MessageKey } from "@/i18n";
import { errorKey } from "@/lib/errors";
import { formatBitrate, formatClock } from "@/lib/format";
import { inputName, inputSlot, inputStage } from "@/lib/inputs";
import { useQualityThresholds } from "@/lib/live-data";
import { fakeAudioLevels, renderFakePreview } from "@/lib/simulator-preview";
import {
  canUseSimulator,
  CHANNEL,
  CONNECTION,
  RECORDER,
  SIM_ALERTS,
  SIM_BEAT_MS,
  SIM_COMMAND_DELAY_MS,
  SIM_FRAME_MS,
  SIM_PREVIEW_MS,
  SIM_TICK_MS,
  simCommandPlan,
  simulateTick,
  wantsPreview,
  type InputFaults,
  type SimAlertFault,
  type SimMemory,
  type SimRow,
} from "@/lib/simulator";
import {
  completeSimulatorCommand,
  lateSimulatorCommand,
  raiseSimulatorAlert,
  removeSimulator,
  sendSimulatorFrames,
  startSimulator,
  startSimulatorCommand,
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

type HubFault = "unreachable" | "auth_error";
type InputFaultKind = "degradedLink" | "highLoss" | "liveDrop" | "disconnected";

const hubFaults: { kind: "mute" | "noResponse" | HubFault; label: MessageKey }[] = [
  { kind: "mute", label: "sim.fault.mute" },
  { kind: "noResponse", label: "sim.fault.noResponse" },
  { kind: "unreachable", label: "sim.fault.unreachable" },
  { kind: "auth_error", label: "sim.fault.auth" },
];
const inputFaultKinds: { kind: InputFaultKind; label: MessageKey }[] = [
  { kind: "degradedLink", label: "sim.fault.link" },
  { kind: "highLoss", label: "sim.fault.loss" },
  { kind: "liveDrop", label: "sim.fault.drop" },
  { kind: "disconnected", label: "sim.fault.disconnect" },
];

/** One fault with its own switch: "Provoca" turns it on, "Ripristina" turns it off. */
function FaultSwitch({
  label,
  active,
  disabled = false,
  onToggle,
}: {
  label: string;
  active: boolean;
  disabled?: boolean;
  onToggle: () => void;
}) {
  const { t } = useI18n();
  return (
    <li
      data-fault-active={active}
      className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-button border border-line bg-bg px-3 py-2"
    >
      <span className="min-w-0">
        <span className="block text-sm font-semibold break-words">{label}</span>
        <span
          className={`inline-flex items-center gap-1.5 text-xs font-semibold ${active ? "text-warn" : "text-text-muted"}`}
        >
          {active ? (
            <TriangleAlert aria-hidden="true" className="size-3.5 shrink-0" />
          ) : (
            <CircleCheck aria-hidden="true" className="size-3.5 shrink-0" />
          )}
          {t(active ? "sim.fault.active" : "sim.fault.off")}
        </span>
      </span>
      <button
        type="button"
        onClick={onToggle}
        disabled={disabled}
        aria-label={`${t(active ? "sim.fault.restore" : "sim.fault.provoke")}: ${label}`}
        className="focus-ring inline-flex min-h-11 cursor-pointer items-center justify-center rounded-button border border-line-strong bg-surface px-4 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-60"
      >
        {t(active ? "sim.fault.restore" : "sim.fault.provoke")}
      </button>
    </li>
  );
}

function RunningHub({ orgId, hubId, hubName }: { orgId: string; hubId: string; hubName: string }) {
  const { t, localeTag } = useI18n();
  const queryClient = useQueryClient();
  const tick = useServerFn(tickSimulator);
  const complete = useServerFn(completeSimulatorCommand);
  const startCommand = useServerFn(startSimulatorCommand);
  const lateCommand = useServerFn(lateSimulatorCommand);
  const raiseAlert = useServerFn(raiseSimulatorAlert);
  const thresholds = useQualityThresholds(orgId);
  const [lastTick, setLastTick] = useState<number | null>(null);
  const [tickError, setTickError] = useState(false);

  // Faults live in this page only: closing it restores everything.
  const [mute, setMute] = useState(false);
  const [hubFault, setHubFault] = useState<HubFault | null>(null);
  // The fake Agent takes commands in charge and never reports their outcome.
  const [noResponse, setNoResponse] = useState(false);
  // Commands left without a result, reported late when the fault is restored.
  const stalled = useRef(new Set<string>());
  // Commands the fake Agent took in charge (`agent_fetch_commands`), until it reports their outcome.
  const taken = useRef(new Map<string, Command>());
  // The heartbeat and the link samples go out every 5 seconds, and at once when a hub fault changes.
  const lastBeat = useRef<{ at: number; fault: HubFault | null }>({ at: 0, fault: null });
  const [inputFaults, setInputFaults] = useState<Record<string, InputFaults>>({});
  const [faultInput, setFaultInput] = useState<string>("");

  // What the simulator remembers between refreshes: links, counters and the readings of the
  // 10-second window. It is never stored in the database.
  const memory = useRef<SimMemory>(new Map());
  const reconnect = useRef(new Set<string>());
  const latest = useRef({ mute, hubFault, noResponse, inputFaults, thresholds });
  latest.current = { mute, hubFault, noResponse, inputFaults, thresholds };
  // Refreshes and command outcomes never overlap: each waits for the one before.
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const enqueue = useCallback(<T,>(task: () => Promise<T>): Promise<T> => {
    const next = queue.current.then(task, task);
    queue.current = next.catch(() => undefined);
    return next;
  }, []);

  const state = useQuery({
    queryKey: stateKey(hubId),
    queryFn: async () => {
      const [inputs, outputs] = await Promise.all([
        supabase.from("inputs").select("*").eq("streamhub_id", hubId).order("hub_index"),
        supabase
          .from("outputs")
          .select("id, name, status, input_id, hub_key, kind, lockstate, present")
          .eq("streamhub_id", hubId)
          .order("kind")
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

  // The loop lives only while this page is open: one refresh every 2 seconds, computed here and
  // sent by the server through the Agent interface, with the fake Agent's own token.
  useEffect(() => {
    let active = true;
    const run = () =>
      enqueue(async () => {
        const faults = latest.current;
        // A silent Agent writes nothing at all.
        if (faults.mute) return;
        const startedAt = Date.now();
        const beat =
          startedAt - lastBeat.current.at >= SIM_BEAT_MS ||
          lastBeat.current.fault !== faults.hubFault;
        try {
          if (faults.hubFault) {
            if (beat) await tick({ data: { orgId, fault: faults.hubFault } });
          } else {
            const { data, error } = await supabase
              .from("inputs")
              .select("*")
              .eq("streamhub_id", hubId)
              .order("hub_index");
            if (error) throw error;
            const perInput: Record<string, InputFaults> = { ...faults.inputFaults };
            for (const id of reconnect.current) perInput[id] = { ...perInput[id], reconnect: true };
            const plan = simulateTick(
              data.map((row) => ({
                ...(row as unknown as SimRow),
                state: parseInputState(row.state),
              })),
              memory.current,
              { now: Date.now(), thresholds: faults.thresholds, faults: perInput },
            );
            await tick({
              data: { orgId, beat, updates: plan.updates, samples: beat ? plan.samples : [] },
            });
            memory.current = plan.memory;
            reconnect.current.clear();
          }
          if (beat) lastBeat.current = { at: startedAt, fault: faults.hubFault };
          if (!active) return;
          setLastTick(Date.now());
          setTickError(false);
          await queryClient.invalidateQueries({ queryKey: stateKey(hubId) });
        } catch {
          if (active) setTickError(true);
        }
      });
    void run();
    const id = window.setInterval(() => void run(), SIM_TICK_MS);
    return () => {
      active = false;
      window.clearInterval(id);
    };
  }, [tick, orgId, hubId, queryClient, enqueue]);

  // Every new command gets its outcome 800 ms after it arrives, as the real Agent would report:
  // done, failed while StreamHub does not answer, nothing at all while the Agent is silent.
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
          // The Agent takes the command in charge at once: it reads "in esecuzione".
          void enqueue(async () => {
            if (simCommandPlan(latest.current) === "ignore") return;
            const { commands: fetched } = await startCommand({ data: { orgId } });
            for (const command of fetched) taken.current.set(command.id, command);
          }).catch(() => undefined);
          const timer = window.setTimeout(() => {
            timers.delete(timer);
            void enqueue(async () => {
              const faults = latest.current;
              const plan = simCommandPlan(faults);
              const command = taken.current.get(commandId);
              // Never taken: the Agent was silent, or the database did not hand it over.
              if (plan === "ignore" || !command) return;
              if (plan === "stall") {
                stalled.current.add(commandId);
                return;
              }
              taken.current.delete(commandId);
              await complete({
                data: { orgId, command, ...(faults.hubFault ? { fault: faults.hubFault } : {}) },
              });
              await queryClient.invalidateQueries({ queryKey: stateKey(hubId) });
            }).catch(() => undefined);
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
  }, [complete, startCommand, orgId, hubId, queryClient, enqueue]);

  // Restoring "no response": the fake Agent reports, late, every command it had left hanging.
  const restoreResponses = () => {
    const pending = [...stalled.current];
    stalled.current.clear();
    for (const commandId of pending) {
      const command = taken.current.get(commandId);
      taken.current.delete(commandId);
      if (!command) continue;
      void enqueue(async () => {
        await lateCommand({ data: { orgId, command } });
        await queryClient.invalidateQueries({ queryKey: commandsKey(hubId) });
      }).catch(() => undefined);
    }
  };

  // Alert events: the fake Agent reports them once the fault has lasted long enough, and
  // reports their end when the fault is restored.
  const alertTimers = useRef(new Map<string, number>());
  useEffect(() => {
    const timers = alertTimers.current;
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, []);
  const reportFault = (kind: SimAlertFault, active: boolean, inputId: string | null) => {
    const plan = SIM_ALERTS[kind];
    const key = `${kind}:${inputId ?? "hub"}`;
    const waiting = alertTimers.current.get(key);
    if (waiting !== undefined) window.clearTimeout(waiting);
    alertTimers.current.delete(key);
    const send = (resolved: boolean) =>
      void raiseAlert({
        data: {
          orgId,
          event: plan.event,
          inputId: plan.scope === "input" ? inputId : null,
          resolved,
          ...(plan.value === undefined ? {} : { value: plan.value }),
          ...(plan.durationS === undefined ? {} : { durationS: plan.durationS }),
        },
      }).catch(() => undefined);
    if (!active) {
      if (plan.clears) send(true);
      return;
    }
    alertTimers.current.set(
      key,
      window.setTimeout(() => {
        alertTimers.current.delete(key);
        send(false);
      }, plan.delayMs),
    );
  };

  const inputs = state.data?.inputs ?? [];
  const latestInputs = useRef(inputs);
  latestInputs.current = inputs;
  const silent = () => latest.current.mute || latest.current.hubFault !== null;

  // A fake thumbnail every 5 seconds for the inputs that are connected or on air.
  const storePreviews = useServerFn(storeSimulatorPreviews);
  useEffect(() => {
    let busy = false;
    const run = async () => {
      if (busy || silent()) return;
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

  // A live frame with audio levels every second, only for the inputs somebody is watching: the
  // server answers with the list of watched inputs for the next round.
  const sendFrames = useServerFn(sendSimulatorFrames);
  useEffect(() => {
    let busy = false;
    let watched: string[] = [];
    const run = async () => {
      if (busy) return;
      const at = Date.now();
      const frames = silent()
        ? []
        : latestInputs.current
            .filter((input) => watched.includes(input.id) && wantsPreview(input))
            .map((input) => ({
              inputId: input.id,
              frame: {
                jpeg_base64: renderFakePreview(
                  inputName(input),
                  inputSlot(input.hub_index),
                  inputStage(input) === "live",
                  at,
                ),
                audio_levels: fakeAudioLevels(at),
              },
            }))
            .filter((item) => item.frame.jpeg_base64 !== "");
      busy = true;
      try {
        watched = (await sendFrames({ data: { orgId, frames } })).watched;
      } catch {
        // The next round tries again.
      } finally {
        busy = false;
      }
    };
    const id = window.setInterval(() => void run(), SIM_FRAME_MS);
    return () => window.clearInterval(id);
  }, [sendFrames, orgId]);

  const selectedFaultInput = inputs.some((input) => input.id === faultInput)
    ? faultInput
    : (inputs[0]?.id ?? "");
  const toggleInputFault = (kind: InputFaultKind) => {
    if (!selectedFaultInput) return;
    const active = inputFaults[selectedFaultInput]?.[kind] === true;
    // Restoring a disconnected unit brings it back at the next refresh.
    if (kind === "disconnected" && active) reconnect.current.add(selectedFaultInput);
    if (kind !== "degradedLink") reportFault(kind, !active, selectedFaultInput);
    setInputFaults((current) => ({
      ...current,
      [selectedFaultInput]: { ...current[selectedFaultInput], [kind]: !active },
    }));
  };

  const sourceName = (id: string | null) =>
    inputs.find((input) => input.id === id)?.display_name ?? t("sim.none");
  const target = inputs.find((input) => input.connection_status === CONNECTION.connected);
  const testType =
    target?.recorder_status === RECORDER.running ? COMMAND.recordHubStop : COMMAND.recordHubStart;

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
        {mute ? <p className="text-sm text-text-muted">{t("sim.paused.mute")}</p> : null}
      </Panel>

      <Panel title={t("sim.faults")} description={t("sim.faults.body")}>
        <div className="grid gap-2">
          <h3 className="text-sm font-semibold">{t("sim.faults.hub")}</h3>
          <ul className="grid grid-cols-1 gap-2">
            {hubFaults.map(({ kind, label }) => {
              const active =
                kind === "mute" ? mute : kind === "noResponse" ? noResponse : hubFault === kind;
              return (
                <FaultSwitch
                  key={kind}
                  label={t(label)}
                  active={active}
                  onToggle={() => {
                    if (kind === "mute") {
                      setMute(!active);
                      reportFault("mute", !active, null);
                    } else if (kind === "noResponse") {
                      setNoResponse(!active);
                      if (active) restoreResponses();
                    } else setHubFault(active ? null : kind);
                  }}
                />
              );
            })}
          </ul>
        </div>
        <div className="grid gap-2">
          <h3 className="text-sm font-semibold">{t("sim.faults.input")}</h3>
          <div className="grid gap-1">
            <label htmlFor="sim-fault-input" className="text-xs font-medium text-text-muted">
              {t("sim.faults.pick")}
            </label>
            <select
              id="sim-fault-input"
              value={selectedFaultInput}
              onChange={(event) => setFaultInput(event.target.value)}
              className="focus-ring min-h-11 max-w-full rounded-button border border-line bg-surface px-3 text-sm font-semibold text-text"
            >
              {inputs.map((input) => (
                <option key={input.id} value={input.id}>
                  {input.hub_index} · {input.display_name}
                </option>
              ))}
            </select>
          </div>
          <ul className="grid grid-cols-1 gap-2">
            {inputFaultKinds.map(({ kind, label }) => (
              <FaultSwitch
                key={kind}
                label={t(label)}
                active={inputFaults[selectedFaultInput]?.[kind] === true}
                disabled={!selectedFaultInput}
                onToggle={() => toggleInputFault(kind)}
              />
            ))}
          </ul>
        </div>
      </Panel>

      <Panel title={t("sim.inputs", { count: inputs.length })}>
        {state.isError ? <FormError>{t(errorKey(state.error))}</FormError> : null}
        <ul className="grid grid-cols-1 gap-2">
          {inputs.map((input) => {
            const { links, agent } = parseInputState(input.state);
            const bitrate = totalRxBitrate(links);
            const active = activeLinkCount(links);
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
                  {connected ? (
                    <span>
                      {agent.links_at_start
                        ? t("sim.links.ofStart", { active, start: agent.links_at_start })
                        : t("sim.links", { active })}
                    </span>
                  ) : null}
                  {connected && agent.residual_loss_pct !== null ? (
                    <span>
                      {t("sim.residualLoss", {
                        value: formatPercent(agent.residual_loss_pct, localeTag),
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
              <span className="flex items-center gap-1.5 text-sm font-semibold">
                {output.name}
                <span className="text-xs font-medium text-text-muted">
                  {output.kind.toUpperCase()}
                  {output.lockstate ? ` · ${t("regia.output.locked")}` : ""}
                  {!output.present ? ` · ${t("regia.output.absent")}` : ""}
                </span>
              </span>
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
