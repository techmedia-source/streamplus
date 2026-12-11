import { Backoff } from "./backoff.js";
import type { Config } from "./config.js";
import type { Logger } from "./log.js";
import type { Redactor } from "./redact.js";
import type { Identity, Store } from "./store.js";
import { ApiError, type StreamPlusClient } from "./streamplus.js";
import { AGENT_VERSION } from "./version.js";

/** The Agent cannot go on: the message says what the person must do. */
export class FatalError extends Error {}

export const NEW_COMMAND = "generare un nuovo comando dalla procedura guidata di StreamPlus (Impostazioni → StreamHub)";

/** Codes after which the one-time token will never work again. */
const TOKEN_REFUSED = new Set(["unauthorized", "token_used", "token_expired", "token_revoked", "invalid_enroll_token"]);

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * The saved identity, or a new registration with the one-time token. Once registered the
 * permanent token lives only in /data/agent.json (600) and STREAMPLUS_ENROLL_TOKEN is ignored.
 */
export async function ensureIdentity(deps: {
  config: Config;
  store: Store;
  api: StreamPlusClient;
  log: Logger;
  redactor: Redactor;
  backoff?: Backoff;
  wait?: (ms: number) => Promise<void>;
}): Promise<Identity> {
  const { config, store, api, log, redactor } = deps;
  const backoff = deps.backoff ?? new Backoff();
  const wait = deps.wait ?? sleep;

  const saved = await store.loadIdentity();
  if (saved) {
    redactor.addSecret(saved.token);
    log.info("identità trovata: registrazione non necessaria", { agent_id: saved.agent_id });
    return saved;
  }
  if (!config.enrollToken) {
    throw new FatalError(`Agent non registrato e STREAMPLUS_ENROLL_TOKEN assente: ${NEW_COMMAND}`);
  }
  for (;;) {
    const started = Date.now();
    try {
      const identity = await api.register(config.enrollToken, AGENT_VERSION);
      redactor.addSecret(identity.token);
      await store.saveIdentity(identity);
      log.info("Agent registrato", { agent_id: identity.agent_id, duration_ms: Date.now() - started, outcome: "ok" });
      return identity;
    } catch (error) {
      if (error instanceof ApiError) {
        if (TOKEN_REFUSED.has(error.code)) {
          throw new FatalError(`Token di registrazione non valido, scaduto o già usato (${error.code}): ${NEW_COMMAND}`);
        }
        if (error.code === "forbidden" || error.code === "organization_suspended" || error.code === "org_suspended") {
          throw new FatalError(`Registrazione rifiutata (${error.code}): l'organizzazione è sospesa o lo StreamHub non è più valido`);
        }
        if (error.code === "invalid_api_key") {
          throw new FatalError("STREAMPLUS_KEY rifiutata da StreamPlus: copiare di nuovo la chiave dalla procedura guidata");
        }
      }
      const delay = backoff.next();
      log.warn("registrazione non riuscita: nuovo tentativo", {
        outcome: error instanceof Error ? error.message : "error",
        retry_in_ms: delay,
      });
      await wait(delay);
    }
  }
}
