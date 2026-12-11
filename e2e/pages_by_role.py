"""Opens every page of the app as a real person of each role and reports every
request the database refused.

The script prepares its own ground and removes it again:

1. Preparation, the only part that uses the service role key: five temporary
   accounts (owner, admin, regia, operatore, viewer) with random addresses
   under @test.invalid and random passwords that live only in memory, and a
   simulated StreamHub in the test organization.
2. Everything else happens as those people, with the publishable key and a
   real session: the owner creates the organization and invites the others,
   each one accepts, owner and admin register an authenticator app, the owner
   assigns an ingresso to the operatore.
3. Each person opens every page; every refused request is recorded.
4. The organization and the accounts are deleted, also when the run fails or
   is interrupted. Every start first removes what an interrupted run left.

It never touches an organization or an account it did not create: leftovers
are recognised by the address pattern and the organization name, and an
organization is removed only when all its members are test accounts.

Run (the app must be running, by default on http://localhost:8080):

    python3 e2e/pages_by_role.py

Needs SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY and SUPABASE_SERVICE_ROLE_KEY.
Optional: E2E_APP_URL, E2E_REPORT (path of the JSON report), E2E_SHOTS (folder for
a picture of every page).

Exit code 1 when a request was refused or a page broke, 2 when the run could
not be prepared, a role could not be tested or the cleanup left something.
"""

from __future__ import annotations

import asyncio
import base64
import hashlib
import hmac
import json
import os
import re
import secrets
import signal
import struct
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any, Awaitable, Callable

from playwright.async_api import BrowserContext, async_playwright, expect

ROOT = Path(__file__).resolve().parent.parent
ROLES = ["owner", "admin", "regia", "operatore", "viewer"]
NEEDS_CODE = {"owner", "admin"}

# How a later run recognises what this script created.
EMAIL_DOMAIN = "test.invalid"
EMAIL_PATTERN = re.compile(r"^e2e-pages-[0-9a-f]{12}-(%s)@test\.invalid$" % "|".join(ROLES))
ORG_PREFIX = "zz-e2e-pages-"
PREVIEW_BUCKET = "previews"
AGENT_TOKEN_HEADER = "x-agent-token"
FORBIDDEN_COLUMN = "token_hash"
STOP_SIGNALS = (signal.SIGINT, signal.SIGTERM, signal.SIGHUP)

# Every route file under src/routes/_authenticated, with the address it serves.
# `{input}` and `{hub}` are filled with the first ingresso and StreamHub the role can see.
PAGES: dict[str, str] = {
    "dirette.tsx": "/dirette",
    "dirette_.$inputId.tsx": "/dirette/{input}",
    "regia.tsx": "/regia",
    "mappa.tsx": "/mappa",
    "allarmi.tsx": "/allarmi",
    "altro.tsx": "/altro",
    "altro_.sicurezza.tsx": "/altro/sicurezza",
    "altro_.organizzazione.tsx": "/altro/organizzazione",
    "altro_.notifiche.tsx": "/altro/notifiche",
    "altro_.registro.tsx": "/altro/registro",
    "altro_.simulatore.tsx": "/altro/simulatore",
    "altro_.impostazioni.tsx": "/altro/impostazioni",
    "altro_.impostazioni_.streamhub.tsx": "/altro/impostazioni/streamhub",
    "altro_.impostazioni_.nomi.tsx": "/altro/impostazioni/nomi",
    "altro_.impostazioni_.assegnazioni.tsx": "/altro/impostazioni/assegnazioni",
    "altro_.impostazioni_.allarmi.tsx": "/altro/impostazioni/allarmi",
    "altro_.streamhub.$hubId.installazione.tsx": "/altro/streamhub/{hub}/installazione",
}

# PostgreSQL / PostgREST codes that mean "the database said no".
REFUSED_CODES = {"42501", "PGRST301", "PGRST302", "PGRST303"}


def missing_pages() -> list[str]:
    """Route files that this list does not cover yet."""
    folder = ROOT / "src" / "routes" / "_authenticated"
    return sorted(p.name for p in folder.glob("*.tsx") if p.name not in PAGES)


