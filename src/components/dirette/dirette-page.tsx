import { getRouteApi } from "@tanstack/react-router";
import { FilterX, Radio, UserCheck } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent } from "react";

import { useAccess } from "@/components/account/access-context";
import { FormError } from "@/components/account/fields";
import { DetailPanel } from "@/components/shell/detail-panel";
import { AgentBanner } from "@/components/streamplus";
import { useI18n, type MessageKey } from "@/i18n";
import { errorKey } from "@/lib/errors";
import { useNow } from "@/lib/freshness";
import {
  DEFAULT_GRID_SIZE,
  filterInputs,
  GRID_SIZES,
  inputStage,
  isAgentUnreachable,
  isInputStage,
  moveInGrid,
  sortInputs,
  STAGE_ORDER,
  type GridSize,
  type InputStage,
} from "@/lib/inputs";
import { useLiveBoard, useMyInputs } from "@/lib/live-data";
import { DESKTOP_QUERY, useMediaQuery } from "@/lib/use-media-query";
import { cn } from "@/lib/utils";

import { LiveInputDetail, LiveInputTile } from "./live-input";

const route = getRouteApi("/_authenticated/dirette");
const GRID_STORAGE_KEY = "streamplus.grid";
const GRID_KEYS = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"];

const stageLabel: Record<InputStage, MessageKey> = {
  live: "live.filter.stage.live",
  connected: "live.filter.stage.connected",
  connecting: "live.filter.stage.connecting",
  free: "live.filter.stage.free",
};
const gridClass: Record<GridSize, string> = {
  2: "grid-cols-2",
  3: "grid-cols-3",
  4: "grid-cols-4",
};

const chipClass =
  "focus-ring inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-2 rounded-full border px-4 text-sm font-semibold";
const chipState = (active: boolean) =>
  active ? "border-info bg-surface-raised text-text" : "border-line bg-surface text-text-muted";

function readGridSize(): GridSize {
  try {
    const stored = Number(window.localStorage.getItem(GRID_STORAGE_KEY));
    return GRID_SIZES.find((size) => size === stored) ?? DEFAULT_GRID_SIZE;
  } catch {
    return DEFAULT_GRID_SIZE;
  }
}

export function DirettePage() {
  const { t } = useI18n();
  const { current, userId } = useAccess();
  if (!current) return <FormError>{t("err.generic")}</FormError>;
  return <Board orgId={current.orgId} userId={userId} />;
}

