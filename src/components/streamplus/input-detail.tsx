import { CircleCheck, CircleDashed, OctagonAlert, Radio, TriangleAlert, X } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { useI18n, type MessageKey } from "@/i18n";
import {
  activeLinkCount,
  totalRxBitrate,
  videoFormatLabel,
  type AudioLevel,
  type InputStateJson,
} from "@/contracts/agent-contract";
import { formatBitrate } from "@/lib/format";
import { isStale } from "@/lib/freshness";
import type { InputStage, RecordingState, StaleReason } from "@/lib/inputs";
import { linkHealth, linkQuality, type Quality, type QualityThresholds } from "@/lib/quality";
import { cn } from "@/lib/utils";

import { FreshnessIndicator } from "./freshness-indicator";
import { InputPreview } from "./input-preview";
import { InputStageBadge } from "./input-stage-badge";
import { QualityLight } from "./quality-light";
import { StaleNote } from "./stale-note";
import { VuMeter } from "./vu-meter";

export interface InputDetailProps {
  name: string;
  slot: string;
  hubName: string;
  stage: InputStage;
  leaving?: boolean | undefined;
  quality: Quality | null;
  recording: RecordingState;
  previewSrc: string | null;
  /** The preview is the live feed of the detail, not the periodic thumbnail. */
  previewLive?: boolean | undefined;
  /** Audio level of each channel from the live preview; omit to hide the meters. */
  audioLevels?: readonly AudioLevel[] | undefined;
  /** Charts of the links over the last minutes. */
  chart?: ReactNode;
  message?: string | null | undefined;
  /** `inputs.state`, in the shape of the Agent contract. */
  state: InputStateJson;
  thresholds: QualityThresholds;
  product?: string | null | undefined;
  firmware?: string | null | undefined;
  uid?: string | null | undefined;
  missionId?: string | null | undefined;
  lat?: number | null | undefined;
  lon?: number | null | undefined;
  /** Time of the last successful poll of the input's StreamHub; null when there never was one. */
  updatedAt: number | null;
  now: number;
  /** Why the data is old. */
  staleReason?: StaleReason | undefined;
  /** The signed-in person may install the Agent (owner, admin). */
  canInstall?: boolean | undefined;
  /** Link to the install procedure, shown to owner and admin while the Agent is not installed. */
  installAction?: ReactNode;
  /** Controls of the live; left empty until they are built. */
  commands?: ReactNode;
  /** Shows a close button (right-hand panel on desktop). */
  onClose?: (() => void) | undefined;
  className?: string | undefined;
}

const linkView: Record<Quality, { icon: LucideIcon; label: MessageKey; tone: string }> = {
  good: { icon: CircleCheck, label: "link.good", tone: "text-ready" },
  warn: { icon: TriangleAlert, label: "link.warn", tone: "text-warn" },
  bad: { icon: OctagonAlert, label: "link.bad", tone: "text-error" },
};

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="grid gap-2 border-t border-line pt-4">
      <h3 className="text-xs font-semibold tracking-wide text-text-muted uppercase">{title}</h3>
      {children}
    </section>
  );
}

function Fact({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-3 text-sm">
      <dt className="text-text-muted">{label}</dt>
      <dd className="min-w-0 text-right font-medium break-words tabular-nums">{value}</dd>
    </div>
  );
}

/**
 * Detail of one input: the same component fills the right-hand panel on desktop and the detail
 * screen on the phone. It only shows data: commands and charts arrive through slots.
 */
