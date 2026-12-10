import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";

import { canViewCatalog } from "./catalog-access";

export const getCatalogAccess = createServerFn({ method: "GET" }).handler(async () => {
  const hostname = new URL(getRequest().url).hostname;
  // No sign-in exists yet: pass the signed-in user's role here once it does.
  return { allowed: canViewCatalog({ isDev: import.meta.env.DEV, hostname }) };
});
