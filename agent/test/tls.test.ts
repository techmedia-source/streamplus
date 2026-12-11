import { execFileSync } from "node:child_process";
import { X509Certificate } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { parseHub } from "../src/config.js";
import { HubError, StreamHubClient } from "../src/streamhub.js";
import { FakeStreamHub, fakeInput } from "./fake-streamhub.js";

/** A self-signed certificate, as a StreamHub has on port 8896. */
function selfSigned(): { key: string; cert: string; fingerprint: string } {
  const dir = mkdtempSync(path.join(os.tmpdir(), "streamplus-tls-"));
  try {
    execFileSync("openssl", [
      "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", "/CN=streamhub.local",
      "-keyout", path.join(dir, "key.pem"), "-out", path.join(dir, "cert.pem"),
    ], { stdio: "ignore" });
    const cert = readFileSync(path.join(dir, "cert.pem"), "utf8");
    return { key: readFileSync(path.join(dir, "key.pem"), "utf8"), cert, fingerprint: new X509Certificate(cert).fingerprint256 };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe("HTTPS con certificato autofirmato", () => {
  let hub: FakeStreamHub;
  let fingerprint: string;
  const clients: StreamHubClient[] = [];
  const client = (pin: string | undefined) => {
    const made = new StreamHubClient(parseHub(`https://127.0.0.1:${hub.port}`, hub.apiKey, pin), { dryRun: true, onIssue: () => undefined, timeoutMs: 1_500 });
    clients.push(made);
    return made;
  };

  beforeAll(async () => {
    const tls = selfSigned();
    fingerprint = tls.fingerprint;
    hub = new FakeStreamHub({ key: tls.key, cert: tls.cert });
    hub.inputs = [fakeInput(1)];
    await hub.start();
  });
  afterAll(async () => {
    for (const made of clients) made.close();
    await hub.stop();
  });

  it("è accettato solo se l'impronta SHA-256 coincide", async () => {
    const inputs = await client(fingerprint).inputs();
    expect(inputs.map((input) => input.uid)).toEqual(["uid-in-1"]);
  });

  it("con un'impronta diversa la richiesta non parte: la api key non raggiunge quel server", async () => {
    const before = hub.calls.length;
    const wrong = "00".repeat(32);
    await expect(client(wrong).inputs()).rejects.toMatchObject({ kind: "unreachable" });
    await expect(client(wrong).inputs()).rejects.toBeInstanceOf(HubError);
    expect(hub.calls.length).toBe(before);
  });

  it("senza impronta il certificato autofirmato è rifiutato: la verifica TLS non si spegne mai", async () => {
    const before = hub.calls.length;
    await expect(client(undefined).inputs()).rejects.toMatchObject({ kind: "unreachable" });
    expect(hub.calls.length).toBe(before);
  });

  it("al massimo 4 richieste insieme verso lo stesso StreamHub", async () => {
    hub.slowMs = 120;
    const pinned = client(fingerprint);
    const started = Date.now();
    await Promise.all(Array.from({ length: 8 }, () => pinned.inputs()));
    // 8 requests of 120 ms, 4 at a time: two rounds.
    expect(Date.now() - started).toBeGreaterThanOrEqual(230);
    hub.slowMs = 0;
  });
});
