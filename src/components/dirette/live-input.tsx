import { useAccess } from "@/components/account/access-context";
import { InputDetail, InputTile, LinkChart } from "@/components/streamplus";
import { parseInputState } from "@/contracts/agent-contract";
import {
  inputName,
  inputSlot,
  inputStage,
  isLeaving,
  isPreviewFresh,
  recordingState,
  type HubLink,
  isAgentOffline,
} from "@/lib/inputs";
import { useI18n } from "@/i18n";
import { isLiveFrameFresh, useLinkSeries, useLivePreview, useWatchSession } from "@/lib/input-live";
import {
  useInputPreview,
  useMyInputs,
  useQualityThresholds,
  type InputRow,
} from "@/lib/live-data";

import { InputAssignees } from "@/components/impostazioni/input-assignees";
import { canAssignInputs } from "@/lib/roles";
import { usePositions } from "@/lib/positions-data";
import { canPlaceUnit } from "@/lib/map";

import { InstallLink, useCanInstallAgent } from "./hub-notices";
import { InputCommands } from "./input-commands";

/** What an input shows when its StreamHub has no known link (it should not happen). */
const NO_LINK: HubLink = { state: "not_installed", dataAt: null, lastSeenAt: null };
const staleReason = (link: HubLink) => (link.state === "ok" ? undefined : link.state);

const time = (value: string | null) => (value ? new Date(value).getTime() : null);

function usePreview(input: InputRow, now: number) {
  const fresh = isPreviewFresh(time(input.preview_updated_at), now);
  return useInputPreview(input.org_id, input.id, input.preview_updated_at, fresh);
}

/** One input of the board, wired to its preview image. */
export function LiveInputTile({
  input,
  link = NO_LINK,
  now,
  mine,
  layout,
  selected,
  onSelect,
  tabIndex,
  onFocus,
  index,
}: {
  input: InputRow;
  /** Link of the input's StreamHub: its last successful poll is the freshness of the input. */
  link: HubLink | undefined;
  now: number;
  mine: boolean;
  layout: "row" | "tile";
  selected: boolean;
  onSelect: () => void;
  tabIndex: number;
  onFocus: () => void;
  index: number;
}) {
  const previewSrc = usePreview(input, now);
  const canInstall = useCanInstallAgent();
  return (
    <InputTile
      name={inputName(input)}
      slot={inputSlot(input.hub_index)}
      stage={inputStage(input)}
      leaving={isLeaving(input)}
      quality={input.quality}
      recording={recordingState(input.recorder_status)}
      previewSrc={previewSrc}
      mine={mine}
      updatedAt={link.dataAt}
      now={now}
      staleReason={staleReason(link)}
      canInstall={canInstall}
      layout={layout}
      selected={selected}
      onSelect={onSelect}
      tabIndex={tabIndex}
      onFocus={onFocus}
      index={index}
    />
  );
}

/** Detail of one input: used as is by the desktop panel and by the phone screen. */
export function LiveInputDetail({
  input,
  link = NO_LINK,
  hubName,
  dryRun = false,
  now,
  onClose,
}: {
  input: InputRow;
  link: HubLink | undefined;
  hubName: string;
  /** The Agent of the input's StreamHub is in test mode. */
  dryRun?: boolean | undefined;
  now: number;
  onClose?: (() => void) | undefined;
}) {
  const { t, localeTag } = useI18n();
  const { current, userId } = useAccess();
  const thumbnail = usePreview(input, now);
  const thresholds = useQualityThresholds(input.org_id);
  const positions = usePositions(input.org_id);
  const candidate = positions.data?.find((p) => p.input_id === input.id);
  const position = canPlaceUnit(input, candidate, now) ? candidate : undefined;
  const canInstall = useCanInstallAgent();
  const mine = useMyInputs(input.org_id, userId);
  const state = parseInputState(input.state);
  const stage = inputStage(input);
  const recording = recordingState(input.recorder_status);

  // Somebody is watching: the Agent sends the live preview only while this session is open.
  useWatchSession(input.id, userId);
  const frame = useLivePreview(input.id);
  const live = frame !== null && isLiveFrameFresh(frame.receivedAt, now);
  const { series } = useLinkSeries(input.id, now);
  const stale = link.state !== "ok";
  const number = (value: number) => new Intl.NumberFormat(localeTag).format(value);
  const chartNow = Math.floor(now / 5_000) * 5_000 + 5_000;

  return (
    <InputDetail
      name={inputName(input)}
      slot={inputSlot(input.hub_index)}
      hubName={hubName}
      stage={stage}
      leaving={isLeaving(input)}
      quality={input.quality}
      recording={recording}
      previewSrc={live ? frame.src : thumbnail}
      previewLive={live}
      audioLevels={live ? frame.audioLevels : stage === "free" ? undefined : []}
      message={input.message}
      state={state}
      commands={
        <>
          <InputCommands
            input={input}
            stage={stage}
            recording={recording}
            liveInfo={state.liveInfo}
            role={current?.role}
            assigned={mine.has(input.id)}
            dryRun={dryRun}
            agentOffline={isAgentOffline(link.lastSeenAt, now)}
            now={now}
          />
          {canAssignInputs(current?.role) ? (
            <section className="grid gap-2 border-t border-line pt-4" data-assignees>
              <h3 className="text-xs font-semibold tracking-wide text-text-muted uppercase">
                {t("assign.title")}
              </h3>
              <InputAssignees
                orgId={input.org_id}
                inputId={input.id}
                inputLabel={inputName(input)}
              />
            </section>
          ) : null}
        </>
      }
      chart={
        <div className="grid gap-4">
          <LinkChart
            title={t("chart.rtt")}
            metric="rtt"
            series={series}
            now={chartNow}
            floor={200}
            format={(value) => t("unit.ms", { value: number(value) })}
            stale={stale}
          />
          <LinkChart
            title={t("chart.loss")}
            metric="loss"
            series={series}
            now={chartNow}
            floor={5}
            format={(value) => `${number(value)}%`}
            stale={stale}
          />
        </div>
      }
      thresholds={thresholds}
      product={input.product}
      firmware={input.firmware}
      uid={input.uid}
      missionId={input.mission_id}
      lat={position?.lat}
      lon={position?.lon}
      updatedAt={link.dataAt}
      now={now}
      staleReason={staleReason(link)}
      canInstall={canInstall}
      installAction={canInstall ? <InstallLink hubId={input.streamhub_id} /> : undefined}
      onClose={onClose}
    />
  );
}
