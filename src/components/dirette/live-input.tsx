import { InputDetail, InputTile } from "@/components/streamplus";
import { parseInputState } from "@/contracts/agent-contract";
import {
  inputName,
  inputSlot,
  inputStage,
  isLeaving,
  isPreviewFresh,
  recordingState,
  type HubLink,
} from "@/lib/inputs";
import { useInputPreview, useQualityThresholds, type InputRow } from "@/lib/live-data";

import { InstallLink, useCanInstallAgent } from "./hub-notices";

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
  now,
  onClose,
}: {
  input: InputRow;
  link: HubLink | undefined;
  hubName: string;
  now: number;
  onClose?: (() => void) | undefined;
}) {
  const previewSrc = usePreview(input, now);
  const thresholds = useQualityThresholds(input.org_id);
  const canInstall = useCanInstallAgent();
  return (
    <InputDetail
      name={inputName(input)}
      slot={inputSlot(input.hub_index)}
      hubName={hubName}
      stage={inputStage(input)}
      leaving={isLeaving(input)}
      quality={input.quality}
      recording={recordingState(input.recorder_status)}
      previewSrc={previewSrc}
      message={input.message}
      state={parseInputState(input.state)}
      thresholds={thresholds}
      product={input.product}
      firmware={input.firmware}
      uid={input.uid}
      missionId={input.mission_id}
      lat={input.lat}
      lon={input.lon}
      updatedAt={link.dataAt}
      now={now}
      staleReason={staleReason(link)}
      canInstall={canInstall}
      installAction={canInstall ? <InstallLink hubId={input.streamhub_id} /> : undefined}
      onClose={onClose}
    />
  );
}
