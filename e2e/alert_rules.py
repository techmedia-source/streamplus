"""Checks the alert rules and the "agent_offline" refusal on the real database, as real people.

Same ground as pages_by_role.py: five temporary accounts and a test organization, created and
removed by the script. Changes are made with the person's own session; the service role key
only prepares (accounts, the fake StreamHub, registering a test Agent the way the owner's
`register-agent` function does) and cleans up. The Agent side uses the Agent interface with
its own token. Nothing outside the test organization is written.

Checks: limits and locked rules, the log of every change (who, before, after), a command
refused once the Agent is silent, "StreamHub non raggiungibile" opening within duration + 10 s
and closing, and its closure with a reason when the Agent is revoked or the StreamHub removed.

Run:  python3 e2e/alert_rules.py

Exit code 1 when a check fails, 2 when the run could not be prepared or cleaned up.
"""

from __future__ import annotations

import json
import os
import re
import signal
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent))
from pages_by_role import (  # noqa: E402
    AGENT_TOKEN_HEADER,
    STOP_SIGNALS,
    Backend,
    Fixture,
    Preparation,
    bearer,
    prepare,
)

EVENT = "hub.unreachable"
BEAT_S = 2.5  # the real Agent reports every 5 s; the limit of the interface is 30 a minute
OPEN_MARGIN_S = 10


class Checks:
    def __init__(self) -> None:
        self.rows: list[tuple[bool, str, str]] = []

    def add(self, ok: bool, what: str, detail: str = "") -> bool:
        self.rows.append((bool(ok), what, detail))
        print(f"  {'OK ' if ok else 'NO '} {what}{': ' + detail if detail else ''}", flush=True)
        return bool(ok)

    @property
    def failed(self) -> int:
        return sum(1 for ok, _, _ in self.rows if not ok)


def refusal(backend: Backend, method: str, path: str, token: str, body: Any) -> str:
    """The database's answer to a write: '' when it was done, else 'code message'."""
    request = urllib.request.Request(
        backend.url + path, method=method, data=json.dumps(body).encode(),
        headers={"apikey": backend.key, "Content-Type": "application/json", "Prefer": "return=representation", **bearer(token)},
    )
    try:
        with urllib.request.urlopen(request, timeout=20) as response:
            rows = json.loads(response.read() or b"[]")
            return "" if rows else "0 righe"
    except urllib.error.HTTPError as error:
        text = error.read().decode(errors="replace")
        try:
            parsed = json.loads(text)
            return f"{parsed.get('code')} {parsed.get('message')}"[:160]
        except ValueError:
            return f"{error.code} {text[:120]}"


