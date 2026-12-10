<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `get_connector_setup_url` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## StreamPlus conventions

- Colour, type, radius and motion tokens live only in `src/styles.css`, as hex values under `:root, .theme-dark` and `.theme-light`; components use the token classes (`bg-surface`, `text-text-muted`, `text-error`…), never literal colours. Why: one source for both themes, and `src/test/design-system.test.tsx` checks the values and their contrast there.
- A theme is a scope class (`theme-dark` / `theme-light`) on `<html>` or on any container; shadcn aliases are re-declared in every scope. Why: the catalog renders both themes side by side. Do not use `dark:` variants in StreamPlus components.
- Shadow namespaces and the type scale are closed in `@theme`; do not re-add shadows, gradients or other font sizes. Why: design language rule.
- Domain components live in `src/components/streamplus` (exported from its `index.ts`); every new one, and every new state, gets an entry in `src/components/catalog/catalog-page.tsx`. Why: the catalog is the visual reference.
- User-facing text goes in `src/i18n/it.ts` (source of keys) and `src/i18n/en.ts`, read with `useI18n()`. Why: Italian and English from day one.
- Thresholds and timings (stale age, hold duration, VU thresholds, peak hold) are exported constants with pure helpers in `src/lib`, covered by tests. Why: these are product rules, not styling.
- Components that show time take an optional fixed `now`; clock-dependent UI renders client-side (`ClientOnly`). Why: avoids hydration mismatches.
- `/catalog` access is decided by `canViewCatalog` in `src/lib/catalog-access.ts`, called from a server function. Why: one gate for dev environments and admins.
- The backend is the user's own Supabase project (EU), never Lovable Cloud: do not call the Cloud enable tool. Why: explicit owner decision.
- Every app section lives under `src/routes/_authenticated/` and is framed by `AppShell` (`src/components/shell`); the section list is `navItems`, shared by bottom navigation and sidebar. Why: one frame and one gate for the whole app.
- PWA is manifest-only (`public/manifest.webmanifest`); no service worker until offline support is built with the PWA skill. Why: service workers break previews.
