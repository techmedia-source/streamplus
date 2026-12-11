import { ArrowRightLeft, LogOut, Pause, Play, Square, Trash2, UserX } from "lucide-react";
import { useEffect, useId, useState } from "react";
import type { ReactNode } from "react";

import {
  AgentBanner,
  AgentSetupNotice,
  AlertCard,
  AlertNoteSheetBody,
  BrandLogo,
  BrandMark,
  CommandButton,
  AdminLogList,
  CommandLogList,
  CommandSnippet,
  CommandStatusRow,
  AgentOfflineNotice,
  DryRunNotice,
  CommandToast,
  ConfirmSheet,
  ConfirmSheetBody,
  FreshnessIndicator,
  HoldToConfirmButton,
  InputCard,
  InputDetail,
  InputPreview,
  InputStageBadge,
  InputTile,
  LinkChart,
  LocaleToggle,
  MasterStatusBar,
  MapUnitMarker,
  UnlocatedUnits,
  OnAirPill,
  ParamSlider,
  QualityLight,
  RecordingMark,
  RoutingMatrix,
  showCommandToast,
  SignalBars,
  StaleNote,
  StatusBadge,
  ThemeToggle,
  Timecode,
  VuMeter,
  type CommandState,
  type AdminLogEntry,
  type LogEntry,
  type MatrixOutput,
  type MatrixRow,
  type StreamStatus,
} from "@/components/streamplus";
import { EMPTY_INPUT_STATE, type InputStateJson } from "@/contracts/agent-contract";
import { useI18n } from "@/i18n";
import { AGENT_IMAGE_PROVISIONAL, dockerRunCommand, envFileContents } from "@/lib/agent-install";
import { brandLabelKey } from "@/lib/brand";
import { useNow } from "@/lib/freshness";
import { STAGE_ORDER } from "@/lib/inputs";
import { DEFAULT_QUALITY_THRESHOLDS } from "@/lib/quality";
import type { OutputKind, RouteCell } from "@/lib/routing";
import { cn } from "@/lib/utils";

const colorTokens = [
  { name: "bg", swatch: "bg-bg" },
  { name: "surface", swatch: "bg-surface" },
  { name: "surface-raised", swatch: "bg-surface-raised" },
  { name: "text", swatch: "bg-text" },
  { name: "text-muted", swatch: "bg-text-muted" },
  { name: "onair", swatch: "bg-onair" },
  { name: "onair-pill", swatch: "bg-onair-pill" },
  { name: "ready", swatch: "bg-ready" },
  { name: "warn", swatch: "bg-warn" },
  { name: "error", swatch: "bg-error" },
  { name: "info", swatch: "bg-info" },
  { name: "offline", swatch: "bg-offline" },
];

const typeScale = [
  { size: "34", className: "text-2xl font-semibold" },
  { size: "28", className: "text-xl font-semibold" },
  { size: "20", className: "text-lg font-semibold" },
  { size: "16", className: "text-base" },
  { size: "14", className: "text-sm" },
  { size: "12", className: "text-xs" },
];

const statuses: StreamStatus[] = ["onair", "ready", "warn", "error", "offline"];
const commandStates: CommandState[] = ["pending", "success", "error", "timeout"];

const demoButtonClass =
  "focus-ring inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-button border border-line-strong bg-surface px-4 text-sm font-semibold text-text";

const matrixRows: MatrixRow[] = [
  { id: "a", name: "Piazza Duomo", slot: "IN 1", stage: "live" },
  { id: "b", name: "Inviata Senato", slot: "IN 2", stage: "live" },
  { id: "c", name: "Studio mobile", slot: "IN 5", stage: "connected" },
];
const matrixGroups: { kind: OutputKind; outputs: MatrixOutput[] }[] = [
  {
    kind: "sdi",
    outputs: [
      { id: "s1", kind: "sdi", name: "SDI 1", locked: false, state: "playing", sourceName: "Piazza Duomo" },
      { id: "s2", kind: "sdi", name: "SDI 2", locked: false, state: "stopped", sourceName: null },
      { id: "s3", kind: "sdi", name: "SDI 3", locked: true, state: "playing", sourceName: "Inviata Senato" },
      { id: "s4", kind: "sdi", name: "SDI 4", locked: false, state: "absent", sourceName: null },
    ],
  },
  {
    kind: "ndi",
    outputs: [
      { id: "n1", kind: "ndi", name: "NDI 1", locked: false, state: "playing", sourceName: "Piazza Duomo" },
    ],
  },
  {
    kind: "ip",
    outputs: [
      { id: "i1", kind: "ip", name: "YouTube", locked: false, state: "error", sourceName: "Studio mobile" },
    ],
  },
];
const matrixCells: Record<string, RouteCell> = {
  "a:s1": "current",
  "b:s1": "pending",
  "c:s1": "waiting",
  "b:s3": "current",
  "a:s3": "locked",
  "c:s3": "locked",
  "a:s4": "absent",
  "b:s4": "absent",
  "c:s4": "absent",
  "a:n1": "current",
  "b:n1": "readonly",
  "c:n1": "readonly",
  "c:i1": "current",
};
const matrixCell = (row: MatrixRow, output: MatrixOutput): RouteCell =>
  matrixCells[`${row.id}:${output.id}`] ?? "available";

const adminLogEntries: AdminLogEntry[] = [
  {
    id: "a1",
    time: "11/12/2026, 07:12:40",
    user: "Giulia Ferri",
    action: "Nome dell'uscita cambiato",
    subject: "SDI 1",
    changes: ["Nome: vuoto → Regia 1"],
  },
  {
    id: "a2",
    time: "11/12/2026, 07:10:02",
    user: "Agent",
    action: "Agent registrato",
    subject: "StreamHub Milano",
    changes: ["Versione: 1.0.0"],
  },
  {
    id: "a3",
    time: "11/12/2026, 07:04:18",
    user: "Marco Bassi",
    action: "Ruolo cambiato",
    subject: "Sara Conti",
    changes: ["Ruolo: Operatore → Regia"],
  },
  {
    id: "a4",
    time: "11/12/2026, 06:58:51",
    user: "Marco Bassi",
    action: "StreamHub aggiunto",
    subject: "StreamHub Milano",
    changes: ["Nome: StreamHub Milano", "Posizione: Regia Milano, rack 2"],
  },
];