class Scenario:
    def __init__(self, fixture: Fixture, setup: Preparation, backend: Backend, checks: Checks) -> None:
        self.f, self.svc, self.b, self.c = fixture, setup.api, backend, checks
        self.sim_token = setup.sim_token
        self.org = fixture.org or ""
        self.token = {role: session["access_token"] for role, session in fixture.sessions.items()}

    # -- helpers ---------------------------------------------------------------------------

    def rule(self, event: str) -> dict[str, Any]:
        return self.b.call("GET", f"/rest/v1/alert_rules?select=*&org_id=eq.{self.org}&event=eq.{event}", self.token["owner"])[0]

    def patch_rule(self, role: str, event: str, body: dict[str, Any]) -> str:
        return refusal(self.b, "PATCH", f"/rest/v1/alert_rules?org_id=eq.{self.org}&event=eq.{event}", self.token[role], body)

    def log(self, action: str) -> list[dict[str, Any]]:
        return self.b.call("POST", "/rest/v1/rpc/list_admin_log", self.token["owner"], {"_org": self.org, "_action": action, "_limit": 50})

    def beat(self, agent_token: str, status: str) -> None:
        answer = self.b.call(
            "POST", "/rest/v1/rpc/agent_heartbeat",
            body={"agent_version": "e2e", "hub_status": status, "hub_last_error": None if status == "ok" else "e2e", "hub_info": None},
            extra={AGENT_TOKEN_HEADER: agent_token},
        )
        if not isinstance(answer, dict) or not answer.get("ok"):
            raise RuntimeError(f"agent_heartbeat: {json.dumps(answer)[:160]}")

    def alerts(self, role: str, hub: str | None = None, open_only: bool = True) -> list[dict[str, Any]]:
        path = f"/rest/v1/alerts?select=id,opened_at,resolved_at,resolved_by,close_note,notify_roles,subject_key,streamhub_label&org_id=eq.{self.org}&event=eq.{EVENT}&order=opened_at.desc"
        if open_only:
            path += "&resolved_at=is.null"
        rows = self.b.call("GET", path, self.token[role])
        return [row for row in rows if hub is None or row["subject_key"] == hub]

    def register(self, hub: str, enrollment: str) -> str:
        """Preparation: what the owner's register-agent function does with the one-time token."""
        made = self.svc.call("POST", "/rest/v1/rpc/register_agent", body={"_token": enrollment, "_version": "e2e", "_ip": None})
        if not made.get("ok"):
            raise RuntimeError(f"register_agent: {made.get('error')}")
        return made["token"]

    def classification(self) -> None:
        """One place says which events last: every rule event and every event the app knows is in it."""
        print("\nClassificazione degli eventi (alert_event_kinds)", flush=True)
        kinds = {
            row["event"]: row["lasting"]
            for row in self.b.call("GET", "/rest/v1/alert_event_kinds?select=event,lasting", self.token["regia"])
        }
        self.c.add(bool(kinds) and all(isinstance(v, bool) for v in kinds.values()), "la regia legge la classificazione", f"{len(kinds)} eventi")
        viewer = self.b.call("GET", "/rest/v1/alert_event_kinds?select=event", self.token["viewer"])
        self.c.add(len(viewer) == len(kinds), "il viewer legge la stessa classificazione", f"{len(viewer)} eventi")
        rules = {row["event"] for row in self.b.call("GET", f"/rest/v1/alert_rules?select=event&org_id=eq.{self.org}", self.token["owner"])}
        missing = sorted(rules - kinds.keys())
        self.c.add(bool(rules) and not missing, "ogni evento delle regole è classificato", "alert_event_unclassified " + ",".join(missing) if missing else f"{len(rules)} regole")
        source = (Path(__file__).resolve().parent.parent / "src/lib/alerts.ts").read_text()
        block = re.search(r"export const ALERT_EVENT = \{(.*?)\} as const", source, re.S)
        app = set(re.findall(r':\s*"([a-z_.]+)"', block.group(1))) if block else set()
        self.c.add(bool(app) and app == set(kinds), "l'app e la tabella conoscono gli stessi eventi",
                   "" if app == set(kinds) else f"solo app: {sorted(app - kinds.keys())}, solo tabella: {sorted(kinds.keys() - app)}")
        lasting = sorted(event for event, value in kinds.items() if value)
        self.c.add(lasting == sorted(["unit.disconnected", "loss.high", "output.error", "agent.offline", "hub.unreachable"]),
                   "durano i cinque eventi decisi", ", ".join(lasting))
        for role in ("owner", "admin"):
            added = refusal(self.b, "POST", "/rest/v1/alert_event_kinds", self.token[role], {"event": "zz.e2e", "lasting": True})
            changed = refusal(self.b, "PATCH", "/rest/v1/alert_event_kinds?event=eq.live.dropped", self.token[role], {"lasting": True})
            removed = refusal(self.b, "DELETE", "/rest/v1/alert_event_kinds?event=eq.live.dropped", self.token[role], None)
            self.c.add(all(answer.startswith("42501") for answer in (added, changed, removed)),
                       f"{role} non può scrivere la classificazione", f"{added[:5]} {changed[:5]} {removed[:5]}")
        after = {row["event"]: row["lasting"] for row in self.b.call("GET", "/rest/v1/alert_event_kinds?select=event,lasting", self.token["regia"])}
        self.c.add(after == kinds, "la classificazione è rimasta uguale")

    def unreachable_until_open(self, agent_token: str, hub: str, duration: int, label: str) -> bool:
        """Reports the StreamHub unreachable until the alert opens; True when on time."""
        started = time.monotonic()
        early = False
        while True:
            self.beat(agent_token, "unreachable")
            elapsed = time.monotonic() - started
            if self.alerts("owner", hub):
                early = elapsed < duration - 1
                on_time = elapsed <= duration + OPEN_MARGIN_S
                self.c.add(not early, f"{label}: nessun allarme prima della durata impostata ({duration} s)")
                return self.c.add(on_time, f"{label}: allarme aperto entro durata + {OPEN_MARGIN_S} s", f"aperto dopo {elapsed:.1f} s, limite {duration + OPEN_MARGIN_S} s")
            if elapsed > duration + OPEN_MARGIN_S + 5:
                return self.c.add(False, f"{label}: allarme aperto entro durata + {OPEN_MARGIN_S} s", f"non aperto dopo {elapsed:.1f} s")
            time.sleep(BEAT_S)

    # -- checks ----------------------------------------------------------------------------

    def limits_and_log(self) -> None:
        print("\nRegole: limiti, regole sempre attive, Registro")
        c = self.c
        seeded = self.rule(EVENT)
        c.add(seeded["enabled"] and seeded["duration_s"] == 30 and seeded["notify_roles"] == ["owner", "admin", "regia"],
              "nuova regola \"StreamHub non raggiungibile\": attiva, 30 s, owner/admin/regia",
              f"{seeded['enabled']}, {seeded['duration_s']} s, {seeded['notify_roles']}")
        for role in ("regia", "operatore", "viewer"):
            answer = self.patch_rule(role, "loss.high", {"duration_s": 15})
            c.add(answer != "", f"{role}: modifica di una regola rifiutata dal database", answer)
        c.add(self.rule("loss.high")["duration_s"] == 10, "dopo i rifiuti la regola è invariata")
        for label, event, body in (
            ("soglia 0,9 %", "loss.high", {"threshold": 0.9}),
            ("soglia 50,1 %", "loss.high", {"threshold": 50.1}),
            ("durata 601 s", "loss.high", {"duration_s": 601}),
            ("durata -1 s", "live.dropped", {"duration_s": -1}),
        ):
            answer = self.patch_rule("owner", event, body)
            c.add(answer.startswith("23514"), f"owner: {label} rifiutata", answer)
        for label, body in (("soglia 1 %", {"threshold": 1}), ("soglia 50 %", {"threshold": 50}), ("durata 0 s", {"duration_s": 0}), ("durata 600 s", {"duration_s": 600})):
            c.add(self.patch_rule("admin", "loss.high", body) == "", f"admin: {label} accettata")
        for event in ("agent.offline", EVENT):
            answer = self.patch_rule("owner", event, {"enabled": False})
            c.add("rule_cannot_be_disabled" in answer, f"owner: spegnere {event} rifiutato", answer)
            c.add(self.patch_rule("admin", event, {"duration_s": 45, "notify_roles": ["owner", "admin"]}) == "", f"admin: durata e ruoli di {event} modificati")
        self.patch_rule("owner", EVENT, {"duration_s": 30, "notify_roles": ["owner", "admin", "regia"]})

        before = self.rule("live.dropped")
        change = {"enabled": False, "duration_s": 20, "active_from": "22:00", "active_to": "06:00", "notify_roles": ["owner", "regia"]}
        c.add(self.patch_rule("owner", "live.dropped", change) == "", "owner: regola modificata (stato, durata, fascia, ruoli)")
        rows = [row for row in self.log("alert_rule.updated") if row["subject_label"] == "live.dropped"]
        newest = rows[0] if rows else {}
        c.add(bool(rows) and newest.get("actor_id") == self.f.users["owner"], "Registro: riga con chi ha modificato", str(newest.get("user_name")))
        c.add(bool(newest.get("created_at")), "Registro: riga con quando", str(newest.get("created_at")))
        expected_before = {"enabled": before["enabled"], "duration_s": before["duration_s"], "notify_roles": before["notify_roles"]}
        expected_after = {"enabled": False, "duration_s": 20, "active_from": "22:00", "active_to": "06:00", "notify_roles": ["owner", "regia"]}
        c.add(newest.get("before") == expected_before, "Registro: valore prima", json.dumps(newest.get("before"), ensure_ascii=False))
        c.add(newest.get("after") == expected_after, "Registro: valore dopo", json.dumps(newest.get("after"), ensure_ascii=False))
        by_admin = [row for row in self.log("alert_rule.updated") if row["actor_id"] == self.f.users["admin"]]
        c.add(len(by_admin) >= 6, "Registro: anche le modifiche dell'admin sono scritte a suo nome", f"{len(by_admin)} righe")
        count = len(self.log("alert_rule.updated"))
        self.patch_rule("owner", "live.dropped", change)
        c.add(len(self.log("alert_rule.updated")) == count, "Registro: salvare senza cambiare nulla non scrive righe")

    def silent_agent(self) -> None:
        print("\nComandi con Agent non raggiungibile")
        c = self.c
        command = {"org_id": self.org, "streamhub_id": None, "input_id": self.f.inputs[0], "type": "live.start", "params": {}}
        hub = self.svc.call("GET", f"/rest/v1/streamhubs?select=id&org_id=eq.{self.org}&is_simulated=is.true")[0]["id"]
        command["streamhub_id"] = hub
        count = lambda: len(self.svc.call("GET", f"/rest/v1/commands?select=id&org_id=eq.{self.org}"))  # noqa: E731
        self.beat(self.sim_token, "ok")
        c.add(refusal(self.b, "POST", "/rest/v1/commands", self.token["owner"], command) == "", "Agent che risponde: il comando viene accettato")
        accepted = count()
        print("  ... l'Agent finto tace per 16 secondi", flush=True)
        time.sleep(16)
        for role in ("owner", "regia", "operatore"):
            answer = refusal(self.b, "POST", "/rest/v1/commands", self.token[role], command)
            c.add("agent_offline" in answer, f"Agent muto da oltre 15 s: comando di {role} rifiutato con agent_offline", answer)
        c.add(count() == accepted, "nessun comando rifiutato è rimasto in coda", f"{count()} comandi, come prima")
        self.beat(self.sim_token, "ok")
        c.add(refusal(self.b, "POST", "/rest/v1/commands", self.token["owner"], command) == "", "Agent tornato: il comando viene di nuovo accettato")

    def hub_unreachable(self) -> None:
        print("\n\"StreamHub non raggiungibile\": apertura, chiusura, motivo")
        c, owner = self.c, self.token["owner"]
        made = self.b.call("POST", "/rest/v1/rpc/add_streamhub", owner, {"_org": self.org, "_name": "E2E irraggiungibile", "_location": None})
        hub = made["streamhub_id"]
        agent_token = self.register(hub, made["token"])
        self.beat(agent_token, "ok")
        c.add(not self.alerts("owner", hub), "StreamHub raggiungibile: nessun allarme")

        # 1. Default duration (30 s): opens within duration + 10 s, closes when reachable again.
        self.unreachable_until_open(agent_token, hub, 30, "durata predefinita 30 s")
        opened = self.alerts("owner", hub)
        c.add(len(opened) == 1 and opened[0]["notify_roles"] == ["owner", "admin", "regia"], "un solo allarme, per owner, admin e regia")
        c.add(len(self.alerts("regia", hub)) == 1 and not self.alerts("operatore", hub) and not self.alerts("viewer", hub),
              "lo vedono owner e regia; operatore e viewer no")
        for _ in range(3):
            self.beat(agent_token, "unreachable")
        c.add(len(self.alerts("owner", hub)) == 1, "finché dura non se ne apre un secondo")
        self.beat(agent_token, "ok")
        closed = self.alerts("owner", hub, open_only=False)
        c.add(not self.alerts("owner", hub) and closed[0]["resolved_at"] and closed[0]["close_note"] is None,
              "StreamHub di nuovo raggiungibile: l'allarme si chiude da solo al primo contatto")

        # 2. A changed duration is the one applied; revoking the Agent closes with its reason.
        c.add(self.patch_rule("owner", EVENT, {"duration_s": 5}) == "", "owner porta la durata a 5 s")
        self.unreachable_until_open(agent_token, hub, 5, "durata modificata 5 s")
        agent = self.svc.call("GET", f"/rest/v1/agents?select=id&streamhub_id=eq.{hub}")[0]["id"]
        self.b.call("POST", "/rest/v1/rpc/revoke_agent", owner, {"_agent": agent})
        last = self.alerts("owner", hub, open_only=False)[0]
        c.add(last["resolved_at"] and last["close_note"] == "agent_revoked", "Agent revocato: allarme chiuso con il motivo", str(last["close_note"]))
        rows = self.log("alert.closed")
        c.add(bool(rows) and rows[0]["after"] == {"alert": EVENT, "reason": "agent_revoked"} and rows[0]["actor_id"] == self.f.users["owner"]
              and rows[0]["subject_label"] == "E2E irraggiungibile",
              "Registro: chiusura con motivo \"Agent revocato\" e chi l'ha provocata", json.dumps(rows[0]["after"] if rows else None))

        # 3. Removing the StreamHub closes with its reason.
        again = self.b.call("POST", "/rest/v1/rpc/create_agent_enrollment", owner, {"_hub": hub})
        agent_token = self.register(hub, again["token"])
        self.unreachable_until_open(agent_token, hub, 5, "nuovo Agent, durata 5 s")
        self.b.call("POST", "/rest/v1/rpc/remove_streamhub", owner, {"_hub": hub})
        last = self.alerts("owner", hub, open_only=False)[0]
        c.add(last["resolved_at"] and last["close_note"] == "streamhub_removed", "StreamHub rimosso: allarme chiuso con il motivo", str(last["close_note"]))
        rows = self.log("alert.closed")
        c.add(len(rows) == 2 and rows[0]["after"] == {"alert": EVENT, "reason": "streamhub_removed"},
              "Registro: chiusura con motivo \"StreamHub rimosso\"", json.dumps(rows[0]["after"] if rows else None))
        c.add(not self.alerts("owner"), "nessun allarme \"StreamHub non raggiungibile\" rimasto aperto")


