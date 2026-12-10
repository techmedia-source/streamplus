import { Bell, Ellipsis, Map, Radio, SlidersHorizontal } from "lucide-react";
import type { LucideIcon } from "lucide-react";

import type { MessageKey } from "@/i18n";
import { canDirect, type OrgRole } from "@/lib/roles";

export interface NavItem {
  to: "/dirette" | "/regia" | "/mappa" | "/allarmi" | "/altro";
  label: MessageKey;
  icon: LucideIcon;
  /** Roles that see the section; everyone when missing. */
  visibleTo?: (role: OrgRole | undefined) => boolean;
}

/** The five sections, in the same order in the bottom navigation and in the sidebar. */
export const navItems: NavItem[] = [
  { to: "/dirette", label: "nav.live", icon: Radio },
  // Regia routes inputs to outputs: owner, admin and regia only.
  { to: "/regia", label: "nav.control", icon: SlidersHorizontal, visibleTo: canDirect },
  { to: "/mappa", label: "nav.map", icon: Map },
  { to: "/allarmi", label: "nav.alarms", icon: Bell },
  { to: "/altro", label: "nav.more", icon: Ellipsis },
];

/** Sections a member with this role sees in the navigation. */
export function navItemsFor(role: OrgRole | undefined): NavItem[] {
  return navItems.filter((item) => item.visibleTo?.(role) ?? true);
}