function Board({ orgId, userId }: { orgId: string; userId: string }) {
  const { t } = useI18n();
  const search = route.useSearch();
  const navigate = route.useNavigate();
  const now = useNow();
  const desktop = useMediaQuery(DESKTOP_QUERY);
  const twoColumns = useMediaQuery("(min-width: 640px)");
  const { board, agents } = useLiveBoard(orgId);
  const mine = useMyInputs(orgId, userId);
  const [gridSize, setGridSize] = useState<GridSize>(readGridSize);
  const [activeIndex, setActiveIndex] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

  const hubs = useMemo(() => board.data?.hubs ?? [], [board.data]);
  const inputs = useMemo(() => board.data?.inputs ?? [], [board.data]);
  const hubId = hubs.some((hub) => hub.id === search.hub) ? search.hub : undefined;
  const stage = isInputStage(search.stato) ? search.stato : undefined;
  const mineOnly = search.miei === true;

  // Counts ignore the state filter, so each chip says how many inputs it would show.
  const scoped = useMemo(
    () => filterInputs(inputs, { hubId, mineOnly }, mine),
    [inputs, hubId, mineOnly, mine],
  );
  const visible = useMemo(
    () => sortInputs(filterInputs(scoped, { stage }, mine)),
    [scoped, stage, mine],
  );
  const counts = useMemo(() => {
    const result: Record<InputStage, number> = { live: 0, connected: 0, connecting: 0, free: 0 };
    for (const input of scoped) result[inputStage(input)] += 1;
    return result;
  }, [scoped]);

  const unreachable = useMemo(
    () =>
      (agents.data ?? [])
        .map((agent) => ({
          hubName: hubs.find((hub) => hub.id === agent.streamhub_id)?.name ?? t("live.hub.unknown"),
          lastSeenAt: agent.last_seen_at ? new Date(agent.last_seen_at).getTime() : null,
        }))
        .filter((agent) => isAgentUnreachable(agent.lastSeenAt, now)),
    [agents.data, hubs, now, t],
  );

  const selected = desktop ? inputs.find((input) => input.id === search.sel) : undefined;
  const columns = desktop ? gridSize : twoColumns ? 2 : 1;
  const focusIndex = Math.min(activeIndex, Math.max(visible.length - 1, 0));

  const setFilters = useCallback(
    (changes: { hub?: string | undefined; stato?: string | undefined; miei?: boolean | undefined }) =>
      void navigate({
        to: ".",
        replace: true,
        search: (prev) => {
          const next = { ...prev, ...changes };
          return {
            ...(next.hub ? { hub: next.hub } : {}),
            ...(next.stato ? { stato: next.stato } : {}),
            ...(next.miei ? { miei: true } : {}),
            ...(next.sel ? { sel: next.sel } : {}),
          };
        },
      }),
    [navigate],
  );

  const closeDetail = useCallback(
    () =>
      void navigate({
        to: ".",
        replace: true,
        search: ({ sel: _sel, ...rest }) => rest,
      }),
    [navigate],
  );

  const open = (inputId: string) => {
    if (desktop) {
      void navigate({ to: ".", replace: true, search: (prev) => ({ ...prev, sel: inputId }) });
    } else {
      void navigate({ to: "/dirette/$inputId", params: { inputId } });
    }
  };

  // Esc closes the detail panel wherever the focus is.
  const hasSelection = selected !== undefined;
  useEffect(() => {
    if (!hasSelection) return;
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") closeDetail();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [hasSelection, closeDetail]);

  const onGridKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!GRID_KEYS.includes(event.key)) return;
    const next = moveInGrid(focusIndex, event.key, columns, visible.length);
    event.preventDefault();
    setActiveIndex(next);
    listRef.current?.querySelector<HTMLElement>(`[data-tile-index="${next}"]`)?.focus();
  };

  const chooseGrid = (size: GridSize) => {
    setGridSize(size);
    try {
      window.localStorage.setItem(GRID_STORAGE_KEY, String(size));
    } catch {
      // Storage unavailable: the choice lasts for this visit only.
    }
  };

  const filtered = hubId !== undefined || stage !== undefined || mineOnly;

  return (
    <div className="grid grid-cols-1 gap-4">
      <AgentBanner agents={unreachable} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold">{t("nav.live")}</h1>
        {desktop ? (
          <div role="group" aria-label={t("live.grid")} className="flex items-center gap-2">
            {GRID_SIZES.map((size) => (
              <button
                key={size}
                type="button"
                aria-pressed={gridSize === size}
                onClick={() => chooseGrid(size)}
                className={cn(chipClass, "tabular-nums", chipState(gridSize === size))}
              >
                {size}×{size}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      <div className="grid grid-cols-1 gap-3">
        <div
          role="group"
          aria-label={t("live.filter.stage")}
          className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 lg:mx-0 lg:flex-wrap lg:px-0"
        >
          <button
            type="button"
            aria-pressed={stage === undefined}
            onClick={() => setFilters({ stato: undefined })}
            className={cn(chipClass, chipState(stage === undefined))}
          >
            {t("live.filter.all")}
            <span className="tabular-nums">{scoped.length}</span>
          </button>
          {STAGE_ORDER.map((item) => (
            <button
              key={item}
              type="button"
              aria-pressed={stage === item}
              onClick={() => setFilters({ stato: stage === item ? undefined : item })}
              className={cn(chipClass, chipState(stage === item))}
            >
              {t(stageLabel[item])}
              <span className="tabular-nums">{counts[item]}</span>
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="grid min-w-0 gap-1 text-xs font-medium text-text-muted">
            <span className="sr-only">{t("live.filter.hub")}</span>
            <select
              value={hubId ?? ""}
              onChange={(event) => setFilters({ hub: event.target.value || undefined })}
              className="focus-ring min-h-11 max-w-full rounded-button border border-line bg-surface px-3 text-sm font-semibold text-text"
            >
              <option value="">{t("live.filter.hub.all")}</option>
              {hubs.map((hub) => (
                <option key={hub.id} value={hub.id}>
                  {hub.name}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            aria-pressed={mineOnly}
            onClick={() => setFilters({ miei: !mineOnly })}
            className={cn(chipClass, "rounded-button", chipState(mineOnly))}
          >
            <UserCheck aria-hidden="true" className="size-4 shrink-0" />
            {t("live.filter.mine")}
          </button>
        </div>
      </div>

      {board.isPending ? (
        <p className="text-sm text-text-muted">{t("common.loading")}</p>
      ) : board.isError ? (
        <FormError>{t(errorKey(board.error))}</FormError>
      ) : visible.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-card border border-line bg-surface px-4 py-12 text-center">
          <Radio aria-hidden="true" className="size-8 text-offline" />
          <p className="text-sm text-text-muted">
            {t(filtered ? "live.empty.filtered" : "live.empty")}
          </p>
          {filtered ? (
            <button
              type="button"
              onClick={() => setFilters({ hub: undefined, stato: undefined, miei: undefined })}
              className={cn(chipClass, "rounded-button border-line-strong bg-surface text-text")}
            >
              <FilterX aria-hidden="true" className="size-4 shrink-0" />
              {t("live.filter.reset")}
            </button>
          ) : null}
        </div>
      ) : (
        <>
          <p id="live-keys" className="sr-only">
            {t("live.keys")}
          </p>
          <div
            ref={listRef}
            role="group"
            aria-label={t("live.inputs")}
            aria-describedby="live-keys"
            onKeyDown={onGridKey}
            className={cn(
              "grid gap-3",
              desktop ? gridClass[gridSize] : "grid-cols-1 sm:grid-cols-2",
            )}
          >
            {visible.map((input, index) => (
              <LiveInputTile
                key={input.id}
                input={input}
                now={now}
                mine={mine.has(input.id)}
                layout={desktop ? "tile" : "row"}
                selected={selected?.id === input.id}
                onSelect={() => open(input.id)}
                tabIndex={index === focusIndex ? 0 : -1}
                onFocus={() => setActiveIndex(index)}
                index={index}
              />
            ))}
          </div>
        </>
      )}

      {selected ? (
        <DetailPanel>
          <LiveInputDetail
            input={selected}
            hubName={
              hubs.find((hub) => hub.id === selected.streamhub_id)?.name ?? t("live.hub.unknown")
            }
            now={now}
            onClose={closeDetail}
          />
        </DetailPanel>
      ) : null}
    </div>
  );
}
