import { Bell, Ellipsis, Map, Radio, SlidersHorizontal } from "lucide-react";
import type { LucideIcon } from "lucide-react";

import type { MessageKey } from "@/i18n";

export interface NavItem {
  to: "/dirette" | "/regia" | "/mappa" | "/allarmi" | "/altro";
  label: MessageKey;
  icon: LucideIcon;
}

/** The five sections, in the same order in the bottom navigation and in the sidebar. */
export const navItems: NavItem[] = [
  { to: "/dirette", label: "nav.live", icon: Radio },
  { to: "/regia", label: "nav.control", icon: SlidersHorizontal },
  { to: "/mappa", label: "nav.map", icon: Map },
  { to: "/allarmi", label: "nav.alarms", icon: Bell },
  { to: "/altro", label: "nav.more", icon: Ellipsis },
];