const logEntries: LogEntry[] = [
  { id: "1", time: "10/12/2026, 20:41:07", user: "Rita Regia", input: "Piazza Duomo", command: "Manda su uscita SDI", params: "→ SDI 1 (SDI) · sostituisce Studio mobile", phase: "done", error: null, duration: "820 ms" },
  { id: "2", time: "10/12/2026, 20:39:52", user: "Otto Operatore", input: "Inviata Senato", command: "Avvia diretta", params: null, phase: "failed", error: "StreamHub did not answer", duration: "1,4 s" },
  { id: "3", time: "10/12/2026, 20:38:10", user: "Utente senza nome", input: "IN 5", command: "Latenza", params: "1.200 ms", phase: "expired", error: null, duration: null },
  { id: "4", time: "10/12/2026, 20:37:44", user: "Olga Owner", input: "Studio mobile", command: "Ferma diretta", params: null, phase: "running", error: null, duration: null },
  { id: "5", time: "10/12/2026, 20:35:02", user: "Rita Regia", input: "Piazza Duomo", command: "Registra su StreamHub", params: null, phase: "failed", error: "Nessun esito dall'Agent", late: "Esito arrivato in ritardo: eseguito", duration: "1 min 12 s" },
];

/** One catalog entry, rendered once in each theme. */
function Showcase({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="grid gap-4">
      <div>
        <h2 id={headingId} className="text-lg font-semibold">
          {title}
        </h2>
        <p className="text-sm text-text-muted">{description}</p>
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        {(["dark", "light"] as const).map((theme) => (
          <div
            key={theme}
            data-testid={`panel-${theme}`}
            className={cn(
              theme === "dark" ? "theme-dark" : "theme-light",
              "min-w-0 rounded-card border border-line bg-bg p-4 text-text",
            )}
          >
            <p className="mb-4 text-xs font-semibold tracking-wide text-text-muted uppercase">
              {t(theme === "dark" ? "theme.dark" : "theme.light")}
            </p>
            {children}
          </div>
        ))}
      </div>
    </section>
  );
}

function Caption({ children }: { children: ReactNode }) {
  return <p className="mb-2 text-xs text-text-muted">{children}</p>;
}

function useDemoLevels(running: boolean) {
  const [levels, setLevels] = useState({ left: -24, right: -27 });
  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => {
      const wave = Math.sin(Date.now() / 600) * 12;
      setLevels({
        left: -20 + wave + Math.random() * 10,
        right: -23 + wave + Math.random() * 10,
      });
    }, 120);
    return () => window.clearInterval(id);
  }, [running]);
  return levels;
}