def main() -> int:
    url = os.environ.get("SUPABASE_URL") or os.environ.get("VITE_SUPABASE_URL") or ""
    key = os.environ.get("SUPABASE_PUBLISHABLE_KEY") or os.environ.get("VITE_SUPABASE_PUBLISHABLE_KEY") or ""
    service_key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY") or ""
    if not url or not key or not service_key:
        print("Mancano SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY o SUPABASE_SERVICE_ROLE_KEY.")
        return 2
    backend, setup = Backend(url, key), Preparation(url, service_key)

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

    fixture, checks, failure = Fixture(), Checks(), ""
    try:
        prepare(fixture, setup, backend)
        scenario = Scenario(fixture, setup, backend, checks)
        scenario.classification()
        scenario.limits_and_log()
        scenario.silent_agent()
        scenario.hub_unreachable()
    except KeyboardInterrupt:
        failure = "esecuzione interrotta"
    except Exception as error:  # noqa: BLE001 - reported after the cleanup
        failure = str(error).split("\n")[0][:300]
    finally:
        for number in STOP_SIGNALS:
            signal.signal(number, signal.SIG_IGN)
        problems = setup.sweep(fixture)
        print("\nPULIZIA INCOMPLETA:\n  " + "\n  ".join(problems) if problems else
              "\nPulizia: organizzazione di prova e utenti temporanei cancellati (controllato).")
    if failure:
        print(f"\nIL TEST NON È ARRIVATO IN FONDO: {failure}")
    print(f"\nControlli: {len(checks.rows)}, falliti: {checks.failed}")
    if failure or problems:
        return 2
    return 1 if checks.failed else 0


if __name__ == "__main__":
    sys.exit(main())
