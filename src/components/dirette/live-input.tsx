import { InputDetail, InputTile } from "@/components/streamplus";
import {
  inputName,
  inputSlot,
  inputStage,
  isLeaving,
  isPreviewFresh,
  readTelemetry,
  recordingState,
} from "@/lib/inputs";
import { useInputPreview, useQualityThresholds, type InputRow } from "@/lib/live-data";

const time = (value: string | null) => (value ? new Date(value).getTime() : null);

function usePreview(input: InputRow, now: number) {
  const fresh = isPreviewFresh(time(input.preview_updated_at), now);
  return useInputPreview(input.org_id, input.id, input.preview_updated_at, fresh);
}

/** One input of the board, wired to its preview image. */
export function LiveInputTile({
  input,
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
      updatedAt={new Date(input.updated_at).getTime()}
      now={now}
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
  hubName,
  now,
  onClose,
}: {
  input: InputRow;
  hubName: string;
  now: number;
  onClose?: (() => void) | undefined;
}) {
  const previewSrc = usePreview(input, now);
  const thresholds = useQualityThresholds(input.org_id);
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
      telemetry={readTelemetry(input.state)}
      thresholds={thresholds}
      product={input.product}
      firmware={input.firmware}
      uid={input.uid}
      missionId={input.mission_id}
      lat={input.lat}
      lon={input.lon}
      updatedAt={new Date(input.updated_at).getTime()}
      now={now}
      onClose={onClose}
    />
  );
}