function VuDemo() {
  const { t } = useI18n();
  const [running, setRunning] = useState(false);
  useEffect(() => {
    setRunning(!window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }, []);
  const levels = useDemoLevels(running);
  const Icon = running ? Pause : Play;
  return (
    <div className="grid gap-3">
      <VuMeter left={levels.left} right={levels.right} />
      <div>
        <button type="button" onClick={() => setRunning(!running)} className={demoButtonClass}>
          <Icon aria-hidden="true" className="size-4" />
          {t(running ? "catalog.vu.pause" : "catalog.vu.play")}
        </button>
      </div>
    </div>
  );
}

function HoldDemo() {
  const { t } = useI18n();
  const [count, setCount] = useState(0);
  const confirm = () => setCount((value) => value + 1);
  return (
    <div className="grid gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <HoldToConfirmButton label={t("catalog.hold.stop")} tone="onair" onConfirm={confirm} />
        <HoldToConfirmButton
          label={t("catalog.hold.eject")}
          tone="onair"
          icon={LogOut}
          onConfirm={confirm}
        />
        <HoldToConfirmButton
          label={t("catalog.hold.delete")}
          tone="error"
          icon={Trash2}
          onConfirm={confirm}
        />
        <HoldToConfirmButton
          label={t("catalog.hold.revoke")}
          tone="error"
          icon={UserX}
          onConfirm={confirm}
        />
      </div>
      <p role="status" className="text-sm font-medium">
        {t("catalog.hold.count", { count })}
      </p>
      <div className="grid max-w-sm gap-4">
        <div>
          <Caption>{t("catalog.hold.half")}</Caption>
          <HoldToConfirmButton
            label={t("hold.holding")}
            tone="onair"
            previewProgress={0.5}
            onConfirm={() => {}}
          />
        </div>
        <div>
          <Caption>{t("catalog.hold.pendingState")}</Caption>
          <HoldToConfirmButton
            label={t("catalog.hold.stop")}
            tone="onair"
            pending
            onConfirm={() => {}}
          />
        </div>
        <div>
          <Caption>{t("catalog.hold.disabled")}</Caption>
          <HoldToConfirmButton
            label={t("catalog.hold.stop")}
            tone="onair"
            disabled
            onConfirm={() => {}}
          />
        </div>
      </div>
    </div>
  );
}

function SheetDemo() {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const routeDetails = [
    { label: t("catalog.sheet.source"), value: "IN 3 · Inviato Roma" },
    { label: t("catalog.sheet.destination"), value: "Regia 1 · SDI 2" },
  ];
  return (
    <div className="grid gap-4">
      <div className="rounded-card border border-line bg-surface">
        <ConfirmSheetBody
          title={t("catalog.sheet.routeTitle")}
          description={t("catalog.sheet.routeBody")}
          details={routeDetails}
          confirmLabel={t("catalog.sheet.routeConfirm")}
          icon={ArrowRightLeft}
          onConfirm={() => {}}
          onCancel={() => {}}
        />
      </div>
      <div className="rounded-card border border-line bg-surface">
        <ConfirmSheetBody
          title={t("catalog.sheet.stopTitle")}
          description={t("catalog.sheet.stopBody")}
          details={[{ label: t("catalog.sheet.source"), value: "IN 3 · Inviato Roma" }]}
          confirmLabel={t("catalog.sheet.stopConfirm")}
          tone="onair"
          icon={Square}
          onConfirm={() => {}}
          onCancel={() => {}}
        />
      </div>
      <div className="rounded-card border border-line bg-surface">
        <ConfirmSheetBody
          title={t("catalog.sheet.deleteTitle")}
          description={t("catalog.sheet.deleteBody")}
          details={[{ label: t("catalog.sheet.profile"), value: "1080p50 · 6 Mb/s" }]}
          confirmLabel={t("catalog.sheet.deleteConfirm")}
          tone="error"
          icon={Trash2}
          pending
          onConfirm={() => {}}
          onCancel={() => {}}
        />
      </div>
      <div>
        <button type="button" onClick={() => setOpen(true)} className={demoButtonClass}>
          {t("catalog.sheet.open")}
        </button>
      </div>
      <ConfirmSheet
        open={open}
        onOpenChange={setOpen}
        title={t("catalog.sheet.routeTitle")}
        description={t("catalog.sheet.routeBody")}
        details={routeDetails}
        confirmLabel={t("catalog.sheet.routeConfirm")}
        icon={ArrowRightLeft}
        onConfirm={() => setOpen(false)}
      />
    </div>
  );
}

function ToastDemo() {
  const { t } = useI18n();
  const detail = (state: CommandState) =>
    state === "error"
      ? t("catalog.toast.errorDetail")
      : state === "timeout"
        ? t("catalog.toast.timeoutDetail")
        : undefined;
  return (
    <div className="grid gap-3">
      {commandStates.map((state) => (
        <div key={state} className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
          <CommandToast
            state={state}
            command={t("catalog.toast.command")}
            detail={detail(state)}
            onRetry={() => {}}
            onDismiss={() => {}}
          />
          <button
            type="button"
            className={demoButtonClass}
            onClick={() =>
              showCommandToast({
                state,
                command: t("catalog.toast.command"),
                detail: detail(state),
              })
            }
          >
            {t("catalog.toast.show")}
          </button>
        </div>
      ))}
    </div>
  );
}

function FreshnessDemo({ base }: { base: number }) {
  const { t } = useI18n();
  const [updatedAt, setUpdatedAt] = useState(() => Date.now());
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        <FreshnessIndicator updatedAt={base} now={base} />
        <FreshnessIndicator updatedAt={base - 4_000} now={base} />
        <FreshnessIndicator updatedAt={base - 10_000} now={base} />
        <FreshnessIndicator updatedAt={base - 11_000} now={base} />
        <FreshnessIndicator updatedAt={base - 95_000} now={base} />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-xs text-text-muted">{t("catalog.fresh.live")}</span>
        <FreshnessIndicator updatedAt={updatedAt} />
        <button type="button" onClick={() => setUpdatedAt(Date.now())} className={demoButtonClass}>
          {t("catalog.fresh.refresh")}
        </button>
      </div>
    </div>
  );
}

function InputCards({ base }: { base: number }) {
  const { t } = useI18n();
  const [selected, setSelected] = useState("IN 2");
  const now = useNow();
  const running = now - base;
  const pick = (slot: string) => () => setSelected(slot);
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <InputCard
        slot="IN 1"
        name="Inviato Roma · Montecitorio"
        source="PRO460 · Roma"
        status="onair"
        elapsedMs={2_715_000 + running}
        signalLevel={5}
        bitrateKbps={6200}
        latencyMs={800}
        updatedAt={now - 1_000}
        now={now}
        selected={selected === "IN 1"}
        onSelect={pick("IN 1")}
      />
      <InputCard
        slot="IN 2"
        name="Troupe Milano · Piazza Duomo"
        source="AIR320 · Milano"
        status="ready"
        elapsedMs={312_000 + running}
        signalLevel={4}
        bitrateKbps={4800}
        latencyMs={1200}
        updatedAt={now - 2_000}
        now={now}
        selected={selected === "IN 2"}
        onSelect={pick("IN 2")}
      />
      <InputCard
        slot="IN 3"
        name="Mobile Napoli · Lungomare"
        source="MoJoPro · Napoli"
        status="warn"
        elapsedMs={95_000 + running}
        signalLevel={2}
        bitrateKbps={1100}
        latencyMs={2400}
        message={t("catalog.demo.lowBitrate")}
        updatedAt={now - 3_000}
        now={now}
        selected={selected === "IN 3"}
        onSelect={pick("IN 3")}
      />
      <InputCard
        slot="IN 4"
        name="Studio Torino"
        source="RACK400 · Torino"
        status="error"
        signalLevel={1}
        bitrateKbps={300}
        message={t("catalog.demo.decodeError")}
        updatedAt={now - 2_000}
        now={now}
        selected={selected === "IN 4"}
        onSelect={pick("IN 4")}
      />
      <InputCard
        slot="IN 5"
        name="Inviato Bruxelles"
        source="PRO380 · Bruxelles"
        status="offline"
        signalLevel={0}
        updatedAt={now - 1_000}
        now={now}
        selected={selected === "IN 5"}
        onSelect={pick("IN 5")}
      />
      <InputCard
        slot="IN 6"
        name="Troupe Palermo · Porto"
        source="AIR320 · Palermo"
        status="onair"
        elapsedMs={1_204_000}
        signalLevel={3}
        bitrateKbps={3900}
        latencyMs={1500}
        updatedAt={base - 47_000}
        now={base}
        selected={selected === "IN 6"}
        onSelect={pick("IN 6")}
      />
    </div>
  );
}

