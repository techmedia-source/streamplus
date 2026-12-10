import { createFileRoute, redirect } from "@tanstack/react-router";

// The app opens on the first section. No page of its own, so no head() or og:image here.
export const Route = createFileRoute("/")({
  beforeLoad: () => {
    throw redirect({ to: "/dirette" });
  },
});
