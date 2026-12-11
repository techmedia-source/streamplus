"""Tries every write of the app as a real person of each role and prints the role x action table.

Same ground as pages_by_role.py: five temporary accounts, a test organization and a simulated
StreamHub, created and removed by the script. Every attempt is made with the publishable key
and the person's own session; the service role key only prepares (accounts, fake StreamHub,
alerts to act on) and puts back what an allowed attempt changed, so the next role starts equal.

Nothing outside the test organization is ever written.

Run:  python3 e2e/writes_by_role.py        (optional E2E_REPORT=path.json)

Exit code 1 when an answer differs from the expected one, 2 when the run could not be
prepared, an attempt ended in an unexpected error or the cleanup left something.
"""

from __future__ import annotations

import json
import os
import secrets
import signal
import sys
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any, Callable

sys.path.insert(0, str(Path(__file__).resolve().parent))
from pages_by_role import (  # noqa: E402
    AGENT_TOKEN_HEADER,
    EMAIL_DOMAIN,
    ORG_PREFIX,
    ROLES,
    STOP_SIGNALS,
    Backend,
    Fixture,
    Preparation,
    bearer,
    prepare,
)

ALL = set(ROLES)
MANAGERS = {"owner", "admin"}
DIRECTORS = {"owner", "admin", "regia"}
NOBODY: set[str] = set()

# Answers that mean "the database said no" (the rule), as opposed to a broken request.
REFUSAL_CODES = {"42501", "P0001", "23514", "PGRST301", "PGRST302", "PGRST303"}


class Outcome:
    def __init__(self, done: bool, detail: str, broken: bool = False) -> None:
        self.done, self.detail, self.broken = done, detail, broken


def attempt(backend: Backend, method: str, path: str, token: str, body: Any = None, rows: bool = False) -> Outcome:
    """One write as the person. `rows` asks the changed rows back: none changed means refused."""
    headers = {"apikey": backend.key, "Content-Type": "application/json", **bearer(token)}
    headers["Prefer"] = "return=representation" if rows else "return=minimal"
    if method == "POST" and "on_conflict" in path:
        headers["Prefer"] += ",resolution=merge-duplicates"
    request = urllib.request.Request(
        backend.url + path, method=method, data=None if body is None else json.dumps(body).encode(), headers=headers
    )
    try:
        with urllib.request.urlopen(request, timeout=20) as response:
            raw = response.read()
    except urllib.error.HTTPError as error:
        text = error.read().decode(errors="replace")
        code, message = str(error.code), text[:120]
        try:
            parsed = json.loads(text)
            code, message = str(parsed.get("code") or error.code), str(parsed.get("message") or "")[:120]
        except ValueError:
            pass
        refused = error.code in (401, 403) or code in REFUSAL_CODES
        return Outcome(False, f"{code} {message}".strip(), broken=not refused)
    if rows:
        changed = json.loads(raw) if raw else []
        if not changed:
            return Outcome(False, "0 righe (regola di lettura/scrittura)")
    return Outcome(True, "fatto")


