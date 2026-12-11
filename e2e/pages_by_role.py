"""Opens every page of the app as a real person of each role and reports every
request the database refused.

Nothing here uses the service role key: each role signs in with its own
email and password, exactly like the app does, so the answers are the ones
that person would get.

Run (the app must be running, by default on http://localhost:8080):

    E2E_OWNER_EMAIL=...     E2E_OWNER_PASSWORD=...     [E2E_OWNER_TOTP_SECRET=...]
    E2E_ADMIN_EMAIL=...     E2E_ADMIN_PASSWORD=...     [E2E_ADMIN_TOTP_SECRET=...]
    E2E_REGIA_EMAIL=...     E2E_REGIA_PASSWORD=...
    E2E_OPERATORE_EMAIL=... E2E_OPERATORE_PASSWORD=...
    python3 e2e/pages_by_role.py

Optional: E2E_VIEWER_*, E2E_APP_URL, E2E_REPORT (path of the JSON report).

Owner and admin need the authenticator code. With E2E_<ROLE>_TOTP_SECRET the
script computes it; without, the account must have no authenticator app and
the script registers a temporary one and removes it at the end.

The script only reads: it never sends a command and never changes a setting.
Exit code 1 when a request was refused or a page broke, 2 when a role could
not be tested.
"""

from __future__ import annotations

import asyncio
import base64
import hashlib
import hmac
import json
import os
import re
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
REQUIRED_ROLES = ["owner", "admin", "regia", "operatore"]
NEEDS_CODE = {"owner", "admin"}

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


class Backend:
    """The few calls the script makes itself, always with the person's own session."""

    def __init__(self, url: str, key: str) -> None:
        self.url = url.rstrip("/")
        self.key = key

    def call(self, method: str, path: str, token: str | None = None, body: Any = None) -> Any:
        request = urllib.request.Request(
            self.url + path,
            method=method,
            data=None if body is None else json.dumps(body).encode(),
            headers={
                "apikey": self.key,
                "Authorization": f"Bearer {token or self.key}",
                "Content-Type": "application/json",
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
) -> list[dict[str, Any]]:
    """Opens every page with the given session and returns one result per page."""
    await context.add_init_script(PENDING_COUNTER % json.dumps(backend_url.rstrip("/")))
    page = await context.new_page()
    found: list[dict[str, Any]] = []
    waiting: list[Awaitable[None]] = []

    async def on_response(response: Any) -> None:
        if not response.url.startswith(backend_url) or response.status < 400:
            return
        if response.request.method == "OPTIONS":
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
            results.append({"role": role, "page": path, "result": "not_tested", "why": f"no {needs} visible", "issues": []})
            continue
        address = path.format(input=facts.get("input"), hub=facts.get("hub"))
        found.clear()
        waiting.clear()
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
            if not re.search(re.escape(address.split("?")[0]) + r"($|\?)", page.url):
                result, why = "moved", page.url[len(app_url) :]
        except Exception as error:  # noqa: BLE001 - every failure is a line of the report
            result, why = "broken", str(error).split("\n")[0][:200]
        await asyncio.gather(*waiting, return_exceptions=True)
        issues = [dict(item) for item in found]
        if any(item["kind"] == "refused" for item in issues):
            result = "refused"
        elif result == "ok" and issues:
            result = "errors"
        results.append({"role": role, "page": path, "result": result, "why": why, "issues": issues})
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
            print(f"  {labels[row['result']]:<16} {row['page']}{extra}")
            for item in row["issues"]:
                if item["kind"] == "page":
                    print(f"      errore della pagina: {item['answer']}")
                else:
                    print(f"      {item['kind']}: {item['method']} {item['target']} -> {item['status']} {item['answer']}")
                    if item["query"]:
                        print(f"        {item['query']}")


async def main() -> int:
    gaps = missing_pages()
    if gaps:
        print("Pagine non coperte da questo test, aggiungile a PAGES:", ", ".join(gaps))
        return 2

    backend_url = os.environ.get("SUPABASE_URL") or os.environ.get("VITE_SUPABASE_URL") or ""
    key = os.environ.get("SUPABASE_PUBLISHABLE_KEY") or os.environ.get("VITE_SUPABASE_PUBLISHABLE_KEY") or ""
    app_url = (os.environ.get("E2E_APP_URL") or "http://localhost:8080").rstrip("/")
    if not backend_url or not key:
        print("Mancano SUPABASE_URL e SUPABASE_PUBLISHABLE_KEY.")
        return 2
    storage_key = f"sb-{backend_url.split('//')[1].split('.')[0]}-auth-token"
    backend = Backend(backend_url, key)

    results: list[dict[str, Any]] = []
    skipped: dict[str, str] = {}
    async with async_playwright() as playwright:
        browser = await playwright.chromium.launch(headless=True)
        for role in ROLES:
            prefix = f"E2E_{role.upper()}_"
            email, password = os.environ.get(prefix + "EMAIL", ""), os.environ.get(prefix + "PASSWORD", "")
            if not email or not password:
                if role in REQUIRED_ROLES:
                    skipped[role] = f"mancano {prefix}EMAIL e {prefix}PASSWORD"
                continue
            cleanup: Callable[[], None] = lambda: None
            try:
                session, cleanup = backend.sign_in(role, email, password, os.environ.get(prefix + "TOTP_SECRET", ""))
                facts = backend.facts(session["access_token"])
                if facts["roles"] != [role]:
                    raise RuntimeError(f"the account has roles {facts['roles']}, expected only {role}")
                context = await browser.new_context(viewport={"width": 1280, "height": 1800})
                try:
                    results += await visit_all(
                        context,
                        app_url=app_url,
                        backend_url=backend_url,
                        storage_key=storage_key,
                        session=session,
                        role=role,
                        facts=facts,
                    )
                finally:
                    await context.close()
            except Exception as error:  # noqa: BLE001 - a role that cannot be tested is reported, not hidden
                skipped[role] = str(error)[:300]
            finally:
                try:
                    cleanup()
                except Exception as error:  # noqa: BLE001
                    print(f"ATTENZIONE: l'app di autenticazione temporanea di {role} non è stata rimossa: {error}")
        await browser.close()

    print_report(results, skipped)
    report = os.environ.get("E2E_REPORT")
    if report:
        Path(report).write_text(json.dumps({"results": results, "skipped": skipped}, indent=2))
    if any(row["result"] in ("refused", "errors", "broken", "moved") for row in results):
        return 1
    return 2 if skipped else 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
