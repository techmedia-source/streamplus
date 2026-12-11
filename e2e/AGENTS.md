# e2e

- `pages_by_role.py` opens every page as a real person of each role (owner, admin, regia, operatore, viewer) with the publishable key and a real session, and reports every request the database refused. Why: owner's rule; checks with the service key hide missing grants.
- The service role key is used only to prepare and to clean up: creating and deleting the temporary accounts, the fake StreamHub (`sim_create_hub`), deleting the test organization. Organization, invitations, authenticator apps and assignments are made as the people themselves, through the app's own functions. Why: owner's rule; the only exception to "never create accounts to test".
- Accounts use random addresses under `@test.invalid` and random passwords kept in memory only: never printed, written or stored. Why: owner's rule.
- Cleanup always runs (failure, cancel, SIGINT/SIGTERM/SIGHUP), is verified by reading back, and every start first removes leftovers; the browser part reacts to a stop by cancelling its own task, never by raising inside the event loop. Why: a raised interrupt hung the browser and left accounts behind.
- Only what matches the script's own marks is ever deleted (address pattern, organization name prefix), and an organization only when all its members are test accounts. Why: it runs on the owner's real project.
- Before visiting, a read nobody may make (`agents.token_hash`) must be refused to every role, or the run stops. Why: proves the sessions are real and the detector can fail.
- The pages are only opened: no command, no setting change. Why: it runs on the owner's real project.
- Every route file under `src/routes/_authenticated` has an entry in `PAGES`; the script stops when one is missing. Why: a new page is covered from its first day.
- Failing pages are listed to the owner before any fix. Why: owner's rule.
- Map fixtures use five inputs (located, unassigned located, no GPS, disconnected, older than ten minutes); the real-session position reads assert role filtering, and browser checks assert markers and unlocated list. Aging a fixture position is preparation only, with the service key, and leaves no business data. Why: the map cannot pass by merely returning an empty list.
- `writes_by_role.py` tries every write of the app as each role and prints the role x action table; an allowed attempt is put back with the service key so the next role starts equal, and nothing outside the test organization is written. Every new write of the app gets a row with the roles the owner's rules allow. Why: owner's request; the table is sent to the owner before any fix.
