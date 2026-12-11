import { HEALTH_MAX_AGE_MS, Store } from "./store.js";

/** Docker HEALTHCHECK: healthy while the last successful heartbeat is recent. */
const store = new Store((process.env["STREAMPLUS_DATA_DIR"] ?? "/data").trim() || "/data");
const age = await store.healthAgeMs();
process.exit(age !== null && age <= HEALTH_MAX_AGE_MS ? 0 : 1);
