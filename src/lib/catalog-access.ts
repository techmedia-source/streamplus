import { isPreviewHost } from "./environment";

import type { OrgRole } from "./roles";

export type { OrgRole };

export interface CatalogAccessInput {
  isDev: boolean;
  hostname: string;
  /** Role of the signed-in user, when there is one. */
  role?: OrgRole | undefined;
}

/**
 * /catalog is a development tool: open in development environments, and on the published
 * site only to admins. Normal users never see it in production.
 */
export function canViewCatalog({ isDev, hostname, role }: CatalogAccessInput): boolean {
  if (isDev || isPreviewHost(hostname)) return true;
  return role === "admin" || role === "owner";
}
