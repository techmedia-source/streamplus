import { ClientOnly, getRouteApi } from "@tanstack/react-router";
import { lazy, Suspense, useCallback, useMemo, useState } from "react";
import { List, LockKeyhole, MapPin } from "lucide-react";
import { useAccess } from "@/components/account/access-context";
import { FormError } from "@/components/account/fields";
import { DetailPanel } from "@/components/shell/detail-panel";
import { LiveInputDetail } from "@/components/dirette/live-input";
import { useHubLinks } from "@/components/dirette/hub-notices";
import { UnlocatedUnits } from "@/components/streamplus";
import { Drawer, DrawerContent, DrawerTitle, DrawerDescription } from "@/components/ui/drawer";
import { useI18n } from "@/i18n";
import { useNow } from "@/lib/freshness";
import { inputName } from "@/lib/inputs";
import { useLiveBoard, useMyInputs } from "@/lib/live-data";
import { canPlaceUnit, canViewMap, isCurrentPosition, mapInputs, mapTone } from "@/lib/map";
import { usePositions } from "@/lib/positions-data";
import { hubDryRun } from "@/lib/commands";
import { errorKey } from "@/lib/errors";
import { useTheme } from "@/lib/theme";
import { DESKTOP_QUERY, useMediaQuery } from "@/lib/use-media-query";

const Canvas = lazy(() => import("./map-canvas"));
const route = getRouteApi("/_authenticated/mappa");
export function MappaPage() {
  const { t } = useI18n();
  const { current } = useAccess();
  if (!current || !canViewMap(current.role)) return <div className="grid gap-3 rounded-card border border-line bg-surface p-6"><LockKeyhole aria-hidden className="size-6 text-text-muted" /><h1 className="text-xl font-semibold">{t("nav.map")}</h1><p>{t("map.restricted")}</p></div>;
  return <Board orgId={current.orgId} />;
}
function Board({ orgId }: { orgId: string }) {
  const { t } = useI18n();
  const { current, userId } = useAccess();
  const { theme } = useTheme();
  const now = useNow();
  const desktop = useMediaQuery(DESKTOP_QUERY);
  const [listOpen, setListOpen] = useState(false);
  const { board, agents } = useLiveBoard(orgId);
  const positions = usePositions(orgId);
  const mine = useMyInputs(orgId, userId);
  const search = route.useSearch();
  const navigate = route.useNavigate();
  const inputs = useMemo(() => mapInputs(board.data?.inputs ?? [], current?.role, mine), [board.data, current?.role, mine]);
  const hubs = useMemo(() => board.data?.hubs ?? [], [board.data]);
  const links = useHubLinks(hubs, agents.data, now);
  const units = useMemo(() => inputs.map((input) => ({ input, position: positions.data?.find((p) => p.input_id === input.id), tone: mapTone(input, links.get(input.streamhub_id)?.state !== "ok") })), [inputs, positions.data, links]);
  const located = useMemo(() => units.filter((u) => canPlaceUnit(u.input, u.position, now)), [units, now]);
  const unlocated = units.filter((u) => !canPlaceUnit(u.input, u.position, now)).map((u) => ({ id: u.input.id, name: inputName(u.input), lastAt: isCurrentPosition(u.position, now) ? u.position?.updated_at : undefined }));
  const selected = inputs.find((i) => i.id === search.sel);
  const open = useCallback((id: string) => {
    setListOpen(false);
    if (desktop) void navigate({ to: ".", replace: true, search: { sel: id } });
    else void navigate({ to: "/dirette/$inputId", params: { inputId: id } });
  }, [desktop, navigate]);
  const close = () => void navigate({ to: ".", replace: true, search: {} });
  const fallback = <div className="grid h-full min-h-96 place-items-center rounded-card border border-line bg-surface text-text-muted">{t("common.loading")}</div>;
  return <div className="grid min-w-0 gap-4">
    <header className="flex flex-wrap items-start justify-between gap-3"><div className="grid gap-1"><h1 className="text-xl font-semibold">{t("map.title")}</h1><p className="text-sm text-text-muted">{t("map.subtitle")}</p></div><span className="inline-flex items-center gap-2 text-sm text-text-muted"><MapPin aria-hidden className="size-4" />{t("map.locatedCount", { count: located.length })}</span></header>
    {board.isError || positions.isError ? <FormError>{t(errorKey(board.error ?? positions.error))}</FormError> : null}
    <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1fr)_280px]">
      <div className="h-[calc(100dvh_-_380px)] min-h-80 lg:h-[calc(100dvh_-_190px)]"><ClientOnly fallback={fallback}><Suspense fallback={fallback}><Canvas units={located} theme={theme} selected={selected?.id} onSelect={open} /></Suspense></ClientOnly></div>
      {desktop ? <div className="max-h-[calc(100dvh_-_190px)] overflow-y-auto"><UnlocatedUnits units={unlocated} onSelect={open} /></div> : <button type="button" onClick={() => setListOpen(true)} className="focus-ring inline-flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-button border border-line bg-surface px-4 text-sm font-semibold"><List aria-hidden className="size-5" />{t("map.list")} · {unlocated.length}</button>}
    </div>
    {!desktop ? <Drawer open={listOpen} onOpenChange={setListOpen}><DrawerContent className="max-h-[80dvh] overflow-y-auto border-line bg-bg p-4 text-text"><DrawerTitle className="sr-only">{t("map.unlocated")}</DrawerTitle><DrawerDescription className="sr-only">{t("map.unlocatedHint")}</DrawerDescription><UnlocatedUnits units={unlocated} onSelect={open} /><button type="button" onClick={() => setListOpen(false)} className="focus-ring mt-3 min-h-12 rounded-button border border-line bg-surface font-semibold">{t("map.closeList")}</button></DrawerContent></Drawer> : null}
    {desktop && selected ? <DetailPanel><LiveInputDetail key={selected.id} input={selected} link={links.get(selected.streamhub_id)} hubName={hubs.find((h) => h.id === selected.streamhub_id)?.name ?? t("live.hub.unknown")} dryRun={hubDryRun(agents.data ?? [], selected.streamhub_id)} now={now} onClose={close} /></DetailPanel> : null}
  </div>;
}
