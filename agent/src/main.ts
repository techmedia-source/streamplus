import { Agent } from "./agent.js";
import { ConfigError, loadConfig } from "./config.js";
import { Logger } from "./log.js";
import { Redactor } from "./redact.js";
import { FatalError, ensureIdentity } from "./register.js";
import { Store } from "./store.js";
import { StreamPlusClient } from "./streamplus.js";
import { SupabaseWake } from "./wake.js";

/**
 * A refused registration ends the process, and Docker starts it again (`--restart
 * unless-stopped`): the wait keeps a wrong token from being tried over and over.
 */
const FATAL_HOLD_MS = 5 * 60_000;

const redactor = new Redactor();
// The secrets are known to the filter before the first line is written.
for (const name of ["STREAMHUB_API_KEY", "STREAMPLUS_ENROLL_TOKEN"]) redactor.addSecret(process.env[name]?.trim());
let log = new Logger(redactor, "info");

// No unhandled error stops the process.
process.on("uncaughtException", (error) => log.error("errore non gestito", { error }));
process.on("unhandledRejection", (reason) => log.error("errore non gestito", { error: reason }));

async function main(): Promise<void> {
  let config;
  try {
    config = loadConfig(process.env);
  } catch (error) {
    if (!(error instanceof ConfigError)) throw error;
    log.error(`Configurazione non valida: ${error.message}`, { outcome: "config_error" });
    process.exit(78);
  }
  redactor.addHost(config.hub.host);
  log = new Logger(redactor, config.logLevel);

  const store = new Store(config.dataDir);
  const api = new StreamPlusClient(config);
  let identity;
  try {
    identity = await ensureIdentity({ config, store, api, log: log.child("registrazione"), redactor });
  } catch (error) {
    if (!(error instanceof FatalError)) throw error;
    log.error(error.message, { outcome: "fatal" });
    await new Promise((resolve) => setTimeout(resolve, FATAL_HOLD_MS));
    process.exit(1);
  }
  api.setToken(identity.token);

  const agent = new Agent({
    config,
    log,
    api,
    store,
    wake: new SupabaseWake(config.streamplusUrl, config.streamplusKey),
  });
  agent.start();

  const shutdown = (signal: string) => {
    log.info("arresto richiesto", { signal });
    void agent.stop().finally(() => process.exit(0));
    setTimeout(() => process.exit(0), 8_000).unref();
  };
  process.once("SIGTERM", () => shutdown("SIGTERM"));
  process.once("SIGINT", () => shutdown("SIGINT"));
}

main().catch((error: unknown) => {
  log.error("avvio non riuscito", { error });
  process.exit(1);
});