def classify(status: int, body: str) -> str | None:
    """`refused` when the database denied the request, `error` for any other failure."""
    if status < 400:
        return None
    code = ""
    try:
        parsed = json.loads(body)
        if isinstance(parsed, dict):
            code = str(parsed.get("code") or parsed.get("statusCode") or "")
    except ValueError:
        pass
    if status in (401, 403) or code in REFUSED_CODES or code in ("401", "403"):
        return "refused"
    return "error"


def totp(secret: str, at: float | None = None) -> str:
    key = base64.b32decode(secret.replace(" ", "").upper() + "=" * (-len(secret.replace(" ", "")) % 8))
    counter = struct.pack(">Q", int((at if at is not None else time.time()) // 30))
    digest = hmac.new(key, counter, hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    number = struct.unpack(">I", digest[offset : offset + 4])[0] & 0x7FFFFFFF
    return f"{number % 1_000_000:06d}"


def bearer(value: str) -> dict[str, str]:
    """The new opaque keys travel only in `apikey`; sessions and old keys also as bearer."""
    return {"Authorization": f"Bearer {value}"} if value.startswith("eyJ") else {}


class Backend:
    """The few calls the script makes itself, always with the person's own session."""

    def __init__(self, url: str, key: str) -> None:
        self.url = url.rstrip("/")
        self.key = key

    def call(
        self, method: str, path: str, token: str | None = None, body: Any = None, extra: dict[str, str] | None = None
    ) -> Any:
        request = urllib.request.Request(
            self.url + path,
            method=method,
            data=None if body is None else json.dumps(body).encode(),
            headers={
                "apikey": self.key,
                "Content-Type": "application/json",
                **bearer(token or self.key),
                **(extra or {}),
            },
        )
        try:
            with urllib.request.urlopen(request, timeout=20) as response:
                raw = response.read()
        except urllib.error.HTTPError as error:
            detail = error.read().decode(errors="replace")[:200]
            raise RuntimeError(f"{method} {path.split('?')[0]}: {error.code} {detail}") from None
        return json.loads(raw) if raw else None

    def sign_in(self, role: str, email: str, password: str, secret: str) -> tuple[dict[str, Any], Callable[[], None]]:
        """Signs the person in; for owner and admin also confirms the authenticator code."""
        session = self.call("POST", "/auth/v1/token?grant_type=password", body={"email": email, "password": password})
        cleanup: Callable[[], None] = lambda: None
        if role not in NEEDS_CODE:
            return session, cleanup

        token = session["access_token"]
        factors = [f for f in session["user"].get("factors") or [] if f.get("factor_type") == "totp"]
        verified = [f for f in factors if f.get("status") == "verified"]
        if verified:
            if not secret:
                raise RuntimeError(
                    f"the {role} account already has an authenticator app: set E2E_{role.upper()}_TOTP_SECRET"
                )
            factor_id = verified[0]["id"]
        else:
            for stale in factors:
                self.call("DELETE", f"/auth/v1/factors/{stale['id']}", token)
            enrolled = self.call(
                "POST", "/auth/v1/factors", token, {"factor_type": "totp", "friendly_name": f"e2e-{int(time.time())}"}
            )
            factor_id, secret = enrolled["id"], enrolled["totp"]["secret"]

        challenge = self.call("POST", f"/auth/v1/factors/{factor_id}/challenge", token)
        upgraded = self.call(
            "POST", f"/auth/v1/factors/{factor_id}/verify", token, {"challenge_id": challenge["id"], "code": totp(secret)}
        )
        if "user" not in upgraded:
            upgraded["user"] = self.call("GET", "/auth/v1/user", upgraded["access_token"])
        if not verified:
            cleanup = lambda: self.call("DELETE", f"/auth/v1/factors/{factor_id}", upgraded["access_token"])
        return upgraded, cleanup

    def probe(self, path: str, token: str) -> tuple[int, str]:
        """Status and body of a read, without raising."""
        request = urllib.request.Request(self.url + path, headers={"apikey": self.key, **bearer(token)})
        try:
            with urllib.request.urlopen(request, timeout=20) as response:
                return response.status, response.read().decode(errors="replace")[:300]
        except urllib.error.HTTPError as error:
            return error.code, error.read().decode(errors="replace")[:300]

    def facts(self, token: str) -> dict[str, Any]:
        """What the person belongs to and the first ingresso and StreamHub they can open."""
        user_id = self.call("GET", "/auth/v1/user", token)["id"]
        roles = self.call("GET", f"/rest/v1/memberships?select=org_id,role&user_id=eq.{user_id}", token)
        inputs = self.call("GET", "/rest/v1/inputs?select=id&limit=1", token)
        hubs = self.call("GET", "/rest/v1/streamhubs?select=id&limit=1", token)
        return {
            "roles": sorted({row["role"] for row in roles}),
            "input": inputs[0]["id"] if inputs else None,
            "hub": hubs[0]["id"] if hubs else None,
        }


PENDING_COUNTER = """
(() => {
  const host = %s;
  window.__backend = { pending: 0, seen: 0 };
  const original = window.fetch;
  window.fetch = async (...args) => {
    const url = String(args[0] instanceof Request ? args[0].url : args[0]);
    if (!url.startsWith(host)) return original(...args);
    window.__backend.pending += 1;
    window.__backend.seen += 1;
    try { return await original(...args); } finally { window.__backend.pending -= 1; }
  };
})();
"""


async def visit_all(
    context: BrowserContext,
    *,
    app_url: str,
    backend_url: str,
    storage_key: str,
    session: dict[str, Any],
    role: str,
    facts: dict[str, Any],
    shots: Path | None = None,
) -> list[dict[str, Any]]:
    """Opens every page with the given session and returns one result per page."""
    await context.add_init_script(PENDING_COUNTER % json.dumps(backend_url.rstrip("/")))
    page = await context.new_page()
    found: list[dict[str, Any]] = []
    waiting: list[Awaitable[None]] = []

    reads: list[str] = []

    async def on_response(response: Any) -> None:
        if not response.url.startswith(backend_url) or response.request.method == "OPTIONS":
            return
        if response.status < 400:
            reads.append(response.url)
            return
        try:
            body = (await response.text())[:300]
        except Exception:  # noqa: BLE001 - the body can be gone when the page moved on
            body = ""
        target = response.url[len(backend_url.rstrip("/")) :]
        kind = classify(response.status, body)
        found.append(
            {
                "kind": kind,
                "method": response.request.method,
                "target": target.split("?")[0],
                "query": target.split("?")[1][:300] if "?" in target else "",
                "status": response.status,
                "answer": body,
            }
        )

    page.on("response", lambda response: waiting.append(asyncio.ensure_future(on_response(response))))
    page.on("pageerror", lambda error: found.append({"kind": "page", "answer": str(error)[:300]}))

    await page.goto(app_url + "/auth", wait_until="domcontentloaded")
    await page.evaluate("([key, value]) => localStorage.setItem(key, value)", [storage_key, json.dumps(session)])

    results: list[dict[str, Any]] = []
    for path in PAGES.values():
        needs = "input" if "{input}" in path else "hub" if "{hub}" in path else None
        if needs and not facts.get(needs):
            results.append(
                {"role": role, "page": path, "result": "not_tested", "why": f"no {needs} visible", "issues": [], "answered": 0}
            )
            continue
        address = path.format(input=facts.get("input"), hub=facts.get("hub"))
        found.clear()
        waiting.clear()
        reads.clear()
        result = "ok"
        why = ""
        try:
            await page.goto(app_url + address, wait_until="domcontentloaded")
            # The frame of the app is drawn only for a signed-in person.
            await expect(page.locator("main")).to_be_visible(timeout=20_000)
            # No locator shows that the reads of the page are over: count them instead.
            await page.wait_for_function(
                "() => window.__backend && window.__backend.seen > 0 && window.__backend.pending === 0", timeout=20_000
            )
            await expect(page.locator("main [aria-busy='true']")).to_have_count(0)
            if path == "/mappa":
                if role == "viewer":
                    await expect(page.get_by_text("Il tuo ruolo non prevede l'accesso", exact=True)).to_be_visible()
                    await expect(page.get_by_role("region", name="Mappa delle unità", exact=True)).to_have_count(0)
                else:
                    await expect(page.get_by_role("button", name="Ricentra", exact=True)).to_be_visible()
                    await expect(page.get_by_role("button", name="Apri E2E 1 · Offline / dati fermi", exact=True)).to_be_visible()
                    if role == "operatore":
                        await expect(page.get_by_role("button", name="Apri E2E 2 · Offline / dati fermi", exact=True)).to_have_count(0)
                    else:
                        await expect(page.get_by_role("button", name="Apri E2E 2 · Offline / dati fermi", exact=True)).to_be_visible()
                        unlocated = page.get_by_role("region", name="Unità senza posizione", exact=True)
                        for name in ("E2E 3", "E2E 4", "E2E 5"):
                            await expect(unlocated.get_by_role("button").filter(has_text=name)).to_be_visible()
                        for name in ("E2E 3", "E2E 4", "E2E 5"):
                            await expect(page.get_by_role("button", name=f"Apri {name} · Offline / dati fermi", exact=True)).to_have_count(0)
            if path == "/altro/impostazioni/allarmi":
                forms = page.locator("[data-rule-form]")
                if role in ("owner", "admin"):
                    await expect(forms).to_have_count(7)
                    # The two alerts that say the system is blind have no on/off control.
                    await expect(page.locator("[data-rule-locked]")).to_have_count(2)
                    for event in ("agent.offline", "hub.unreachable"):
                        await expect(page.locator(f"[data-rule-form='{event}'] input[name='enabled']")).to_have_count(0)
                    await expect(page.locator("[data-rule-form='loss.high'] input[name='threshold']")).to_have_value("5")
                    await expect(page.locator("[data-rule-form='hub.unreachable'] input[name='duration']")).to_have_value("30")
                else:
                    await expect(forms).to_have_count(0)
                    await expect(page.get_by_text("Il tuo ruolo non prevede l'accesso a questa pagina.", exact=True)).to_be_visible()
            if path == "/dirette/{input}" and role in ("owner", "admin", "regia"):
                # The fake Agent stopped reporting long ago: controls stay visible, switched off.
                await expect(page.locator("[data-agent-offline='notice']").first).to_be_visible()
                await expect(page.get_by_text("Agent non raggiungibile: comandi non disponibili", exact=True).first).to_be_visible()
            if not re.search(re.escape(address.split("?")[0]) + r"($|\?)", page.url):
                result, why = "moved", page.url[len(app_url) :]
        except Exception as error:  # noqa: BLE001 - every failure is a line of the report
            result, why = "broken", str(error).split("\n")[0][:200]
            print(await page.locator("body").aria_snapshot())
        await asyncio.gather(*waiting, return_exceptions=True)
        issues = [dict(item) for item in found]
        if any(item["kind"] == "refused" for item in issues):
            result = "refused"
        elif result == "ok" and issues:
            result = "errors"
        if shots:
            await page.screenshot(path=str(shots / f"{role}{path.replace('/', '_').replace('{', '').replace('}', '')}.png"))
        results.append(
            {"role": role, "page": path, "result": result, "why": why, "issues": issues, "answered": len(reads)}
        )
    await page.close()
    return results


def print_report(results: list[dict[str, Any]], skipped: dict[str, str]) -> None:
    labels = {
        "ok": "ok",
        "refused": "RIFIUTATA",
        "errors": "ERRORI",
        "broken": "NON SI APRE",
        "moved": "RIMANDA ALTROVE",
        "not_tested": "non provata",
    }
    for role in ROLES:
        rows = [row for row in results if row["role"] == role]
        if role in skipped:
            print(f"\n== {role}: NON PROVATO ({skipped[role]})")
            continue
        if not rows:
            continue
        print(f"\n== {role}")
        for row in rows:
            extra = f" ({row['why']})" if row["why"] else ""
            print(f"  {labels[row['result']]:<16} {row['page']}{extra}  [{row['answered']} risposte]")
            for item in row["issues"]:
                if item["kind"] == "page":
                    print(f"      errore della pagina: {item['answer']}")
                else:
                    print(f"      {item['kind']}: {item['method']} {item['target']} -> {item['status']} {item['answer']}")
                    if item["query"]:
                        print(f"        {item['query']}")


class Fixture:
    """What this run created, so that exactly that is removed at the end."""

    def __init__(self) -> None:
        self.run = secrets.token_hex(6)
        self.org: str | None = None
        self.users: dict[str, str] = {}  # role -> user id
        self.emails: dict[str, str] = {}
        self.passwords: dict[str, str] = {}  # in memory only, never printed or written
        self.sessions: dict[str, dict[str, Any]] = {}
        self.inputs: list[str] = []


class Preparation:
    """The calls made with the service role key: accounts, the fake StreamHub, the cleanup."""

    def __init__(self, url: str, service_key: str) -> None:
        self.api = Backend(url, service_key)
        # Token of the fake Agent, in memory only: commands need an Agent that keeps reporting.
        self.sim_token = ""

    def create_user(self, fixture: Fixture, role: str) -> None:
        email = f"e2e-pages-{fixture.run}-{role}@{EMAIL_DOMAIN}"
        password = secrets.token_urlsafe(24)
        user = self.api.call(
            "POST",
            "/auth/v1/admin/users",
            body={
                "email": email,
                "password": password,
                "email_confirm": True,
                "user_metadata": {"display_name": f"E2E {role}", "locale": "it"},
            },
        )
        fixture.users[role], fixture.emails[role], fixture.passwords[role] = user["id"], email, password

    def simulated_hub(self, publishable: Backend, org: str) -> list[str]:
        """A fake StreamHub filled the way the Agent fills it; returns the ids of its ingressi."""
        token = secrets.token_hex(32)
        self.sim_token = token
        self.api.call(
            "POST",
            "/rest/v1/rpc/sim_create_hub",
            body={"_org": org, "_token_hash": hashlib.sha256(token.encode()).hexdigest()},
        )
        as_agent = {AGENT_TOKEN_HEADER: token}
        beat = publishable.call(
            "POST",
            "/rest/v1/rpc/agent_heartbeat",
            body={"agent_version": "sim", "hub_status": "ok", "hub_last_error": None, "hub_info": None},
            extra=as_agent,
        )
        if isinstance(beat, dict) and beat.get("error"):
            raise RuntimeError(f"agent_heartbeat: {beat['error']}")

        def ingresso(uid: str, index: int, live: bool) -> dict[str, Any]:
            return {
                "uid": uid,
                "hub_index": index,
                "display_name": f"E2E {index}",
                "channel_status": 2 if live else 1,
                "connection_status": 1,
                "recorder_status": 1,
                "quality": "good",
                "state": {},
                **({"lat": 41.9 + index * 0.01, "lon": 12.5 + index * 0.01} if index != 3 else {}),
            }

        synced = publishable.call(
            "POST",
            "/rest/v1/rpc/agent_sync_state",
            body={
                "poll_ok": True,
                "full": True,
                "inputs": [ingresso("e2e-1", 1, True), ingresso("e2e-2", 2, False), ingresso("e2e-3", 3, False), ingresso("e2e-4", 4, False), ingresso("e2e-5", 5, False)],
                "outputs": [
                    {"kind": "sdi", "hub_key": "1", "name": "SDI 1", "status": 2, "input_uid": "e2e-1", "lockstate": False},
                    {"kind": "ip", "hub_key": "e2e", "name": "IP 1", "status": 1, "input_uid": None, "mode": "RTMP"},
                ],
            },
            extra=as_agent,
        )
        if not isinstance(synced, dict) or synced.get("error") or not synced.get("inputs"):
            raise RuntimeError(f"agent_sync_state: {json.dumps(synced)[:200]}")
        by_uid = {row["uid"]: row["id"] for row in synced["inputs"]}
        # A disconnected unit keeps its last position, but is never a marker.
        disconnected = publishable.call("POST", "/rest/v1/rpc/agent_sync_state", body={
            "poll_ok": True, "full": False, "inputs": [{"uid": "e2e-4", "hub_index": 4, "connection_status": 0}], "outputs": []
        }, extra=as_agent)
        if disconnected.get("error"):
            raise RuntimeError(f"disconnect fixture: {disconnected['error']}")
        # Setup only: age one position beyond the ten-minute rule.
        import datetime
        old = (datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(minutes=11)).isoformat()
        self.api.call("PATCH", f"/rest/v1/input_positions?input_id=eq.{by_uid['e2e-5']}", body={"updated_at": old})
        return [by_uid[f"e2e-{i}"] for i in range(1, 6)]

    # -- cleanup ---------------------------------------------------------------------------

    def test_users(self) -> dict[str, str]:
        """Every account whose address has the pattern of this script: id -> address."""
        found: dict[str, str] = {}
        page = 1
        while True:
            answer = self.api.call("GET", f"/auth/v1/admin/users?page={page}&per_page=200")
            users = answer.get("users", []) if isinstance(answer, dict) else answer
            for user in users:
                if EMAIL_PATTERN.match(user.get("email") or ""):
                    found[user["id"]] = user["email"]
            if len(users) < 200:
                return found
            page += 1

    def remove_org(self, org: str, test_user_ids: set[str]) -> None:
        """Deletes an organization only when every member is a test account."""
        members = self.api.call("GET", f"/rest/v1/memberships?select=user_id&org_id=eq.{org}")
        strangers = [row["user_id"] for row in members if row["user_id"] not in test_user_ids]
        if strangers:
            raise RuntimeError(f"organization {org} has members that are not test accounts: left untouched")
        try:
            files = self.api.call("POST", f"/storage/v1/object/list/{PREVIEW_BUCKET}", body={"prefix": org, "limit": 1000})
            names = [f"{org}/{item['name']}" for item in files or [] if item.get("id")]
            if names:
                self.api.call("DELETE", f"/storage/v1/object/{PREVIEW_BUCKET}", body={"prefixes": names})
        except RuntimeError as error:
            print(f"ATTENZIONE: miniature dell'organizzazione di prova non controllate: {error}")
        self.api.call("DELETE", f"/rest/v1/organizations?id=eq.{org}")

    def sweep(self, fixture: Fixture | None = None) -> list[str]:
        """Removes this run's organization and accounts, plus anything an interrupted run left.

        Returns what could not be removed (empty when everything is gone)."""
        problems: list[str] = []
        try:
            users = self.test_users()
        except RuntimeError as error:
            users = {}
            problems.append(f"elenco degli account: {error}")
        if fixture:
            for role, user_id in fixture.users.items():
                users.setdefault(user_id, fixture.emails[role])
        ids = set(users)

        orgs: set[str] = {fixture.org} if fixture and fixture.org else set()
        try:
            named = self.api.call("GET", f"/rest/v1/organizations?select=id&name=like.{ORG_PREFIX}*")
            orgs |= {row["id"] for row in named}
            if ids:
                joined = self.api.call(
                    "GET", f"/rest/v1/memberships?select=org_id&user_id=in.({','.join(sorted(ids))})"
                )
                orgs |= {row["org_id"] for row in joined}
        except RuntimeError as error:
            problems.append(f"elenco delle organizzazioni: {error}")

        for org in sorted(orgs):
            try:
                self.remove_org(org, ids)
            except RuntimeError as error:
                problems.append(f"organizzazione {org}: {error}")
        for user_id, email in users.items():
            try:
                self.api.call("DELETE", f"/auth/v1/admin/users/{user_id}")
            except RuntimeError as error:
                problems.append(f"account {email}: {error}")

        # Prove it: nothing of this script may still exist.
        try:
            for org in sorted(orgs):
                if self.api.call("GET", f"/rest/v1/organizations?select=id&id=eq.{org}"):
                    problems.append(f"organizzazione {org}: esiste ancora")
            for email in self.test_users().values():
                problems.append(f"account {email}: esiste ancora")
            if ids:
                left = self.api.call("GET", f"/rest/v1/profiles?select=id&id=in.({','.join(sorted(ids))})")
                problems += [f"profilo {row['id']}: esiste ancora" for row in left]
        except RuntimeError as error:
            problems.append(f"controllo finale: {error}")
        return problems


def prepare(fixture: Fixture, setup: Preparation, backend: Backend) -> dict[str, dict[str, Any]]:
    """Builds the test organization; returns what each role can open."""
    for role in ROLES:
        setup.create_user(fixture, role)

    def enter(role: str) -> dict[str, Any]:
        session, _ = backend.sign_in(role, fixture.emails[role], fixture.passwords[role], "")
        fixture.sessions[role] = session
        return session

    # The owner creates the organization and invites the others, exactly as in the app.
    owner = enter("owner")["access_token"]
    fixture.org = backend.call(
        "POST", "/rest/v1/rpc/create_organization", owner, {"_name": f"{ORG_PREFIX}{fixture.run}"}
    )
    for role in ROLES[1:]:
        invitation = backend.call(
            "POST",
            "/rest/v1/rpc/create_invitation",
            owner,
            {"_org": fixture.org, "_email": fixture.emails[role], "_role": role},
        )
        backend.call("POST", "/rest/v1/rpc/accept_invitation", enter(role)["access_token"], {"_token": invitation["token"]})

    inputs = setup.simulated_hub(backend, fixture.org)
    fixture.inputs = inputs
    # The operatore sees only the ingressi assigned to them.
    backend.call(
        "POST",
        "/rest/v1/input_assignments",
        owner,
        {"org_id": fixture.org, "input_id": inputs[0], "user_id": fixture.users["operatore"]},
    )

    facts: dict[str, dict[str, Any]] = {}
    for role in ROLES:
        token = fixture.sessions[role]["access_token"]
        facts[role] = backend.facts(token)
        rows = backend.call("GET", f"/rest/v1/input_positions?select=input_id,lat,lon&org_id=eq.{fixture.org}", token)
        expected = set(inputs[:2] + [inputs[3]]) if role in ("owner", "admin", "regia") else {inputs[0]} if role == "operatore" else set()
        if {row["input_id"] for row in rows} != expected:
            raise RuntimeError(f"Mappa {role}: posizione non filtrata come previsto")
        print(f"Mappa {role}: lettura reale delle posizioni corretta ({len(rows)} righe); nessuna posizione vecchia.")
        facts[role]["map_inputs"] = inputs
        if facts[role]["roles"] != [role]:
            raise RuntimeError(f"{role}: the account has roles {facts[role]['roles']}")
        # Control: a read nobody may make. If it is not refused, this is not a real person's
        # session (or the Agent token became readable) and an "ok" below would mean nothing.
        status, body = backend.probe(f"/rest/v1/agents?select={FORBIDDEN_COLUMN}&limit=1", token)
        if classify(status, body) != "refused":
            raise RuntimeError(f"{role}: agents.{FORBIDDEN_COLUMN} was not refused ({status})")
    print(f"Controllo: agents.{FORBIDDEN_COLUMN} rifiutato a tutti i {len(ROLES)} ruoli.")
    return facts


async def visit_roles(
    fixture: Fixture, facts: dict[str, dict[str, Any]], *, app_url: str, backend_url: str, storage_key: str
) -> tuple[list[dict[str, Any]], dict[str, str]]:
    results: list[dict[str, Any]] = []
    skipped: dict[str, str] = {}
    shots = Path(os.environ["E2E_SHOTS"]) if os.environ.get("E2E_SHOTS") else None
    if shots:
        shots.mkdir(parents=True, exist_ok=True)

    # A stop from outside cancels only this task: the browser's own tasks stay alive, so it can
    # still be closed, and the cleanup of the database runs right after.
    loop = asyncio.get_running_loop()
    task = asyncio.current_task()
    assert task is not None
    for number in STOP_SIGNALS:
        loop.add_signal_handler(number, task.cancel)

    async def close(what: Awaitable[Any]) -> None:
        # Closing the browser must never stand between a failure and the cleanup.
        try:
            await asyncio.wait_for(asyncio.shield(what), 10)
        except BaseException:  # noqa: BLE001
            pass

    playwright = await async_playwright().start()
    browser = None
    try:
        browser = await playwright.chromium.launch(headless=True)
        for role in ROLES:
            context = await browser.new_context(viewport={"width": 1280, "height": 1800})
            try:
                results += await visit_all(
                    context,
                    app_url=app_url,
                    backend_url=backend_url,
                    storage_key=storage_key,
                    session=fixture.sessions[role],
                    role=role,
                    facts=facts[role],
                    shots=shots,
                )
            except Exception as error:  # noqa: BLE001 - a role that cannot be tested is reported, not hidden
                skipped[role] = str(error).split("\n")[0][:300]
            finally:
                await close(context.close())
    finally:
        if browser:
            await close(browser.close())
        await close(playwright.stop())
    return results, skipped


def main() -> int:
    gaps = missing_pages()
    if gaps:
        print("Pagine non coperte da questo test, aggiungile a PAGES:", ", ".join(gaps))
        return 2

    backend_url = os.environ.get("SUPABASE_URL") or os.environ.get("VITE_SUPABASE_URL") or ""
    key = os.environ.get("SUPABASE_PUBLISHABLE_KEY") or os.environ.get("VITE_SUPABASE_PUBLISHABLE_KEY") or ""
    service_key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY") or ""
    app_url = (os.environ.get("E2E_APP_URL") or "http://localhost:8080").rstrip("/")
    if not backend_url or not key or not service_key:
        print("Mancano SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY o SUPABASE_SERVICE_ROLE_KEY.")
        return 2
    storage_key = f"sb-{backend_url.split('//')[1].split('.')[0]}-auth-token"
    backend = Backend(backend_url, key)
    setup = Preparation(backend_url, service_key)

    # A stop from outside becomes an exception, so that the cleanup below still runs.
    def stop(*_: Any) -> None:
        raise KeyboardInterrupt

    for number in STOP_SIGNALS:
        signal.signal(number, stop)

    leftovers = setup.sweep()
    if leftovers:
        print("Resti di un'esecuzione precedente non rimossi, il test non parte:")
        for line in leftovers:
            print("  " + line)
        return 2

    fixture = Fixture()
    results: list[dict[str, Any]] = []
    skipped: dict[str, str] = {}
    failure = ""
    try:
        facts = prepare(fixture, setup, backend)
        print(f"Preparazione: organizzazione di prova e {len(fixture.users)} utenti temporanei creati.")
        results, skipped = asyncio.run(
            visit_roles(fixture, facts, app_url=app_url, backend_url=backend_url, storage_key=storage_key)
        )
    except (KeyboardInterrupt, asyncio.CancelledError):
        failure = "esecuzione interrotta"
    except Exception as error:  # noqa: BLE001 - reported after the cleanup
        failure = str(error).split("\n")[0][:300]
    finally:
        for number in STOP_SIGNALS:
            signal.signal(number, signal.SIG_IGN)
        problems = setup.sweep(fixture)
        if problems:
            print("\nPULIZIA INCOMPLETA:")
            for line in problems:
                print("  " + line)
        else:
            print("\nPulizia: organizzazione di prova e utenti temporanei cancellati (controllato).")

    if failure:
        print(f"\nIL TEST NON È ARRIVATO IN FONDO: {failure}")
    print_report(results, skipped)
    report = os.environ.get("E2E_REPORT")
    if report:
        Path(report).write_text(
            json.dumps({"results": results, "skipped": skipped, "failure": failure, "cleanup": problems}, indent=2)
        )
    if failure or problems or skipped:
        return 2
    if any(row["result"] in ("refused", "errors", "broken", "moved") for row in results):
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