const demoLink = (name: string, rx: number, rtt: number, loss: number) => ({
  name,
  rx_bitrate: rx,
  tx_bitrate: Math.round(rx * 0.02),
  rtt,
  owdR: Math.round(rtt / 2),
  rx_percent_lost: loss,
  rx_lost_nb_packets: 0,
  tx_percent_lost: 0,
  tx_lost_nb_packets: 0,
  recv_packets: 0,
  recv_bytes: 0,
  send_packets: 0,
  send_bytes: 0,
});

/** Fake `inputs.state`, in the shape of the Agent contract. */
const demoState: InputStateJson = {
  liveInfo: {
    resolution: "HDTV_1080I",
    videoFrequency: "FR_50_HZ",
    delay: 1500,
    videoBitrateMode: "VBR",
    videoCappedBitrate: 6000,
    videoMinBitrate: 500,
    videoMaxBitrate: 8000,
    liveMinLatency: 800,
    liveMaxLatency: 5000,
    videoInput: "SDI",
    audioChannelMode: "STEREO",
    liveProfileID: "0",
  },
  links: [
    demoLink("5G-1", 2600, 48, 0),
    demoLink("5G-2", 2100, 210, 2),
    demoLink("LTE-1", 1700, 520, 6),
    demoLink("Wi-Fi", 0, 0, 0),
  ],
  streamStats: null,
  agent: {
    links_at_start: 4,
    residual_loss_pct: 0.12,
    quality: "warn",
    links_active: 3,
    quality_reason: "links_lost",
  },
};

function demoSeries(base: number) {
  const points = (offset: number, rtt: number, loss: number) =>
    Array.from({ length: 60 }, (_, index) => ({
      t: base - (59 - index) * 5_000,
      rtt: Math.round(rtt + Math.sin((index + offset) / 4) * rtt * 0.3),
      loss: index > 40 && index < 48 ? loss : 0,
    }));
  return [
    { name: "5G-1", points: points(0, 60, 0) },
    { name: "5G-2", points: points(3, 180, 4) },
    { name: "LTE-1", points: points(6, 320, 9).slice(0, 30) },
  ];
}

function ChartDemo({ base }: { base: number }) {
  const { t } = useI18n();
  const series = demoSeries(base);
  return (
    <div className="grid gap-4">
      <LinkChart
        title={t("chart.rtt")}
        metric="rtt"
        series={series}
        now={base}
        floor={200}
        format={(value) => t("unit.ms", { value })}
      />
      <LinkChart
        title={t("chart.loss")}
        metric="loss"
        series={series}
        now={base}
        floor={5}
        format={(value) => `${value}%`}
      />
    </div>
  );
}

function SliderDemo() {
  const { t } = useI18n();
  const [value, setValue] = useState(1500);
  return (
    <ParamSlider
      label={t("cmd.setLatency")}
      min={800}
      max={5000}
      step={50}
      value={value}
      format={(ms) => t("unit.ms", { value: ms })}
      onCommit={setValue}
    />
  );
}

function CommandsDemo({ base }: { base: number }) {
  const { t } = useI18n();
  return (
    <div className="grid gap-3">
      <HoldToConfirmButton label={t("cmd.liveStop")} tone="onair" onConfirm={() => {}} className="w-full" />
      <CommandButton label={t("cmd.recordHubStart")} icon={Square} onPress={() => {}} />
      <SliderDemo />
      <ul className="grid gap-1.5">
        <CommandStatusRow label={t("cmd.liveStart")} phase="done" sentAt={base - 30_000} />
      </ul>
    </div>
  );
}

function TileDemo({ base }: { base: number }) {
  const [selected, setSelected] = useState("IN 1");
  const pick = (slot: string) => () => setSelected(slot);
  return (
    <div className="grid gap-6">
      <div className="grid gap-3 sm:grid-cols-2">
        <InputTile
          layout="row"
          name="Roma · Montecitorio"
          slot="IN 1"
          stage="live"
          quality="good"
          recording="on"
          previewSrc={null}
          mine
          updatedAt={base - 2000}
          now={base}
          selected={selected === "IN 1"}
          onSelect={pick("IN 1")}
        />
        <InputTile
          layout="row"
          name="Palermo · Porto"
          slot="IN 6"
          stage="live"
          quality="bad"
          recording="error"
          previewSrc={null}
          updatedAt={base - 47_000}
          now={base}
          selected={selected === "IN 6"}
          onSelect={pick("IN 6")}
        />
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <InputTile
          name="Milano · Piazza Affari"
          slot="IN 2"
          stage="live"
          quality="warn"
          recording="off"
          previewSrc={null}
          updatedAt={base - 1000}
          now={base}
        />
        <InputTile
          name="Torino · Porta Nuova"
          slot="IN 4"
          stage="connected"
          quality="good"
          recording="off"
          previewSrc={null}
          updatedAt={base - 3000}
          now={base}
        />
        <InputTile
          name="Bologna · Piazza Maggiore"
          slot="IN 5"
          stage="connecting"
          quality={null}
          recording="off"
          previewSrc={null}
          updatedAt={base - 1000}
          now={base}
        />
        <InputTile
          name="Firenze · Duomo"
          slot="IN 8"
          stage="free"
          quality={null}
          recording="off"
          previewSrc={null}
          updatedAt={base - 4000}
          now={base}
        />
        <InputTile
          name="Napoli · Lungomare"
          slot="IN 3"
          stage="live"
          quality="good"
          recording="off"
          previewSrc={null}
          updatedAt={base - 23_000}
          now={base}
          staleReason="hub_unreachable"
        />
        <InputTile
          name="Genova · Porto Antico"
          slot="IN 7"
          stage="connected"
          quality="good"
          recording="off"
          previewSrc={null}
          updatedAt={base - 61_000}
          now={base}
          staleReason="hub_auth_error"
        />
        <InputTile
          name="Bari · Fiera"
          slot="IN 9"
          stage="free"
          quality={null}
          recording="off"
          previewSrc={null}
          updatedAt={null}
          now={base}
          staleReason="not_installed"
          canInstall
        />
        <InputTile
          name="Bari · Stazione"
          slot="IN 10"
          stage="free"
          quality={null}
          recording="off"
          previewSrc={null}
          updatedAt={null}
          now={base}
          staleReason="not_installed"
        />
      </div>
    </div>
  );
}

