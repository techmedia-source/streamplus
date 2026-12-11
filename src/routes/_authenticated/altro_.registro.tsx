import { createFileRoute } from "@tanstack/react-router";

import { RegistroPage } from "@/components/registro/registro-page";

interface RegistroSearch {
  /** First and last day shown (YYYY-MM-DD), the last one included. */
  da?: string;
  a?: string;
  utente?: string;
  ingresso?: string;
  /** Command type, e.g. live.start. */
  tipo?: string;
  /** Outcome: queued, running, done, failed, expired or rejected. */
  esito?: string;
  /** Part of an input or output name, as it was when the command was sent. */
  cerca?: string;
  /** Which log: commands when missing, "amministrazione" for the changes to the settings. */
  vista?: string;
}

const KEYS = ["da", "a", "utente", "ingresso", "tipo", "esito", "cerca", "vista"] as const;

export const Route = createFileRoute("/_authenticated/altro_/registro")({
  validateSearch: (search: Record<string, unknown>): RegistroSearch => {
    const result: RegistroSearch = {};
    for (const key of KEYS) {
      const value = search[key];
      if (typeof value === "string" && value) result[key] = value;
    }
    return result;
  },
  head: () => ({
    meta: [
      { title: "Registro · StreamPlus" },
      { name: "description", content: "Registro dei comandi inviati agli StreamHub." },
      { property: "og:title", content: "Registro · StreamPlus" },
      { property: "og:description", content: "Registro dei comandi inviati agli StreamHub." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: RegistroPage,
});
