import { useEffect, useMemo } from "react";

import { BRAND_DEFAULT, brandIconHref, brandState, type BrandState } from "@/lib/brand";
import { useNow } from "@/lib/freshness";
import { agentOfHub, hubLink } from "@/lib/inputs";
import { useLiveBoard } from "@/lib/live-data";

/**
 * Follows the state of the organization for the living logo and keeps the browser-tab icon in
 * step with it. Renders nothing: the frame draws the logo with the state it reports.
 */
export function LiveBrandWatcher({
  orgId,
  onChange,
}: {
  orgId: string;
  onChange: (state: BrandState) => void;
}) {
  const now = useNow();
  const { board, agents } = useLiveBoard(orgId);

  const state = useMemo(() => {
    if (!board.data || !agents.data) return BRAND_DEFAULT;
    const pulses = agents.data;
    return brandState(
      board.data.hubs.map((hub) => hub.id),
      board.data.inputs,
      (hubId) => hubLink(agentOfHub(pulses, hubId), now).state === "ok",
    );
  }, [board.data, agents.data, now]);

  const { dot, degraded } = state;
  useEffect(() => {
    onChange({ dot, degraded });
  }, [dot, degraded, onChange]);

  useEffect(() => {
    const link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (!link) return;
    link.href = brandIconHref({ dot, degraded });
  }, [dot, degraded]);

  // Leaving the app (sign-out, another organization gate) gives the plain icon back.
  useEffect(
    () => () => {
      const link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
      if (link) link.href = brandIconHref(BRAND_DEFAULT);
      onChange(BRAND_DEFAULT);
    },
    [onChange],
  );

  return null;
}
