import { getRouteApi } from "@tanstack/react-router";
import { ArrowRightLeft, Lock, SlidersHorizontal } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { useAccess } from "@/components/account/access-context";
import { FormError } from "@/components/account/fields";
import { HubNotices, InstallLink, useCanInstallAgent, useHubLinks } from "@/components/dirette/hub-notices";
import {
  CommandStatusRow,
  ConfirmSheet,
  AgentOfflineNotice,
  DryRunNotice,
  InputPreview,
  RoutingMatrix,
  StaleNote,
  type MatrixOutput,
  type MatrixRow,
} from "@/components/streamplus";
import { parseRouteParams } from "@/contracts/agent-contract";
import { useI18n } from "@/i18n";
import { commandErrorKey } from "@/lib/command-text";
import { commandPhase, hubDryRun } from "@/lib/commands";
import { errorKey } from "@/lib/errors";
import { useNow } from "@/lib/freshness";
import {
  inputName,
  inputSlot,
  inputStage,
  isLeaving,
  isPreviewFresh,
  isAgentOffline,
} from "@/lib/inputs";
import { useInputPreview, useLiveBoard, type InputRow } from "@/lib/live-data";
import { canDirect } from "@/lib/roles";
import {
  groupOutputs,
  isOutputKind,
  outputName,
  outputState,
  pendingRoutes,
  routableInputs,
  routeCell,
  routeCommandType,
  type OutputKind,
} from "@/lib/routing";
import { useLiveOutputs, useRouteCommands, type OutputRow } from "@/lib/routing-live";
import { DESKTOP_QUERY, useMediaQuery } from "@/lib/use-media-query";
import { cn } from "@/lib/utils";

const route = getRouteApi("/_authenticated/regia");

const chipClass =
  "focus-ring inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-2 rounded-full border px-4 text-sm font-semibold";
const chipState = (active: boolean) =>
  active ? "border-info bg-surface-raised text-text" : "border-line bg-surface text-text-muted";

export function RegiaPage() {
  const { t } = useI18n();
  const { current } = useAccess();
  if (!current) return <FormError>{t("err.generic")}</FormError>;
  // The section is for owner, admin and regia. The database refuses route commands from the
  // other roles anyway.
  if (!canDirect(current.role)) {
    return (
      <div className="mx-auto grid max-w-3xl gap-6">
        <h1 className="text-xl font-semibold">{t("nav.control")}</h1>
        <div className="flex flex-col items-center gap-3 rounded-card border border-line bg-surface px-4 py-12 text-center">
          <Lock aria-hidden="true" className="size-8 text-offline" />
          <p className="text-sm text-text-muted">{t("regia.restricted")}</p>
        </div>
      </div>
    );
  }
  return <Matrix orgId={current.orgId} />;
}

function RowThumb({ input, now, stale }: { input: InputRow; now: number; stale: boolean }) {
  const at = input.preview_updated_at ? new Date(input.preview_updated_at).getTime() : null;
  const src = useInputPreview(input.org_id, input.id, input.preview_updated_at, isPreviewFresh(at, now));
  return (
    <InputPreview
      src={src}
      name={inputName(input)}
      stage={inputStage(input)}
      leaving={isLeaving(input)}
      stale={stale}
    />
  );
}

