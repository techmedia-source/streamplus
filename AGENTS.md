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

- Sign-in broadcast video is public illustrative media served through asset pointers; it never reads operational data and waits for the browser's motion preference before requesting the clip. Why: keep the first screen lightweight and independent of authentication.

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
- A section limited to some roles sets `visibleTo` in `navItems` (read through `navItemsFor`) and shows its own "restricted" notice on direct access. Why: hidden entry and page agree; the database still decides.
- PWA: manifest plus `public/push-sw.js`, which only shows notifications (no fetch handler, no cache); no app-shell worker until offline support is built with the PWA skill. Why: app-shell workers break previews.
- Access rules (who sees, invites, changes or removes whom) are enforced in the database: triggers on `memberships` plus SECURITY DEFINER functions. `src/lib/roles.ts` mirrors them only to hide controls. Why: the interface is never the real check.
- Clients never insert `memberships`, `organizations` or `invitations`: rows come from `create_organization`, `accept_invitation`, `create_invitation`. Why: one audited path per rule.
- Policies of every org-scoped table use `has_org_access(org_id)` for reads and `can_manage_org(org_id)` for owner/admin writes. Why: both require the authenticator code (aal2) from owner and admin.
- The sign-in gate is `src/routes/_authenticated.tsx` (`ssr: false`) with `resolveGate`; account screens live in `src/components/account`, outside the catalog. Why: one gate, and they are forms, not broadcast components.
- `SessionProvider` (`src/lib/session.tsx`) holds the only `onAuthStateChange` listener; sign out with `useSignOut`. Why: a second listener thrashes router and cache.
- Server functions that need the user take `requireSupabaseAuth`; the bearer comes from `src/lib/supabase-auth-attacher.ts`, registered in `src/start.ts`. Why: this project has no generated attacher.
- Database rules are checked with a `DO` block that ends in `RAISE` (always rolled back), using the deferrable `profiles` foreign key; never create accounts to test, except the temporary ones `e2e/pages_by_role.py` creates and deletes itself (see `e2e/AGENTS.md`). Why: the database is the owner's own.
- The authenticator QR code sits on literal white: the only colour outside the tokens. Why: scanners need it in both themes.
- The app only reads `streamhubs`, `agents`, `inputs`, `outputs`, `link_samples`; its only operational writes are `commands` (insert), `input_assignments` and `watch_sessions`. Why: state belongs to the Agent (service role).
- Command permissions live in `can_command` / `can_direct_org`, used by the INSERT policy on `commands`; clients never update a command. Why: one matrix, enforced in the database.
- App database functions use `SET search_path = ''` with fully qualified names and no EXECUTE for `anon`/`public` (only `get_invitation` stays open to `anon`). Why: owner's security rule.
- `watch_sessions.expires_at` is always set by a database trigger; the app only renews on the interval in `src/lib/watch-sessions.ts`. Why: clients cannot extend a session.
- StreamHub codes: `src/lib/streamhub.ts`; input stage, order, filters, Agent-silence and preview-age limits, grid key moves: pure helpers in `src/lib/inputs.ts`. Why: tested product rules shared by every input list.
- `inputs.state` is typed only by `src/contracts/agent-contract.ts` (StreamHub API field names untouched, Agent extras under `agent`) and read with `parseInputState`; simulator and detail use no other shape. Why: one contract for the real Agent.
- Inputs, StreamHubs and Agents are read with `useLiveBoard` (`src/lib/live-data.ts`): one read, then Realtime INSERT/UPDATE patches the cache; no DELETE subscription. Why: lists never reload; DELETE events leak ids.
- Previews: private `previews` bucket at `previewPath(orgId, inputId)`, read with the user's session and `preview_updated_at` as cache-buster; only the Agent and the simulator (`sim_assert_hub`, then `sim_touch_previews`) write. Why: owner's contract.
- The right-hand panel is filled with `DetailPanel` (`src/components/shell`); `InputDetail` is the one input detail (panel and `/dirette/$inputId`), commands go in its `commands` slot. Why: one detail for phone and desktop.
- Dirette filters and selection live in the URL search; grid size in localStorage. Why: a link reopens the same view.
- Positions live only in `input_positions` (one current row per input, own role RLS, ten-minute age limit); `agent_sync_state` keeps the unchanged Agent payload. Read with `usePositions`, never from `inputs` or its state. Why: operators get only assigned coordinates, viewers none, including Realtime.
- The Mappa section uses a lazy MapLibre canvas with built-in wheel/pinch handlers and Stadia Maps domain-auth styles, token-based `MapUnitMarker` and `UnlocatedUnits`; selection is URL `sel`, detail remains `LiveInputDetail`. Why: one live detail and no server-side browser imports or map API secrets.
