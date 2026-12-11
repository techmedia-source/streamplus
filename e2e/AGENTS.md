# e2e

- `pages_by_role.py` opens every page as a real person of each role (own email and password, never the service role key) and reports every request the database refused. Why: owner's rule; checks with the service key hide missing grants.
- It only reads: no command, no setting change, no account creation. Why: it runs on the owner's real project.
- Every route file under `src/routes/_authenticated` has an entry in `PAGES`; the script stops when one is missing. Why: a new page is covered from its first day.
- Failing pages are listed to the owner before any fix. Why: owner's rule.
