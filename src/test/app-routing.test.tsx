import { QueryClient } from "@tanstack/react-query";
import { createRouter, rootRouteId } from "@tanstack/react-router";
import { describe, expect, it } from "vitest";

import { routeTree } from "@/routeTree.gen";

// Match routes without running loaders or rendering: loaders may need a server or
// network the test run lacks, and jsdom never loads the stylesheets React waits on.
describe("App routing", () => {
  it("matches a page for / instead of falling back to not found", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });

    const matches = router.matchRoutes("/");

    expect(matches.at(-1)?.routeId).not.toBe(rootRouteId);
  });

  it.each(["/dirette", "/regia", "/mappa", "/allarmi", "/altro"])(
    "has a page for the %s section",
    (path) => {
      const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });

      expect(router.matchRoutes(path).at(-1)?.routeId).toBe(`/_authenticated${path}`);
    },
  );

  it.each([
    ["/altro/sicurezza", "/_authenticated/altro_/sicurezza"],
    ["/altro/organizzazione", "/_authenticated/altro_/organizzazione"],
    ["/altro/registro", "/_authenticated/altro_/registro"],
  ])("keeps %s behind the sign-in gate", (path, routeId) => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });

    expect(router.matchRoutes(path).at(-1)?.routeId).toBe(routeId);
  });

  it.each([
    ["/auth", "/auth"],
    ["/reset-password", "/reset-password"],
    ["/invite/abc", "/invite/$token"],
  ])("keeps %s reachable before signing in", (path, routeId) => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });

    expect(router.matchRoutes(path).at(-1)?.routeId).toBe(routeId);
  });
});