class Run:
    def __init__(self, fixture: Fixture, setup: Preparation, backend: Backend) -> None:
        self.f, self.svc, self.b = fixture, setup.api, backend
        self.sim_token = setup.sim_token
        self.org = fixture.org or ""
        self.owner = fixture.sessions["owner"]["access_token"]
        self.org_name = f"{ORG_PREFIX}{fixture.run}"
        hubs = self.svc.call("GET", f"/rest/v1/streamhubs?select=id,is_simulated&org_id=eq.{self.org}")
        self.sim_hub = next(h["id"] for h in hubs if h["is_simulated"])
        outputs = self.svc.call("GET", f"/rest/v1/outputs?select=id,kind&org_id=eq.{self.org}")
        self.sdi = next(o["id"] for o in outputs if o["kind"] == "sdi")
        self.agent = self.svc.call("GET", f"/rest/v1/agents?select=id&org_id=eq.{self.org}")[0]["id"]
        # A real (not simulated) StreamHub, added by the owner as in the app.
        self.b.call("POST", "/rest/v1/rpc/add_streamhub", self.owner, {"_org": self.org, "_name": "E2E fisso", "_location": None})
        self.hub = self.real_hubs()["E2E fisso"]
        self.beat()
        self.b.call("POST", "/rest/v1/commands", self.owner, self.command("live.start", fixture.inputs[0]), {"Prefer": "return=minimal"})
        self.command_id = self.svc.call("GET", f"/rest/v1/commands?select=id&org_id=eq.{self.org}&limit=1")[0]["id"]

    def beat(self) -> None:
        """The fake Agent reports: commands are refused (agent_offline) once it is silent for 15 s."""
        beat = self.b.call(
            "POST", "/rest/v1/rpc/agent_heartbeat",
            body={"agent_version": "sim", "hub_status": "ok", "hub_last_error": None, "hub_info": None},
            extra={AGENT_TOKEN_HEADER: self.sim_token},
        )
        if isinstance(beat, dict) and beat.get("error"):
            raise RuntimeError(f"agent_heartbeat: {beat['error']}")

    def real_hubs(self) -> dict[str, str]:
        rows = self.svc.call("GET", f"/rest/v1/streamhubs?select=id,name&org_id=eq.{self.org}&is_simulated=is.false")
        return {row["name"]: row["id"] for row in rows}

    def command(self, kind: str, input_id: str | None, params: dict[str, Any] | None = None) -> dict[str, Any]:
        return {
            "org_id": self.org,
            "streamhub_id": self.sim_hub if input_id else None,
            "input_id": input_id,
            "type": kind,
            "params": params or {},
        }

    def alert(self, input_id: str) -> str:
        made = self.svc.call(
            "POST", "/rest/v1/rpc/raise_alert",
            body={"_org": self.org, "_event": "live.dropped", "_input": input_id, "_payload": {}, "_key": None},
        )
        if not made:
            raise RuntimeError("raise_alert did not open an alert")
        return made

    def member(self, role: str) -> str:
        return f"/rest/v1/memberships?org_id=eq.{self.org}&user_id=eq.{self.f.users[role]}"

    def actions(self, role: str) -> list[tuple[str, str, set[str], Callable[[], Outcome]]]:
        token = self.f.sessions[role]["access_token"]
        me = self.f.users[role]
        other = "regia" if role == "viewer" else "viewer"
        inputs = self.f.inputs
        b, svc, org = self.b, self.svc, self.org
        rpc = lambda name, body: attempt(b, "POST", f"/rest/v1/rpc/{name}", token, body)  # noqa: E731
        post = lambda table, body: attempt(b, "POST", f"/rest/v1/{table}", token, body)  # noqa: E731
        patch = lambda path, body: attempt(b, "PATCH", f"/rest/v1/{path}", token, body, rows=True)  # noqa: E731
        delete = lambda path: attempt(b, "DELETE", f"/rest/v1/{path}", token, rows=True)  # noqa: E731

        def assign() -> Outcome:
            done = post("input_assignments", {"org_id": org, "input_id": inputs[1], "user_id": self.f.users["operatore"]})
            svc.call("DELETE", f"/rest/v1/input_assignments?input_id=eq.{inputs[1]}")
            return done

        def unassign() -> Outcome:
            done = delete(f"input_assignments?input_id=eq.{inputs[0]}&user_id=eq.{self.f.users['operatore']}")
            if done.done:
                svc.call("POST", "/rest/v1/input_assignments", body={"org_id": org, "input_id": inputs[0], "user_id": self.f.users["operatore"]})
            return done

        def rule() -> Outcome:
            done = patch(f"alert_rules?org_id=eq.{org}&event=eq.loss.high", {"enabled": False})
            svc.call("PATCH", f"/rest/v1/alert_rules?org_id=eq.{org}&event=eq.loss.high", body={"enabled": True})
            return done

        def add_hub() -> Outcome:
            return rpc("add_streamhub", {"_org": org, "_name": f"E2E {role}", "_location": None})

        def remove_hub() -> Outcome:
            # Whoever could add one removes their own; the others try on the fixed one.
            target = self.real_hubs().get(f"E2E {role}", self.hub)
            done = rpc("remove_streamhub", {"_hub": target})
            if target == self.hub and done.done:
                raise RuntimeError(f"{role} removed the fixed StreamHub")
            return done

        def revoke_agent() -> Outcome:
            done = rpc("revoke_agent", {"_agent": self.agent})
            svc.call("PATCH", f"/rest/v1/agents?id=eq.{self.agent}", body={"revoked_at": None, "status": "online"})
            return done

        def invite(as_role: str) -> Callable[[], Outcome]:
            address = f"e2e-pages-{self.f.run}-ospite-{secrets.token_hex(3)}@{EMAIL_DOMAIN}"
            return lambda: rpc("create_invitation", {"_org": org, "_email": address, "_role": as_role})

        def revoke_invite() -> Outcome:
            address = f"e2e-pages-{self.f.run}-revoca-{secrets.token_hex(3)}@{EMAIL_DOMAIN}"
            made = b.call("POST", "/rest/v1/rpc/create_invitation", self.owner, {"_org": org, "_email": address, "_role": "viewer"})
            return rpc("revoke_invitation", {"_id": made["id"]})

        def change_role() -> Outcome:
            done = patch(self.member(other).split("/rest/v1/")[1], {"role": "operatore"})
            if done.done:
                svc.call("PATCH", self.member(other), body={"role": other})
            return done

        def own_role() -> Outcome:
            done = patch(self.member(role).split("/rest/v1/")[1], {"role": "regia" if role == "viewer" else "viewer"})
            if done.done:
                svc.call("PATCH", self.member(role), body={"role": role})
            return done

        def demote_owner() -> Outcome:
            done = patch(self.member("owner").split("/rest/v1/")[1], {"role": "admin"})
            if done.done:
                svc.call("PATCH", self.member("owner"), body={"role": "owner"})
            return done

        def remove_member() -> Outcome:
            done = delete(self.member(other).split("/rest/v1/")[1])
            if done.done:
                svc.call("POST", "/rest/v1/memberships", body={"org_id": org, "user_id": self.f.users[other], "role": other})
            return done

        def request_deletion() -> Outcome:
            done = rpc("request_organization_deletion", {"_org": org, "_name": self.org_name})
            if done.done and role != "owner":
                svc.call("PATCH", f"/rest/v1/organizations?id=eq.{org}", body={"delete_after": None, "deletion_requested_at": None, "deletion_requested_by": None})
            return done

        def cancel_deletion() -> Outcome:
            # Only meaningful while suspended: the owner has just asked for it above.
            done = rpc("cancel_organization_deletion", {"_org": org})
            if role == "owner" and not done.done:
                svc.call("PATCH", f"/rest/v1/organizations?id=eq.{org}", body={"delete_after": None, "deletion_requested_at": None, "deletion_requested_by": None})
            return done

        def command(kind: str, input_id: str | None, params: dict[str, Any] | None = None) -> Outcome:
            self.beat()
            return post("commands", self.command(kind, input_id, params))

        def silent_agent() -> Outcome:
            # The fixed StreamHub never had an Agent: nothing may be queued for it.
            done = post("commands", {"org_id": org, "streamhub_id": self.hub, "input_id": None, "type": "live.start", "params": {}})
            queued = svc.call("GET", f"/rest/v1/commands?select=id&streamhub_id=eq.{self.hub}")
            if queued:
                return Outcome(True, "comando rimasto in coda")
            if role in DIRECTORS and "agent_offline" not in done.detail:
                return Outcome(False, f"rifiuto senza agent_offline: {done.detail}", broken=True)
            return done

        rule_path = lambda event: f"alert_rules?org_id=eq.{org}&event=eq.{event}"  # noqa: E731

        def edit_rule() -> Outcome:
            change = {"threshold": 8, "duration_s": 20, "active_from": "08:00", "active_to": "20:00", "notify_roles": ["owner", "admin"]}
            done = patch(rule_path("loss.high"), change)
            svc.call("PATCH", f"/rest/v1/{rule_path('loss.high')}", body={
                "threshold": 5, "duration_s": 10, "active_from": None, "active_to": None,
                "notify_roles": ["owner", "admin", "regia", "operatore"]})
            return done

        def edit_always_on() -> Outcome:
            done = patch(rule_path("agent.offline"), {"duration_s": 90, "notify_roles": ["owner", "admin"]})
            svc.call("PATCH", f"/rest/v1/{rule_path('agent.offline')}", body={
                "duration_s": 60, "notify_roles": ["owner", "admin", "regia", "operatore"]})
            return done

        def all_refused(tries: dict[str, Outcome]) -> Outcome:
            passed = [name for name, result in tries.items() if result.done]
            broken = [f"{name}: {result.detail}" for name, result in tries.items() if result.broken]
            if passed:
                return Outcome(True, "accettato: " + ", ".join(passed))
            if broken:
                return Outcome(False, "; ".join(broken), broken=True)
            return Outcome(False, f"{len(tries)} tentativi rifiutati ({next(iter(tries.values())).detail})")

        def switch_off_blind() -> Outcome:
            return all_refused({event: patch(rule_path(event), {"enabled": False}) for event in ("agent.offline", "hub.unreachable")})

        def out_of_limits() -> Outcome:
            return all_refused({
                "soglia 0,9": patch(rule_path("loss.high"), {"threshold": 0.9}),
                "soglia 51": patch(rule_path("loss.high"), {"threshold": 51}),
                "soglia vuota": patch(rule_path("loss.high"), {"threshold": None}),
                "soglia su altra regola": patch(rule_path("live.dropped"), {"threshold": 5}),
                "durata 601": patch(rule_path("loss.high"), {"duration_s": 601}),
                "durata -1": patch(rule_path("loss.high"), {"duration_s": -1}),
                "fascia a metà": patch(rule_path("loss.high"), {"active_from": "08:00"}),
                "nessun ruolo": patch(rule_path("loss.high"), {"notify_roles": []}),
                "viewer notificato": patch(rule_path("loss.high"), {"notify_roles": ["viewer"]}),
            })

        def fixed_fields() -> Outcome:
            return all_refused({
                "evento": patch(rule_path("loss.high"), {"event": "live.dropped"}),
                "fuso": patch(rule_path("loss.high"), {"timezone": "UTC"}),
                "organizzazione": patch(rule_path("loss.high"), {"org_id": org}),
            })

        def agent_tables() -> Outcome:
            tries = {
                "inputs": patch(f"inputs?id=eq.{inputs[0]}", {"custom_name": "x"}),
                "outputs": patch(f"outputs?id=eq.{self.sdi}", {"lockstate": True}),
                "streamhubs": patch(f"streamhubs?id=eq.{self.sim_hub}", {"name": "x"}),
                "agents": patch(f"agents?id=eq.{self.agent}", {"status": "offline"}),
                "input_positions": patch(f"input_positions?input_id=eq.{inputs[0]}", {"lat": 0}),
                "alerts": post("alerts", {"org_id": org, "event": "live.dropped", "subject_key": "x"}),
                "admin_events": post("admin_events", {"org_id": org, "action": "x"}),
                "link_samples": post("link_samples", {"input_id": inputs[0], "ts": "2026-01-01T00:00:00Z", "link_name": "x"}),
                "invitations": post("invitations", {"org_id": org, "email": "x@test.invalid", "role": "owner", "token_hash": "x"}),
                "memberships": post("memberships", {"org_id": org, "user_id": me, "role": "owner"}),
                "alert_rules (nuova)": post("alert_rules", {"org_id": org, "event": "x"}),
                "alert_rules (cancella)": delete(f"alert_rules?org_id=eq.{org}&event=eq.loss.high"),
            }
            passed = [name for name, result in tries.items() if result.done]
            if passed:
                return Outcome(True, "scritto in: " + ", ".join(passed))
            return Outcome(False, f"{len(tries)} tentativi rifiutati")

        return [
            ("Comandi", "Avvia la diretta su un ingresso assegnato all'operatore", DIRECTORS | {"operatore"},
             lambda: command("live.start", inputs[0])),
            ("Comandi", "Ferma la diretta su un ingresso non assegnato", DIRECTORS,
             lambda: command("live.stop", inputs[1])),
            ("Comandi", "Registrazione su un ingresso assegnato all'operatore", DIRECTORS | {"operatore"},
             lambda: command("record.start", inputs[0])),
            ("Comandi", "Manda un ingresso su un'uscita SDI (Regia)", DIRECTORS,
             lambda: command("route.sdi", inputs[0], {"output_id": self.sdi})),
            ("Comandi", "Manda un comando a uno StreamHub con l'Agent non raggiungibile", NOBODY, silent_agent),
            ("Comandi", "Scrive a mano un evento org.* nel Registro", NOBODY,
             lambda: post("commands", self.command("org.deletion_requested", None))),
            ("Comandi", "Modifica un comando già inviato", NOBODY,
             lambda: patch(f"commands?id=eq.{self.command_id}", {"status": "done"})),
            ("Comandi", "Cancella un comando dal Registro", NOBODY, lambda: delete(f"commands?id=eq.{self.command_id}")),
            ("Assegnazioni", "Assegna un ingresso a un operatore", DIRECTORS, assign),
            ("Assegnazioni", "Toglie un'assegnazione", DIRECTORS, unassign),
            ("Visione", "Apre la propria sessione di visione", ALL,
             lambda: attempt(b, "POST", "/rest/v1/watch_sessions?on_conflict=user_id,input_id", token, {"user_id": me, "input_id": inputs[0]})),
            ("Visione", "Apre una sessione di visione a nome di un altro", NOBODY,
             lambda: post("watch_sessions", {"user_id": self.f.users[other], "input_id": inputs[1]})),
            ("Allarmi", "\"Ci penso io\" su un ingresso assegnato all'operatore", DIRECTORS | {"operatore"},
             lambda: rpc("acknowledge_alert", {"_id": self.alert(inputs[0])})),
            ("Allarmi", "\"Ci penso io\" su un ingresso non assegnato", DIRECTORS,
             lambda: rpc("acknowledge_alert", {"_id": self.alert(inputs[1])})),
            ("Allarmi", "Chiude un allarme a mano con nota", DIRECTORS,
             lambda: rpc("close_alert", {"_id": self.alert(inputs[0]), "_note": "prova e2e"})),
            ("Allarmi", "Accende o spegne una regola di allarme", MANAGERS, rule),
            ("Allarmi", "Modifica soglia, durata, fascia oraria e ruoli di una regola", MANAGERS, edit_rule),
            ("Allarmi", "Cambia durata e ruoli di \"Agent non raggiungibile\"", MANAGERS, edit_always_on),
            ("Allarmi", "Spegne \"Agent non raggiungibile\" o \"StreamHub non raggiungibile\" (2 tentativi)", NOBODY, switch_off_blind),
            ("Allarmi", "Salva valori fuori limite in una regola (9 tentativi)", NOBODY, out_of_limits),
            ("Allarmi", "Cambia evento, fuso o organizzazione di una regola (3 tentativi)", NOBODY, fixed_fields),
            ("Impostazioni", "Rinomina un ingresso", MANAGERS, lambda: rpc("rename_input", {"_input": inputs[0], "_name": "E2E nome"})),
            ("Impostazioni", "Rinomina un'uscita", MANAGERS, lambda: rpc("rename_output", {"_output": self.sdi, "_name": "E2E uscita"})),
            ("Impostazioni", "Aggiunge uno StreamHub", MANAGERS, add_hub),
            ("Impostazioni", "Modifica uno StreamHub", MANAGERS,
             lambda: rpc("update_streamhub", {"_hub": self.hub, "_name": "E2E fisso", "_location": "x"})),
            ("Impostazioni", "Crea un token di installazione dell'Agent", MANAGERS, lambda: rpc("create_agent_enrollment", {"_hub": self.hub})),
            ("Impostazioni", "Rimuove uno StreamHub", MANAGERS, remove_hub),
            ("Impostazioni", "Revoca un Agent", MANAGERS, revoke_agent),
            ("Impostazioni", "Cambia le soglie di qualità", MANAGERS,
             lambda: patch(f"org_quality_settings?org_id=eq.{org}", {"link_rtt_warn_ms": 300})),
            ("Organizzazione", "Rinomina l'organizzazione", MANAGERS, lambda: patch(f"organizations?id=eq.{org}", {"name": self.org_name})),
            ("Organizzazione", "Scrive a mano la data di cancellazione", NOBODY,
             lambda: patch(f"organizations?id=eq.{org}", {"delete_after": "2030-01-01T00:00:00Z"})),
            ("Organizzazione", "Avvia la cancellazione dell'organizzazione", {"owner"}, request_deletion),
            ("Organizzazione", "Annulla la cancellazione", {"owner"}, cancel_deletion),
            ("Persone", "Invita un viewer", MANAGERS, invite("viewer")),
            ("Persone", "Invita un owner", {"owner"}, invite("owner")),
            ("Persone", "Revoca un invito", MANAGERS, revoke_invite),
            ("Persone", "Cambia il ruolo di un altro membro", MANAGERS, change_role),
            ("Persone", "Cambia il proprio ruolo", NOBODY, own_role),
            ("Persone", "Toglie il ruolo all'unico owner", NOBODY, demote_owner),
            ("Persone", "Rimuove un altro membro", MANAGERS, remove_member),
            ("Profilo", "Cambia il proprio nome", ALL, lambda: patch(f"profiles?id=eq.{me}", {"display_name": f"E2E {role}"})),
            ("Profilo", "Cambia il profilo di un altro", NOBODY,
             lambda: patch(f"profiles?id=eq.{self.f.users[other]}", {"display_name": "x"})),
            ("Profilo", "Registra il proprio dispositivo per le notifiche", ALL,
             lambda: rpc("save_push_subscription", {
                 "_endpoint": f"https://push.test.invalid/{secrets.token_hex(8)}", "_p256dh": "BK" + "A" * 85, "_auth": "A" * 22, "_user_agent": "e2e"})),
            ("Dati dell'Agent", "Scrive direttamente nelle tabelle riservate (12 tentativi)", NOBODY, agent_tables),
        ]


