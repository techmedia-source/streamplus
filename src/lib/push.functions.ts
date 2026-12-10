import { createServerFn } from "@tanstack/react-start";

/**
 * The public half of the Web Push key pair: the browser needs it to subscribe. The private half
 * lives only in the secrets of the `send-push` Edge Function, never in this app.
 */
export const getPushPublicKey = createServerFn({ method: "GET" }).handler(async () => {
  const key = (process.env["VAPID_PUBLIC_KEY"] ?? "").trim();
  return { publicKey: /^[A-Za-z0-9_-]{80,100}$/.test(key) ? key : null };
});