function Matrix({ orgId }: { orgId: string }) {
  const { t } = useI18n();
  const search = route.useSearch();
  const navigate = route.useNavigate();
  const now = useNow();
  const desktop = useMediaQuery(DESKTOP_QUERY);
  const canInstall = useCanInstallAgent();
  const { board, agents } = useLiveBoard(orgId);
  const outputsQuery = useLiveOutputs(orgId);
  const { commands, send } = useRouteCommands(orgId);
  const [pick, setPick] = useState<{ inputId: string; outputId: string } | null>(null);

  const hubs = useMemo(() => board.data?.hubs ?? [], [board.data]);
  const inputs = useMemo(() => board.data?.inputs ?? [], [board.data]);
  const outputs = useMemo(() => outputsQuery.data ?? [], [outputsQuery.data]);
  const links = useHubLinks(hubs, agents.data, now);
  const inputsById = useMemo(() => new Map(inputs.map((input) => [input.id, input])), [inputs]);
  const outputsById = useMemo(() => new Map(outputs.map((output) => [output.id, output])), [outputs]);
  const pending = useMemo(() => pendingRoutes(commands, now), [commands, now]);

  const kinds = useMemo(() => groupOutputs(outputs).map((group) => group.kind), [outputs]);
  // Below 1024 px one kind of output at a time; from 1024 px SDI, NDI and IP together.
  const phoneKind: OutputKind | undefined = isOutputKind(search.tipo) && kinds.includes(search.tipo)
    ? search.tipo
    : kinds[0];

  const sourceName = (output: OutputRow) => {
    const source = output.input_id ? inputsById.get(output.input_id) : undefined;
    return source ? inputName(source) : null;
  };
  const toMatrixOutput = (output: OutputRow): MatrixOutput => ({
    id: output.id,
    kind: output.kind,
    name: outputName(output),
    locked: output.lockstate,
    state: outputState(output),
    sourceName: sourceName(output),
  });

  const sections = hubs
    .map((hub) => {
      const hubOutputs = outputs.filter((output) => output.streamhub_id === hub.id);
      const rows: MatrixRow[] = routableInputs(
        inputs.filter((input) => input.streamhub_id === hub.id),
      ).map((input) => ({
        id: input.id,
        name: inputName(input),
        slot: inputSlot(input.hub_index),
        stage: inputStage(input),
      }));
      const groups = groupOutputs(hubOutputs)
        .filter((group) => desktop || group.kind === phoneKind)
        .map((group) => ({ kind: group.kind, outputs: group.outputs.map(toMatrixOutput) }));
      return {
        hub,
        rows,
        groups,
        hasOutputs: hubOutputs.length > 0,
        link: links.get(hub.id),
        dryRun: hubDryRun(agents.data ?? [], hub.id),
      };
    })
    .filter((section) => section.hasOutputs);

  const pickedInput = pick ? inputsById.get(pick.inputId) : undefined;
  const pickedOutput = pick ? outputsById.get(pick.outputId) : undefined;
  const pickedType = pickedOutput ? routeCommandType(pickedOutput.kind) : null;
  const replaced = pickedOutput && pickedOutput.input_id !== pick?.inputId ? sourceName(pickedOutput) : null;
  const pickedStale = pickedOutput ? links.get(pickedOutput.streamhub_id)?.state !== "ok" : false;

  const confirm = () => {
    if (!pickedInput || !pickedOutput || !pickedType) return;
    send.mutate(
      {
        type: pickedType,
        streamhubId: pickedOutput.streamhub_id,
        inputId: pickedInput.id,
        outputId: pickedOutput.id,
      },
      {
        onError: (error) => toast.error(t(errorKey(error))),
        onSettled: () => setPick(null),
      },
    );
  };

  const commandLabel = (command: (typeof commands)[number]) => {
    const input = command.input_id ? inputsById.get(command.input_id) : undefined;
    const params = parseRouteParams(command.params);
    const output = params ? outputsById.get(params.output_id) : undefined;
    return t("regia.log.route", {
      input: input ? inputName(input) : t("regia.log.unknownInput"),
      output: output ? outputName(output) : t("regia.log.unknownOutput"),
    });
  };

  const errorText = (error: string | null) => {
    const key = commandErrorKey(error);
    return key ? t(key) : null;
  };

  const loading = board.isPending || outputsQuery.isPending;
  const failure = board.error ?? outputsQuery.error;

  return (
    <div className="grid grid-cols-1 gap-4">
      <HubNotices hubs={hubs} links={links} now={now} />

      <div className="grid gap-1">
        <h1 className="text-xl font-semibold">{t("nav.control")}</h1>
        <p className="text-sm text-text-muted">{t("regia.intro")}</p>
      </div>

      {!desktop && kinds.length > 1 ? (
        <div role="group" aria-label={t("regia.kind")} className="flex flex-wrap gap-2">
          {kinds.map((kind) => (
            <button
              key={kind}
              type="button"
              aria-pressed={phoneKind === kind}
              onClick={() => void navigate({ to: ".", replace: true, search: { tipo: kind } })}
              className={cn(chipClass, chipState(phoneKind === kind))}
            >
              {kind.toUpperCase()}
            </button>
          ))}
        </div>
      ) : null}

      {loading ? (
        <p className="text-sm text-text-muted">{t("common.loading")}</p>
      ) : failure ? (
        <FormError>{t(errorKey(failure))}</FormError>
      ) : sections.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-card border border-line bg-surface px-4 py-12 text-center">
          <SlidersHorizontal aria-hidden="true" className="size-8 text-offline" />
          <p className="text-sm text-text-muted">{t("regia.empty.outputs")}</p>
        </div>
      ) : (
        sections.map(({ hub, rows, groups, link, dryRun }) => {
          const stale = link?.state !== "ok";
          const agentOffline = isAgentOffline(link?.lastSeenAt ?? null, now);
          return (
            <section key={hub.id} aria-label={hub.name} className="grid gap-2" data-hub={hub.id}>
              {sections.length > 1 || stale || dryRun ? (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  <h2 className="text-base font-semibold">{hub.name}</h2>
                  {link && link.state !== "ok" ? (
                    <StaleNote
                      reason={link.state}
                      updatedAt={link.dataAt}
                      canInstall={canInstall}
                      action={
                        canInstall && link.state === "not_installed" ? (
                          <InstallLink hubId={hub.id} />
                        ) : undefined
                      }
                      size="sm"
                    />
                  ) : null}
                </div>
              ) : null}
              {agentOffline ? (
                <AgentOfflineNotice className="max-w-xl" />
              ) : dryRun ? (
                <DryRunNotice className="max-w-xl" />
              ) : null}
              <RoutingMatrix
                caption={t("regia.caption", { hub: hub.name })}
                rows={rows}
                groups={groups}
                stale={stale}
                commandsOff={dryRun || agentOffline}
                cell={(row, output) => {
                  const real = outputsById.get(output.id);
                  return real ? routeCell(real, row.id, pending) : "readonly";
                }}
                onPick={(row, output) => setPick({ inputId: row.id, outputId: output.id })}
                thumbnail={(row) => {
                  const input = inputsById.get(row.id);
                  return input ? <RowThumb input={input} now={now} stale={stale} /> : null;
                }}
              />
            </section>
          );
        })
      )}

      {commands.length > 0 ? (
        <div className="grid max-w-xl gap-1.5">
          <h2 className="text-xs font-semibold text-text-muted">{t("cmd.log")}</h2>
          <ul role="log" aria-live="polite" className="grid gap-1.5">
            {commands.map((command) => (
              <CommandStatusRow
                key={command.id}
                label={commandLabel(command)}
                phase={commandPhase(command, now)}
                error={errorText(command.error)}
                sentAt={new Date(command.created_at).getTime()}
              />
            ))}
          </ul>
        </div>
      ) : null}

      <ConfirmSheet
        open={pickedInput !== undefined && pickedOutput !== undefined}
        onOpenChange={(open) => {
          if (!open) setPick(null);
        }}
        title={t("regia.confirm.title", {
          input: pickedInput ? inputName(pickedInput) : "",
          output: pickedOutput ? outputName(pickedOutput) : "",
        })}
        description={[
          replaced ? t("regia.confirm.replaces", { current: replaced }) : t("regia.confirm.free"),
          pickedStale ? t("regia.confirm.stale") : "",
        ]
          .filter(Boolean)
          .join(" ")}
        details={[
          { label: t("regia.confirm.input"), value: pickedInput ? inputName(pickedInput) : "" },
          {
            label: t("regia.confirm.output"),
            value: pickedOutput
              ? `${outputName(pickedOutput)} · ${pickedOutput.kind.toUpperCase()}`
              : "",
          },
        ]}
        confirmLabel={t("regia.confirm.send")}
        icon={ArrowRightLeft}
        pending={send.isPending}
        onConfirm={confirm}
      />
    </div>
  );
}