export function CatalogPage() {
  const { t } = useI18n();
  // Fake data is anchored to the moment the catalog opens, in the browser.
  const [base] = useState(() => Date.now());

  return (
    <div className="min-h-screen bg-bg text-text">
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center gap-3 px-4 py-4">
          <div className="min-w-0 flex-1 basis-64">
            <p className="text-xs font-semibold tracking-wide text-text-muted uppercase">
              StreamPlus · {t("app.tagline")}
            </p>
            <h1 className="text-xl font-semibold">{t("catalog.title")}</h1>
            <p className="text-sm text-text-muted">{t("catalog.subtitle")}</p>
          </div>
          <ThemeToggle />
          <LocaleToggle />
        </div>
      </header>

      <div className="mx-auto grid max-w-[1600px] gap-12 px-4 py-8">
        <Showcase title={t("catalog.foundations")} description={t("catalog.foundations.desc")}>
          <div className="grid gap-6">
            <div>
              <Caption>{t("catalog.colors")}</Caption>
              <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
                {colorTokens.map((token) => (
                  <li
                    key={token.name}
                    className="flex items-center gap-2 rounded-button border border-line bg-surface p-2"
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        "size-8 shrink-0 rounded-md border border-line-strong",
                        token.swatch,
                      )}
                    />
                    <span className="min-w-0 truncate font-mono text-xs">{token.name}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <Caption>{t("catalog.type")}</Caption>
              <ul className="grid gap-2">
                {typeScale.map((step) => (
                  <li
                    key={step.size}
                    className="grid grid-cols-[2rem_minmax(0,1fr)] items-baseline gap-3"
                  >
                    <span className="font-mono text-xs text-text-muted">{step.size}</span>
                    <span className={cn("truncate", step.className)}>
                      {t("catalog.type.sample")}
                    </span>
                  </li>
                ))}
                <li className="grid grid-cols-[2rem_minmax(0,1fr)] items-baseline gap-3">
                  <span className="font-mono text-xs text-text-muted">TC</span>
                  <Timecode value="01:24:07" className="text-lg" />
                </li>
              </ul>
            </div>
            <div>
              <Caption>{t("catalog.radii")}</Caption>
              <div className="flex flex-wrap gap-3 text-xs">
                <span className="flex h-16 w-28 items-center justify-center rounded-card border border-line-strong bg-surface">
                  {t("catalog.radii.card")}
                </span>
                <span className="flex h-16 w-28 items-center justify-center rounded-button border border-line-strong bg-surface">
                  {t("catalog.radii.button")}
                </span>
                <span className="flex h-16 w-28 items-center justify-center rounded-full border border-line-strong bg-surface">
                  {t("catalog.radii.pill")}
                </span>
              </div>
            </div>
          </div>
        </Showcase>

        <Showcase title="MasterStatusBar" description={t("catalog.master.desc")}>
          <div className="grid gap-3">
            <MasterStatusBar
              className="rounded-card border"
              orgName={t("catalog.demo.org")}
              hubName={t("catalog.demo.hub")}
              onAir={2}
              connected={5}
              alarms={0}
              agentOnline
              updatedAt={base - 2_000}
              now={base}
            />
            <MasterStatusBar
              className="rounded-card border"
              orgName={t("catalog.demo.org")}
              hubName={t("catalog.demo.hub")}
              onAir={1}
              connected={4}
              alarms={3}
              agentOnline
              updatedAt={base - 1_000}
              now={base}
            />
            <MasterStatusBar
              className="rounded-card border"
              orgName={t("catalog.demo.org")}
              hubName={t("catalog.demo.hub")}
              onAir={1}
              connected={4}
              alarms={3}
              agentOnline={false}
              updatedAt={base - 64_000}
              now={base}
            />
          </div>
        </Showcase>

        <Showcase title="OnAirPill" description={t("catalog.onair.desc")}>
          <div className="flex flex-wrap items-center gap-3">
            <OnAirPill />
            <OnAirPill elapsed="00:45:15" />
            <OnAirPill size="sm" />
            <span className="flex items-center gap-2">
              <OnAirPill pulse={false} />
              <span className="text-xs text-text-muted">{t("catalog.onair.static")}</span>
            </span>
          </div>
        </Showcase>

        <Showcase title="StatusBadge" description={t("catalog.badge.desc")}>
          <div className="grid gap-3">
            <div className="flex flex-wrap gap-2">
              {statuses.map((status) => (
                <StatusBadge key={status} status={status} />
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-text-muted">{t("catalog.badge.stale")}</span>
              {statuses.map((status) => (
                <StatusBadge key={status} status={status} stale />
              ))}
            </div>
          </div>
        </Showcase>

        <Showcase title="InputCard" description={t("catalog.input.desc")}>
          <InputCards base={base} />
        </Showcase>

        <Showcase title="InputStageBadge" description={t("catalog.stage.desc")}>
          <div className="grid gap-3">
            <div className="flex flex-wrap gap-2">
              {STAGE_ORDER.map((stage) => (
                <InputStageBadge key={stage} stage={stage} />
              ))}
              <InputStageBadge stage="connecting" leaving />
            </div>
            <div className="flex flex-wrap gap-2">
              {STAGE_ORDER.map((stage) => (
                <InputStageBadge key={stage} stage={stage} stale />
              ))}
            </div>
            <div className="flex flex-wrap gap-4">
              <RecordingMark state="on" />
              <RecordingMark state="error" />
              <RecordingMark state="on" stale />
            </div>
          </div>
        </Showcase>

        <Showcase title="QualityLight" description={t("catalog.quality.desc")}>
          <div className="flex flex-wrap gap-x-6 gap-y-3">
            <QualityLight quality="good" />
            <QualityLight quality="warn" />
            <QualityLight quality="bad" />
            <QualityLight quality={null} />
            <QualityLight quality="good" stale />
          </div>
        </Showcase>

        <Showcase title="InputPreview" description={t("catalog.preview.desc")}>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {STAGE_ORDER.map((stage) => (
              <InputPreview key={stage} src={null} name="Demo" stage={stage} />
            ))}
          </div>
        </Showcase>

        <Showcase title="InputTile" description={t("catalog.tile.desc")}>
          <TileDemo base={base} />
        </Showcase>

        <Showcase title="AgentBanner" description={t("catalog.agentBanner.desc")}>
          <AgentBanner
            agents={[
              { hubName: "StreamHub Roma", lastSeenAt: base - 42_000 },
              { hubName: "StreamHub Milano", lastSeenAt: base - 190_000 },
            ]}
          />
        </Showcase>

        <Showcase title="AgentSetupNotice" description={t("catalog.setupNotice.desc")}>
          <div className="grid gap-3">
            <AgentSetupNotice
              hubs={[
                { id: "bari", name: "StreamHub Bari" },
                { id: "genova", name: "StreamHub Genova" },
              ]}
              action={() => (
                <span className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-info underline underline-offset-4">
                  {t("agent.notInstalled.open")}
                </span>
              )}
            />
            <AgentSetupNotice hubs={[{ id: "bari", name: "StreamHub Bari" }]} />
          </div>
        </Showcase>

        <Showcase title="StaleNote" description={t("catalog.staleNote.desc")}>
          <div className="grid gap-2">
            <StaleNote reason="agent_unreachable" updatedAt={base - 47_000} />
            <StaleNote reason="hub_unreachable" updatedAt={base - 23_000} />
            <StaleNote reason="hub_auth_error" updatedAt={base - 61_000} />
            <StaleNote reason="agent_starting" updatedAt={null} />
            <StaleNote reason="not_installed" updatedAt={null} canInstall />
            <StaleNote reason="not_installed" updatedAt={null} />
          </div>
        </Showcase>

        <Showcase title="MapUnitMarker · UnlocatedUnits" description={t("catalog.map.desc")}>
          <div className="flex flex-wrap gap-3">{(["onair", "ready", "warn", "offline"] as const).map((tone) => <MapUnitMarker key={tone} name="Piazza Duomo" tone={tone} onSelect={() => {}} />)}<MapUnitMarker name="Inviata Senato" tone="onair" selected onSelect={() => {}} /></div>
          <UnlocatedUnits units={[{ id: "a", name: "Studio mobile" }, { id: "b", name: "Piazza Duomo", lastAt: "2026-12-11T12:00:00Z" }]} onSelect={() => {}} />
          <UnlocatedUnits units={[]} onSelect={() => {}} />
        </Showcase>
        <Showcase title="InputDetail" description={t("catalog.detail.desc")}>
          <div className="grid gap-6">
            <InputDetail
              className="max-w-100 rounded-card border border-line bg-surface p-4"
              name="Roma · Montecitorio"
              slot="IN 1"
              hubName="StreamHub Roma"
              stage="live"
              quality="warn"
              recording="on"
              previewSrc={null}
              state={demoState}
              thresholds={DEFAULT_QUALITY_THRESHOLDS}
              product="PRO460"
              firmware="3.9.1"
              uid="SIM-01"
              missionId="M-204"
              lat={41.9009}
              lon={12.4788}
              updatedAt={base - 2000}
              now={base}
              audioLevels={[
                { peak: -14, decay: -22 },
                { peak: -4, decay: -12 },
              ]}
              commands={<CommandsDemo base={base} />}
              chart={<ChartDemo base={base} />}
              onClose={() => {}}
            />
            <InputDetail
              className="max-w-100 rounded-card border border-line bg-surface p-4"
              name="Palermo · Porto"
              slot="IN 6"
              hubName="StreamHub Roma"
              stage="live"
              quality="bad"
              recording="error"
              previewSrc={null}
              message="Video signal lost"
              state={demoState}
              thresholds={DEFAULT_QUALITY_THRESHOLDS}
              product="AIR320"
              updatedAt={base - 47_000}
              now={base}
            />
            <InputDetail
              className="max-w-100 rounded-card border border-line bg-surface p-4"
              name="Napoli · Lungomare"
              slot="IN 3"
              hubName="StreamHub Napoli"
              stage="live"
              quality="good"
              recording="off"
              previewSrc={null}
              state={demoState}
              thresholds={DEFAULT_QUALITY_THRESHOLDS}
              updatedAt={base - 23_000}
              now={base}
              staleReason="hub_unreachable"
            />
            <InputDetail
              className="max-w-100 rounded-card border border-line bg-surface p-4"
              name="Bari · Fiera"
              slot="IN 9"
              hubName="StreamHub Bari"
              stage="free"
              quality={null}
              recording="off"
              previewSrc={null}
              state={EMPTY_INPUT_STATE}
              thresholds={DEFAULT_QUALITY_THRESHOLDS}
              updatedAt={null}
              now={base}
              staleReason="not_installed"
              canInstall
              installAction={
                <span className="inline-flex min-h-11 items-center text-sm font-semibold text-info underline underline-offset-4">
                  {t("agent.notInstalled.open")}
                </span>
              }
            />
          </div>
        </Showcase>

        <Showcase title="RoutingMatrix" description={t("catalog.matrix.desc")}>
          <div className="grid gap-4">
            <RoutingMatrix
              caption="Demo"
              rows={matrixRows}
              groups={matrixGroups}
              cell={matrixCell}
              onPick={() => undefined}
            />
            <RoutingMatrix
              caption="Demo"
              rows={matrixRows.slice(0, 2)}
              groups={matrixGroups.slice(0, 1)}
              cell={matrixCell}
              onPick={() => undefined}
              stale
            />
            <RoutingMatrix
              caption="Demo"
              rows={[]}
              groups={matrixGroups.slice(0, 1)}
              cell={matrixCell}
              onPick={() => undefined}
            />
          </div>
        </Showcase>

        <Showcase title="BrandLogo · BrandMark" description={t("catalog.brand.desc")}>
          <div className="grid gap-6">
            <BrandLogo payoff className="w-80 max-w-full" />
            <BrandLogo className="w-64 max-w-full" />
            <BrandLogo layout="horizontal" className="w-44" />
            <BrandLogo layout="horizontal" dot="onair" degraded className="w-44" />
            <ul className="flex flex-wrap gap-6">
              {(
                [
                  { dot: "brand", degraded: false },
                  { dot: "ready", degraded: false },
                  { dot: "onair", degraded: false },
                  { dot: "onair", degraded: true },
                  { dot: "ready", degraded: true },
                  { dot: "stale", degraded: false },
                ] as const
              ).map((state) => {
                const key = brandLabelKey(state);
                return (
                  <li key={`${state.dot}-${state.degraded}`} className="grid justify-items-center gap-2">
                    <BrandMark tile {...state} className="size-16" />
                    <span className="text-xs text-text-muted">{key ? t(key) : "StreamPlus"}</span>
                  </li>
                );
              })}
            </ul>
            <div className="flex items-end gap-6">
              <BrandMark className="size-12" />
              <BrandMark small className="size-8" />
              <BrandMark small className="size-4" />
            </div>
          </div>
        </Showcase>

        <Showcase title="CommandLogList" description={t("catalog.log.desc")}>
          <div className="grid gap-4">
            <CommandLogList entries={logEntries} layout="table" />
            <CommandLogList entries={logEntries.slice(0, 2)} layout="cards" />
          </div>
        </Showcase>

        <Showcase title="AdminLogList" description={t("catalog.adminLog.desc")}>
          <div className="grid gap-4">
            <AdminLogList entries={adminLogEntries} layout="table" />
            <AdminLogList entries={adminLogEntries.slice(0, 2)} layout="cards" />
          </div>
        </Showcase>

        <Showcase title="CommandSnippet" description={t("catalog.snippet.desc")}>
          <div className="grid gap-4">
            <CommandSnippet
              label={t("install.command.label")}
              copyLabel={t("install.copy")}
              notice={t("install.provisional")}
              command={dockerRunCommand({
                image: AGENT_IMAGE_PROVISIONAL,
                backendUrl: "https://example.supabase.co",
                backendKey: "sb_publishable_example",
                token: "0000000000000000000000000000000000000000000000000000000000000000",
              })}
            />
            <CommandSnippet
              label={t("install.env.label", { file: "streamplus.env" })}
              copyLabel={t("install.env.copy")}
              command={envFileContents()}
            />
          </div>
        </Showcase>

        <Showcase title="AlertCard" description={t("catalog.alert.desc")}>
          <div className="grid gap-2">
            <AlertCard
              title={t("alert.event.lossHigh")}
              subject="Piazza Duomo · StreamHub Milano"
              detail={t("alert.detail.loss", { value: "6,2", seconds: "12" })}
              openedAt="10/12, 20:41:07"
              status="open"
              onTake={() => {}}
              onClose={() => {}}
              closeKind="silence"
            />
            <AlertCard
              title={t("alert.event.hubUnreachable")}
              subject="StreamHub Milano"
              openedAt="10/12, 20:12:30"
              status="resolved"
              resolvedAt="10/12, 20:20:02"
              closeReason={t("alert.reason.streamhub_removed")}
            />
            <AlertCard
              title={t("alert.event.liveDropped")}
              subject="Inviata Senato · StreamHub Roma"
              openedAt="10/12, 20:39:52"
              status="open"
              onTake={() => {}}
              pending
            />
            <AlertCard
              title={t("alert.event.commandNoResponse")}
              subject="Studio mobile · StreamHub Milano"
              detail={t("cmd.liveStop")}
              openedAt="10/12, 20:31:10"
              status="taken"
              takenBy="Rita Regia"
              takenAt="10/12, 20:31:48"
              onClose={() => {}}
            />
            <AlertCard
              title={t("alert.event.outputError")}
              subject="SDI 2 · StreamHub Roma"
              openedAt="10/12, 20:20:15"
              status="taken"
              takenBy="Olga Operatrice"
              takenAt="10/12, 20:21:02"
            />
            <AlertCard
              title={t("alert.event.agentOffline")}
              subject="StreamHub Torino"
              detail={t("alert.detail.silent", { seconds: "184" })}
              openedAt="10/12, 20:16:20"
              status="silenced"
              silencedBy="Rita Regia"
              silencedAt="10/12, 20:18:02"
              note="Manutenzione programmata fino alle 21."
            />
            <AlertCard
              title={t("alert.event.unitDisconnected")}
              subject="IN 5 · StreamHub Milano"
              openedAt="10/12, 20:12:00"
              status="resolved"
              resolvedAt="10/12, 20:14:30"
            />
            <AlertCard
              title={t("alert.event.liveDropped")}
              subject="Inviata Senato · StreamHub Roma"
              openedAt="10/12, 19:58:40"
              status="resolved"
              takenBy="Rita Regia"
              takenAt="10/12, 19:59:05"
              resolvedAt="10/12, 20:03:11"
              closedBy="Rita Regia"
              note="Rientrata in studio, diretta chiusa dalla redazione."
            />
          </div>
        </Showcase>

        <Showcase title="AlertNoteSheet" description={t("catalog.alertNote.desc")}>
          <div className="grid gap-4 md:grid-cols-2">
            <AlertNoteSheetBody
              kind="silence"
              subject={`${t("alert.event.unitDisconnected")} · IN 5 · StreamHub Milano`}
              onConfirm={() => {}}
              onCancel={() => {}}
              className="rounded-card border border-line bg-surface"
            />
            <AlertNoteSheetBody
              kind="close"
              subject={`${t("alert.event.liveDropped")} · Inviata Senato · StreamHub Roma`}
              pending
              onConfirm={() => {}}
              onCancel={() => {}}
              className="rounded-card border border-line bg-surface"
            />
          </div>
        </Showcase>

        <Showcase title="CommandButton" description={t("catalog.commandButton.desc")}>
          <div className="grid max-w-100 gap-2">
            <CommandButton label={t("cmd.liveStart")} icon={Play} tone="primary" onPress={() => {}} />
            <CommandButton label={t("cmd.recordHubStart")} icon={Square} onPress={() => {}} />
            <CommandButton label={t("cmd.recordHubStart")} icon={Square} pending onPress={() => {}} />
          </div>
        </Showcase>

        <Showcase title="CommandStatusRow" description={t("catalog.commandStatus.desc")}>
          <ul className="grid max-w-100 gap-1.5">
            <CommandStatusRow label={t("cmd.liveStart")} phase="queued" sentAt={base - 400} />
            <CommandStatusRow label={t("cmd.liveStart")} phase="running" sentAt={base - 900} />
            <CommandStatusRow label={t("cmd.recordHubStart")} phase="done" sentAt={base - 8_000} />
            <CommandStatusRow
              label={t("cmd.liveStop")}
              phase="failed"
              error={t("cmd.error.hubUnreachable")}
              sentAt={base - 20_000}
            />
            <CommandStatusRow label={t("cmd.liveStart")} phase="done_late" error={t("cmd.error.hubTimeout")} sentAt={base - 25_000} />
            <CommandStatusRow label={t("cmd.recordUnitStart")} phase="sent_unverifiable" sentAt={base - 20_000} />
            <CommandStatusRow label={t("cmd.liveStart")} phase="unverified" sentAt={base - 30_000} />
            <CommandStatusRow label={t("cmd.recordUnitStart")} phase="expired" sentAt={base - 40_000} />
            <CommandStatusRow label={t("cmd.liveStart")} phase="rejected" sentAt={base - 60_000} />
          </ul>
        </Showcase>

        <Showcase title="DryRunNotice" description={t("catalog.dryRun.desc")}>
          <div className="grid max-w-100 gap-3">
            <div>
              <DryRunNotice variant="label" />
            </div>
            <DryRunNotice />
            <CommandButton label={t("cmd.liveStart")} icon={Play} tone="primary" disabled onPress={() => {}} />
          </div>
        </Showcase>

        <Showcase title="AgentOfflineNotice" description={t("catalog.agentOffline.desc")}>
          <div className="grid max-w-100 gap-3">
            <AgentOfflineNotice />
            <CommandButton label={t("cmd.liveStart")} icon={Play} tone="primary" disabled onPress={() => {}} />
          </div>
        </Showcase>

        <Showcase title="ParamSlider" description={t("catalog.paramSlider.desc")}>
          <div className="grid max-w-100 gap-4">
            <SliderDemo />
            <ParamSlider
              label={t("cmd.setBitrate")}
              min={500}
              max={8000}
              step={100}
              value={6000}
              format={(value) => t("unit.kbps", { value })}
              pending
              onCommit={() => {}}
            />
          </div>
        </Showcase>

        <Showcase title="LinkChart" description={t("catalog.linkChart.desc")}>
          <div className="grid max-w-100 gap-4">
            <ChartDemo base={base} />
            <LinkChart
              title={t("chart.rtt")}
              metric="rtt"
              series={[]}
              now={base}
              floor={200}
              format={(value) => t("unit.ms", { value })}
            />
          </div>
        </Showcase>

        <Showcase title="VuMeter · canali" description={t("catalog.vuChannels.desc")}>
          <div className="grid max-w-100 gap-4">
            <VuMeter levels={[-20, -9, -3, -48]} />
            <VuMeter levels={[-20, -9]} stale />
          </div>
        </Showcase>

        <Showcase title="SignalBars" description={t("catalog.signal.desc")}>
          <div className="flex flex-wrap gap-x-6 gap-y-3">
            {[5, 4, 3, 2, 1, 0].map((level) => (
              <SignalBars key={level} level={level} showLabel />
            ))}
          </div>
        </Showcase>

        <Showcase title="VuMeter" description={t("catalog.vu.desc")}>
          <div className="grid gap-6">
            <VuMeter left={-60} right={-60} />
            <VuMeter left={-26} right={-31} />
            <VuMeter left={-12} right={-15.5} />
            <VuMeter left={-3.2} right={-5} />
            <VuMeter left={-22} right={-25} stale />
            <div>
              <Caption>{t("catalog.vu.live")}</Caption>
              <VuDemo />
            </div>
          </div>
        </Showcase>

        <Showcase title="HoldToConfirmButton" description={t("catalog.hold.desc")}>
          <HoldDemo />
        </Showcase>

        <Showcase title="ConfirmSheet" description={t("catalog.sheet.desc")}>
          <SheetDemo />
        </Showcase>

        <Showcase title="CommandToast" description={t("catalog.toast.desc")}>
          <ToastDemo />
        </Showcase>

        <Showcase title="FreshnessIndicator" description={t("catalog.fresh.desc")}>
          <FreshnessDemo base={base} />
        </Showcase>
      </div>
    </div>
  );
}
