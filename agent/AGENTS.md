## Agent rules

- The Agent has its own `package.json` (npm, Node 24 LTS, own tests in `test/`): no import between it and the web app in either direction; its copy of the contract is `src/contract.ts`. Why: it ships as a separate Docker image.
- Every StreamHub call is declared in `ENDPOINTS` (`src/streamhub.ts`) with a `mutating` flag and listed in `README.md`. Why: dry-run blocks mutating calls in one place, and the owner checks the list against the real unit.
- Every log line and error text goes through `Redactor`; errors about StreamHub carry the generic path, never a URL. Why: tokens, the API key and StreamHub URLs must never reach the logs.
- A command StreamHub accepted but whose state did not confirm it within `verifyMs` is closed `failed` with `unverified`, never `done`; a type whose parameters the document does not define (`mojo.*`, `forward.*`, `files.list`) is closed with `unsupported_type`. Why: owner's rule; no invented parameters, no unconfirmed success.
- Tests run against `test/fake-streamhub.ts` and `test/fake-streamplus.ts`; the latter records anything outside "Interfaccia dell'Agent v1" in `violations`. Why: the document is the contract.

- `live.stop` is satisfied only by `CHANNEL_IDLE`, `live.start` only by `CHANNEL_RUNNING`; always read fresh state before deciding. Why: intermediate states must not suppress the owner's action.
- After a timeout that touched StreamHub, start the state check immediately within `verifyMs`, require acknowledgement of the timeout before sending a verified late success through `agent_complete_command`, never replay the action. Why: preserve the timeout and record only observed effects.
