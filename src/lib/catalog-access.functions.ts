import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";

import { canViewCatalog } from "./catalog-access";
import { callerRole } from "./catalog-access.server";
import { isPreviewHost } from "./environment";

export const getCatalogAccess = createServerFn({ method: "GET" }).handler(async () => {
  const request = getRequest();
  const hostname = new URL(request.url).hostname;
  const isDev = import.meta.env.DEV;
  // Development environments are open; elsewhere the signed-in user's role decides.
  const role =
    isDev || isPreviewHost(hostname)
      ? undefined
      : await callerRole(request.headers.get("authorization"));
  return { allowed: canViewCatalog({ isDev, hostname, role }) };
});
