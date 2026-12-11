import { Circle, HardDrive, Play, Square } from "lucide-react";
import { toast } from "sonner";

import {
  CommandButton,
  CommandStatusRow,
  AgentOfflineNotice,
  DryRunNotice,
  HoldToConfirmButton,
  ParamSlider,
} from "@/components/streamplus";
import { COMMAND, type LiveInfo } from "@/contracts/agent-contract";
import { useI18n } from "@/i18n";
import { commandErrorKey, commandLabelKey, commandValue } from "@/lib/command-text";
import {
  canSendCommand,
  commandPhase,
  inputControls,
  pendingGroups,
  type CommandGroup,
} from "@/lib/commands";
import { errorKey } from "@/lib/errors";
import { useInputCommands, type CommandRow } from "@/lib/input-live";
import type { InputStage, RecordingState } from "@/lib/inputs";
import type { OrgRole } from "@/lib/roles";

/**
 * Commands of one input. Each one is a row in `commands`; its state is shown as it changes, and
 * nothing about the live is anticipated: buttons follow the real data only. Controls the role
 * does not allow are not rendered (the database refuses them anyway).
 */
export function InputCommands({
  input,
  stage,
  recording,
  liveInfo,
  role,
  assigned,
  dryRun = false,
  agentOffline = false,
  now,
}: {
  input: { id: string; org_id: string; streamhub_id: string };
  stage: InputStage;
  recording: RecordingState;
  liveInfo: LiveInfo | null;
  role: OrgRole | undefined;
  /** The input is assigned to the signed-in person. */
  assigned: boolean;
  /** The Agent of the StreamHub is in test mode: controls stay visible, switched off. */
  dryRun?: boolean | undefined;
  /** The Agent of the StreamHub is not reporting: controls stay visible, switched off. */
  agentOffline?: boolean | undefined;
  now: number;
}) {
  const { t, localeTag } = useI18n();
  const { commands, send } = useInputCommands(input);
  const controls = inputControls({ stage, recording, liveInfo });
  const may = (type: string) => canSendCommand(role, type, assigned);
  const pending = pendingGroups(commands, now);
  const sending = send.isPending ? send.variables?.type : undefined;
  const busy = (group: CommandGroup, ...types: string[]) =>
    pending.has(group) || (sending !== undefined && types.includes(sending));

  const commandsOff = dryRun || agentOffline;

  const fire = (type: string, value?: number) =>
    send.mutate(value === undefined ? { type } : { type, params: { value } }, {
      onError: (error) => toast.error(t(errorKey(error))),
    });

  const number = (value: number) => new Intl.NumberFormat(localeTag).format(value);
  const ms = (value: number) => t("unit.ms", { value: number(value) });
  const kbps = (value: number) => t("unit.kbps", { value: number(value) });

  const errorText = (error: string | null | undefined) => {
    const key = commandErrorKey(error);
    return key ? t(key) : null;
  };
  const labelOf = (command: CommandRow) => {
    const value = commandValue(command.params);
    if (command.type === COMMAND.liveSetLatency) {
      return value === null ? t("cmd.setLatency") : t("cmd.setLatency.value", { value: ms(value) });
    }
    if (command.type === COMMAND.liveSetBitrate) {
      return value === null ? t("cmd.setBitrate") : t("cmd.setBitrate.value", { value: kbps(value) });
    }
    const key = commandLabelKey(command.type);
    return key ? t(key) : command.type;
  };

  const liveBusy = busy("live", COMMAND.liveStart, COMMAND.liveStop);
  const hubBusy = busy("hubRecord", COMMAND.recordHubStart, COMMAND.recordHubStop);
  const unitBusy = busy("unitRecord", COMMAND.recordUnitStart, COMMAND.recordUnitStop);

  const showStart = controls.liveStart && may(COMMAND.liveStart);
  const showStop = controls.liveStop && may(COMMAND.liveStop);
  const hubType =
    controls.hubRecord === "stop" ? COMMAND.recordHubStop : COMMAND.recordHubStart;
  const showHub = controls.hubRecord !== null && may(hubType);
  const showUnit = controls.unitRecord && may(COMMAND.recordUnitStart);
  const showLatency = controls.latency !== null && may(COMMAND.liveSetLatency);
  const showBitrate = controls.bitrate !== null && may(COMMAND.liveSetBitrate);
  const anyControl = showStart || showStop || showHub || showUnit || showLatency || showBitrate;
  const allowedAtAll = may(COMMAND.liveStart) || may(COMMAND.recordUnitStart);

  return (
    <div className="grid gap-3" data-commands>
      {agentOffline && anyControl ? (
        <AgentOfflineNotice />
      ) : dryRun && anyControl ? (
        <DryRunNotice />
      ) : null}
      {!anyControl ? (
        <p className="text-sm text-text-muted">
          {t(allowedAtAll ? "cmd.notConnected" : "cmd.none")}
        </p>
      ) : null}

      {showStart ? (
        <CommandButton
          label={t("cmd.liveStart")}
          icon={Play}
          tone="primary"
          pending={liveBusy}
          disabled={commandsOff}
          onPress={() => fire(COMMAND.liveStart)}
        />
      ) : null}
      {showStop ? (
        <HoldToConfirmButton
          label={t("cmd.liveStop")}
          tone="onair"
          icon={Square}
          pending={liveBusy}
          disabled={commandsOff}
          onConfirm={() => fire(COMMAND.liveStop)}
          className="w-full"
        />
      ) : null}

      {showHub ? (
        <CommandButton
          label={t(controls.hubRecord === "stop" ? "cmd.recordHubStop" : "cmd.recordHubStart")}
          icon={controls.hubRecord === "stop" ? Square : Circle}
          pending={hubBusy}
          disabled={commandsOff}
          onPress={() => fire(hubType)}
        />
      ) : null}

      {showUnit ? (
        <div className="grid gap-1.5">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
            <CommandButton
              label={t("cmd.recordUnitStart")}
              icon={HardDrive}
              pending={unitBusy}
              disabled={commandsOff}
              onPress={() => fire(COMMAND.recordUnitStart)}
            />
            <CommandButton
              label={t("cmd.recordUnitStop")}
              icon={Square}
              pending={unitBusy}
              disabled={commandsOff}
              onPress={() => fire(COMMAND.recordUnitStop)}
            />
          </div>
          <p className="text-xs text-text-muted">{t("cmd.unitRecord.note")}</p>
        </div>
      ) : null}

      {showLatency && controls.latency ? (
        <ParamSlider
          label={t("cmd.setLatency")}
          min={controls.latency.min}
          max={controls.latency.max}
          step={50}
          value={controls.latency.value}
          format={ms}
          pending={busy("latency", COMMAND.liveSetLatency)}
          disabled={commandsOff}
          onCommit={(value) => fire(COMMAND.liveSetLatency, value)}
        />
      ) : null}
      {showBitrate && controls.bitrate ? (
        <ParamSlider
          label={t("cmd.setBitrate")}
          min={controls.bitrate.min}
          max={controls.bitrate.max}
          step={100}
          value={controls.bitrate.value}
          format={kbps}
          pending={busy("bitrate", COMMAND.liveSetBitrate)}
          disabled={commandsOff}
          onCommit={(value) => fire(COMMAND.liveSetBitrate, value)}
        />
      ) : null}
      {showLatency || showBitrate ? (
        <p className="text-xs text-text-muted">{t("slider.release")}</p>
      ) : null}

      {commands.length > 0 ? (
        <div className="grid gap-1.5">
          <h4 className="text-xs font-semibold text-text-muted">{t("cmd.log")}</h4>
          <ul role="log" aria-live="polite" className="grid gap-1.5">
            {commands.map((command) => (
              <CommandStatusRow
                key={command.id}
                label={labelOf(command)}
                phase={commandPhase(command, now)}
                error={errorText(command.error)}
                sentAt={new Date(command.created_at).getTime()}
              />
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