export function InputDetail({
  name,
  slot,
  hubName,
  stage,
  leaving,
  quality,
  recording,
  previewSrc,
  previewLive = false,
  audioLevels,
  chart,
  message,
  state,
  thresholds,
  product,
  firmware,
  uid,
  missionId,
  lat,
  lon,
  updatedAt,
  now,
  staleReason = "agent_unreachable",
  canInstall,
  installAction,
  commands,
  onClose,
  className,
}: InputDetailProps) {
  const { t, localeTag } = useI18n();
  const stale = updatedAt === null || isStale(updatedAt, now);
  const { liveInfo, links, agent } = state;
  const activeLinks = activeLinkCount(links);
  const video = videoFormatLabel(liveInfo);
  const number = (value: number, digits: number) =>
    new Intl.NumberFormat(localeTag, {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(value);
  const dash = "—";
  const connected = stage === "live" || stage === "connected";

  return (
    <div data-stale={stale} className={cn("grid content-start gap-4", className)}>
      <header className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
        <div className="min-w-0">
          <h2 className={cn("text-lg font-semibold break-words", stale && "text-text-muted")}>
            {name}
          </h2>
          <p className="truncate text-sm text-text-muted">
            {slot} · {hubName}
          </p>
        </div>
        {onClose ? (
          <button
            type="button"
            onClick={onClose}
            aria-label={t("detail.close")}
            className="focus-ring inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-button border border-line-strong text-text"
          >
            <X aria-hidden="true" className="size-5" />
          </button>
        ) : null}
      </header>

      <div className="grid gap-2">
        <InputPreview src={previewSrc} name={name} stage={stage} leaving={leaving} stale={stale} />
        {previewLive ? (
          <p className="inline-flex items-center gap-1.5 text-xs font-medium text-text-muted">
            <Radio aria-hidden="true" className="size-3.5 shrink-0 text-info" />
            {t("preview.live")}
          </p>
        ) : null}
        {audioLevels === undefined ? null : audioLevels.length > 0 ? (
          <VuMeter levels={audioLevels.map((level) => level.peak)} stale={stale} />
        ) : (
          <p className="text-xs text-text-muted">{t("detail.audio.none")}</p>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <InputStageBadge stage={stage} leaving={leaving} stale={stale} />
        <QualityLight quality={quality} stale={stale} />
      </div>

      {updatedAt === null || stale ? (
        <StaleNote
          reason={staleReason}
          updatedAt={updatedAt}
          canInstall={canInstall}
          action={staleReason === "not_installed" ? installAction : undefined}
          size="sm"
          className="rounded-button border border-line bg-bg p-3"
        />
      ) : (
        <FreshnessIndicator updatedAt={updatedAt} now={now} />
      )}

      {message ? (
        <p
          className={cn(
            "flex items-start gap-2 text-sm font-medium",
            stale ? "text-text-muted" : "text-error",
          )}
        >
          <OctagonAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span className="min-w-0 break-words">{message}</span>
        </p>
      ) : null}

      {commands ? <Section title={t("detail.commands")}>{commands}</Section> : null}

      <Section title={t("detail.stream")}>
        <dl className="grid gap-1.5">
          <Fact
            label={t("detail.bitrate")}
            value={
              connected && links.length > 0
                ? formatBitrate(totalRxBitrate(links), localeTag)
                : dash
            }
          />
          <Fact
            label={t("detail.latency")}
            value={
              liveInfo?.delay !== undefined
                ? t("input.latency", { ms: number(liveInfo.delay, 0) })
                : dash
            }
          />
          <Fact
            label={t("detail.residualLoss")}
            value={
              connected && agent.residual_loss_pct !== null
                ? `${number(agent.residual_loss_pct, 2)}%`
                : dash
            }
          />
          <Fact
            label={t("detail.links")}
            value={
              !connected || links.length === 0
                ? dash
                : agent.links_at_start
                  ? t("detail.links.ofStart", { active: activeLinks, start: agent.links_at_start })
                  : String(activeLinks)
            }
          />
          <Fact label={t("detail.video")} value={video ?? dash} />
          <Fact
            label={t("detail.recording")}
            value={t(
              recording === "on"
                ? "recording.on"
                : recording === "error"
                  ? "recording.error"
                  : "recording.off",
            )}
          />
        </dl>
      </Section>

      {liveInfo ? (
        <Section title={t("detail.liveParams")}>
          <dl className="grid gap-1.5">
            <Fact label={t("detail.bitrateMode")} value={liveInfo.videoBitrateMode ?? dash} />
            <Fact
              label={t("detail.cappedBitrate")}
              value={
                liveInfo.videoCappedBitrate !== undefined
                  ? formatBitrate(liveInfo.videoCappedBitrate, localeTag)
                  : dash
              }
            />
            <Fact
              label={t("detail.bitrateRange")}
              value={
                liveInfo.videoMinBitrate !== undefined && liveInfo.videoMaxBitrate !== undefined
                  ? t("detail.range", {
                      min: formatBitrate(liveInfo.videoMinBitrate, localeTag),
                      max: formatBitrate(liveInfo.videoMaxBitrate, localeTag),
                    })
                  : dash
              }
            />
            <Fact
              label={t("detail.latencyRange")}
              value={
                liveInfo.liveMinLatency !== undefined && liveInfo.liveMaxLatency !== undefined
                  ? t("detail.range", {
                      min: t("input.latency", { ms: number(liveInfo.liveMinLatency, 0) }),
                      max: t("input.latency", { ms: number(liveInfo.liveMaxLatency, 0) }),
                    })
                  : dash
              }
            />
            <Fact label={t("detail.videoInput")} value={liveInfo.videoInput ?? dash} />
            <Fact label={t("detail.audioMode")} value={liveInfo.audioChannelMode ?? dash} />
            <Fact label={t("detail.profile")} value={liveInfo.liveProfileID ?? dash} />
          </dl>
        </Section>
      ) : null}

      {chart ? <Section title={t("detail.chart")}>{chart}</Section> : null}

      {links.length > 0 ? (
        <Section title={t("detail.linkList")}>
          <ul className="grid gap-2">
            {links.map((link) => {
              const grade = linkQuality(linkHealth(link), thresholds);
              const view = grade ? linkView[grade] : null;
              const Icon = view?.icon ?? CircleDashed;
              return (
                <li
                  key={link.name}
                  className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 rounded-button border border-line bg-bg px-3 py-2"
                >
                  <span className="min-w-0 truncate text-sm font-semibold">{link.name}</span>
                  <span
                    className={cn(
                      "inline-flex items-center gap-1.5 text-xs font-semibold",
                      !view || stale ? "text-text-muted" : view.tone,
                    )}
                  >
                    <Icon aria-hidden="true" className="size-3.5 shrink-0" />
                    {t(view?.label ?? "link.off")}
                  </span>
                  {grade ? (
                    <span className="col-span-2 flex flex-wrap gap-x-3 text-xs tabular-nums text-text-muted">
                      <span>{formatBitrate(link.rx_bitrate, localeTag)}</span>
                      <span>{t("detail.rtt", { ms: number(link.rtt, 0) })}</span>
                      <span>{t("detail.loss", { value: number(link.rx_percent_lost, 0) })}</span>
                    </span>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </Section>
      ) : null}

      <Section title={t("detail.device")}>
        <dl className="grid gap-1.5">
          <Fact label={t("detail.product")} value={product || dash} />
          <Fact label={t("detail.firmware")} value={firmware || dash} />
          <Fact label={t("detail.uid")} value={uid || dash} />
          <Fact label={t("detail.mission")} value={missionId || dash} />
          <Fact
            label={t("detail.position")}
            value={
              typeof lat === "number" && typeof lon === "number"
                ? `${lat.toFixed(5)}, ${lon.toFixed(5)}`
                : dash
            }
          />
        </dl>
      </Section>
    </div>
  );
}
