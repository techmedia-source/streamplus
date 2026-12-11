import * as maplibregl from "maplibre-gl";
import { Map as LibreMap, Marker, LngLatBounds } from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { LocateFixed, Minus, Plus } from "lucide-react";
import { useI18n } from "@/i18n";
import { MAP_STYLES, type MapUnit } from "@/lib/map";
import { inputName } from "@/lib/inputs";
import type { Theme } from "@/lib/theme";
import { MapUnitMarker } from "@/components/streamplus/map-unit";

/** Loaded only behind ClientOnly. The built-in handlers own wheel/pinch zoom and panning. */
export default function MapCanvas({ units, theme, selected, onSelect }: {
  units: MapUnit[]; theme: Theme; selected: string | undefined; onSelect: (id: string) => void;
}) {
  const { t } = useI18n();
  const host = useRef<HTMLDivElement>(null);
  const map = useRef<LibreMap | null>(null);
  const markers = useRef(new Map<string, { marker: Marker; node: HTMLElement }>());
  const initialFit = useRef(false);
  const styleTheme = useRef(theme);
  const [portals, setPortals] = useState<{ id: string; node: HTMLElement }[]>([]);
  const [error, setError] = useState(false);
  const currentUnits = useRef(units);
  currentUnits.current = units;

  const fit = () => {
    const m = map.current;
    const positions = currentUnits.current.flatMap((u) => u.position ? [u.position] : []);
    if (!m || positions.length === 0) return;
    const bounds = new LngLatBounds();
    positions.forEach((p) => bounds.extend([p.lon, p.lat]));
    m.fitBounds(bounds, { padding: 80, maxZoom: 13, duration: 0 });
  };
  useEffect(() => {
    if (!host.current) return;
    maplibregl.setWorkerUrl(workerUrl);
    const m = new LibreMap({ container: host.current, style: MAP_STYLES[theme], center: [12.5, 42], zoom: 4, attributionControl: false });
    m.addControl(new maplibregl.AttributionControl({ compact: false }), "bottom-right");
    m.on("error", () => setError(true));
    m.on("load", () => { setError(false); fit(); });
    const observer = new ResizeObserver(() => m.resize());
    observer.observe(host.current);
    map.current = m;
    return () => {
      observer.disconnect();
      markers.current.forEach(({ marker }) => marker.remove());
      markers.current.clear();
      m.remove();
      map.current = null;
    };
    // Theme updates setStyle below, never rebuild the map or lose the camera.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!map.current || styleTheme.current === theme) return;
    styleTheme.current = theme;
    setError(false);
    map.current.setStyle(MAP_STYLES[theme]);
  }, [theme]);
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const ids = new Set(units.map((u) => u.input.id));
    let changed = false;
    for (const [id, entry] of markers.current) {
      if (!ids.has(id)) { entry.marker.remove(); markers.current.delete(id); changed = true; }
    }
    for (const unit of units) {
      if (!unit.position) continue;
      const id = unit.input.id;
      let entry = markers.current.get(id);
      if (!entry) {
        const node = document.createElement("div");
        entry = { node, marker: new Marker({ element: node, anchor: "bottom" }).setLngLat([unit.position.lon, unit.position.lat]).addTo(m) };
        markers.current.set(id, entry);
        changed = true;
      } else entry.marker.setLngLat([unit.position.lon, unit.position.lat]);
    }
    if (changed) setPortals([...markers.current].map(([id, { node }]) => ({ id, node })));
    if (!initialFit.current && units.length > 0) { fit(); initialFit.current = true; }
  }, [units]);
  const button = "focus-ring inline-flex min-h-12 min-w-12 cursor-pointer items-center justify-center gap-2 rounded-button border border-line-strong bg-surface px-3 text-sm font-semibold text-text";
  return <div className="streamplus-map relative h-full min-h-96 overflow-hidden rounded-card border border-line bg-bg">
    <div ref={host} className="absolute inset-0 touch-none" role="region" aria-label={t("map.title")} />
    <div className="absolute top-3 right-3 z-10 grid gap-2">
      <button type="button" className={button} onClick={fit} disabled={units.length === 0}><LocateFixed aria-hidden className="size-5" />{t("map.recenter")}</button>
      <div className="flex justify-end gap-2"><button type="button" className={button} aria-label={t("map.zoomIn")} onClick={() => map.current?.zoomIn({ duration: 0 })}><Plus aria-hidden className="size-5" /></button>
      <button type="button" className={button} aria-label={t("map.zoomOut")} onClick={() => map.current?.zoomOut({ duration: 0 })}><Minus aria-hidden className="size-5" /></button></div>
    </div>
    {error ? <p role="status" className="absolute top-36 right-3 left-3 z-10 rounded-button border border-error bg-surface p-3 text-sm text-text-muted">{t("map.serviceError")}</p> : null}
    {!units.length && !error ? <p className="absolute top-36 right-3 left-3 z-10 rounded-button border border-line bg-surface p-3 text-sm text-text-muted">{t("map.empty")}</p> : null}
    {portals.map(({ id, node }) => {
      const unit = units.find((u) => u.input.id === id);
      return unit ? createPortal(<MapUnitMarker name={inputName(unit.input)} tone={unit.tone} selected={selected === id} onSelect={() => onSelect(id)} />, node, id) : null;
    })}
  </div>;
}