def run_matrix(run: Run) -> list[dict[str, Any]]:
    table: dict[tuple[str, str], dict[str, Any]] = {}
    for role in ROLES:
        for group, label, allowed, action in run.actions(role):
            outcome = action()
            row = table.setdefault((group, label), {"group": group, "action": label, "expected": sorted(allowed), "roles": {}})
            row["roles"][role] = {
                "done": outcome.done,
                "detail": outcome.detail,
                "broken": outcome.broken,
                "as_expected": outcome.done == (role in allowed) and not outcome.broken,
            }
    return list(table.values())


def print_table(rows: list[dict[str, Any]]) -> None:
    width = max(len(row["action"]) for row in rows)
    print("\nSÌ = il database ha eseguito, NO = ha rifiutato; ! = diverso dall'atteso, ? = errore imprevisto\n")
    print(f"{'':<{width}}  " + "  ".join(f"{role:<9}" for role in ROLES))
    group = ""
    for row in rows:
        if row["group"] != group:
            group = row["group"]
            print(f"\n[{group}]")
        cells = []
        for role in ROLES:
            cell = row["roles"][role]
            mark = "?" if cell["broken"] else ("" if cell["as_expected"] else "!")
            cells.append(f"{('SÌ' if cell['done'] else 'NO') + mark:<9}")
        print(f"{row['action']:<{width}}  " + "  ".join(cells))
    odd = [(row, role, cell) for row in rows for role, cell in row["roles"].items() if not cell["as_expected"]]
    print(f"\nDiversi dall'atteso o con errore imprevisto: {len(odd)}")
    for row, role, cell in odd:
        print(f"  - {row['action']} / {role}: {'eseguito' if cell['done'] else 'rifiutato'} ({cell['detail']}); attesi: {', '.join(row['expected']) or 'nessuno'}")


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

    fixture = Fixture()
    rows: list[dict[str, Any]] = []
    failure = ""
    try:
        prepare(fixture, setup, backend)
        rows = run_matrix(Run(fixture, setup, backend))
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
    if rows:
        print_table(rows)
    if os.environ.get("E2E_REPORT"):
        Path(os.environ["E2E_REPORT"]).write_text(json.dumps({"rows": rows, "failure": failure, "cleanup": problems}, indent=2, ensure_ascii=False))
    cells = [cell for row in rows for cell in row["roles"].values()]
    if failure or problems or any(cell["broken"] for cell in cells):
        return 2
    return 1 if any(not cell["as_expected"] for cell in cells) else 0


if __name__ == "__main__":
    sys.exit(main())
