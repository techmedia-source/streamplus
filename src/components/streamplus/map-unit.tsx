import { MapPin, Radio, Signal, TriangleAlert, Unplug } from "lucide-react";
import { useI18n, type MessageKey } from "@/i18n";
import { cn } from "@/lib/utils";
import type { MapTone } from "@/lib/map";

const tones: Record<MapTone, string> = {
  onair: "border-onair text-onair", ready: "border-ready text-ready", warn: "border-warn text-warn", offline: "border-offline text-text-muted",
};
const icons = { onair: Radio, ready: Signal, warn: TriangleAlert, offline: Unplug };
const labels: Record<MapTone, MessageKey> = {
  onair: "map.state.onair", ready: "map.state.ready", warn: "map.state.warn", offline: "map.state.offline",
};
export function MapUnitMarker({ name, tone, selected = false, onSelect }: { name: string; tone: MapTone; selected?: boolean; onSelect: () => void }) {
  const { t } = useI18n();
  const Icon = icons[tone];
  return <button type="button" onClick={onSelect} aria-label={t("map.openUnit", { name, state: t(labels[tone]) })}
    aria-pressed={selected} className={cn("focus-ring flex min-h-12 max-w-60 cursor-pointer items-center gap-2 rounded-button border-2 bg-surface px-3 py-2 text-left", tones[tone], selected && "outline-2 outline-offset-2 outline-info")}>
    <Icon aria-hidden className={cn("size-5 shrink-0", tone === "offline" && "text-offline")} />
    <span className="grid min-w-0"><span className="truncate text-sm font-semibold text-text">{name}</span><span className="text-xs">{t(labels[tone])}</span></span>
  </button>;
}
export interface UnlocatedUnit { id: string; name: string; lastAt?: string | undefined }
export function UnlocatedUnits({ units, onSelect }: { units: UnlocatedUnit[]; onSelect: (id: string) => void }) {
  const { t, localeTag } = useI18n();
  return <section className="grid gap-3 rounded-card border border-line bg-surface p-4" aria-label={t("map.unlocated")}>
    <h2 className="flex items-center gap-2 text-base font-semibold"><MapPin aria-hidden className="size-5 text-text-muted" />{t("map.unlocated")}<span className="ml-auto text-sm tabular-nums text-text-muted">{units.length}</span></h2>
    <p className="text-xs text-text-muted">{t("map.unlocatedHint")}</p>
    {units.length === 0 ? <p className="text-sm text-text-muted">{t("map.allLocated")}</p> : <ul className="grid gap-2">{units.map((u) => <li key={u.id}>
      <button type="button" onClick={() => onSelect(u.id)} className="focus-ring flex min-h-12 w-full cursor-pointer items-center gap-3 rounded-button border border-line bg-bg p-3 text-left">
        <Unplug aria-hidden className="size-5 shrink-0 text-offline" /><span className="grid min-w-0 gap-1"><span className="truncate text-sm font-semibold">{u.name}</span>
        <span className="text-xs text-text-muted">{u.lastAt ? t("map.lastKnown", { time: new Intl.DateTimeFormat(localeTag, { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Rome" }).format(new Date(u.lastAt)) }) : t("map.noPosition")}</span></span>
      </button></li>)}</ul>}
  </section>;
}
