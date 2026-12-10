import { createFileRoute, Outlet } from "@tanstack/react-router";

import { AppShell } from "@/components/shell/app-shell";

// Frame for every section of the app. The sign-in gate is added here once the Supabase
// project is connected (see roadmap.md); until then these routes hold no data.
export const Route = createFileRoute("/_authenticated")({
  component: AuthenticatedLayout,
});

function AuthenticatedLayout() {
  return (
    <AppShell>
      <Outlet />
    </AppShell>
  );
}
