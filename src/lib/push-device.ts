import { supabase } from "@/integrations/supabase/client";

import { applicationServerKey, PUSH_WORKER_PATH, subscribedWithKey, type PushEnvironment } from "./push";

/** What this browser offers for notifications, read in the browser only. */
export function readPushEnvironment(): PushEnvironment {
  const ua = navigator.userAgent;
  const isIos =
    /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const isStandalone =
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  let inFrame = true;
  try {
    inFrame = window.self !== window.top;
  } catch {
    inFrame = true;
  }
  return {
    hasServiceWorker: "serviceWorker" in navigator,
    hasPushManager: "PushManager" in window,
    hasNotification: "Notification" in window,
    isIos,
    isStandalone,
    inFrame,
    permission: "Notification" in window ? Notification.permission : "default",
  };
}

async function registration(): Promise<ServiceWorkerRegistration | undefined> {
  if (!("serviceWorker" in navigator)) return undefined;
  return navigator.serviceWorker.getRegistration(PUSH_WORKER_PATH);
}

/** Address of this device's notifications, when they are on. */
export async function currentPushEndpoint(): Promise<string | null> {
  const existing = await registration();
  const subscription = await existing?.pushManager.getSubscription();
  return subscription?.endpoint ?? null;
}

/**
 * Turns notifications on for this device: asks the person, subscribes the browser with the
 * server key and saves the device for the signed-in user. Throws `push_denied` when refused.
 */
export async function enablePush(publicKey: string): Promise<string> {
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw { code: "push_denied" };
  await navigator.serviceWorker.register(PUSH_WORKER_PATH);
  const ready = await navigator.serviceWorker.ready;
  let held = await ready.pushManager.getSubscription();
  if (held && !subscribedWithKey(held.options.applicationServerKey, publicKey)) {
    // Made with another server key: the sender cannot reach it, so forget it and subscribe again.
    await supabase.from("push_subscriptions").delete().eq("endpoint", held.endpoint);
    await held.unsubscribe();
    held = null;
  }
  const subscription =
    held ??
    (await ready.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: applicationServerKey(publicKey),
    }));
  const json = subscription.toJSON();
  const { error } = await supabase.rpc("save_push_subscription", {
    _endpoint: subscription.endpoint,
    _p256dh: json.keys?.["p256dh"] ?? "",
    _auth: json.keys?.["auth"] ?? "",
    _user_agent: navigator.userAgent,
  });
  if (error) {
    await subscription.unsubscribe().catch(() => undefined);
    throw error;
  }
  return subscription.endpoint;
}

/** Turns notifications off for this device and forgets it. */
export async function disablePush(): Promise<void> {
  const existing = await registration();
  const subscription = await existing?.pushManager.getSubscription();
  if (subscription) {
    const { error } = await supabase.from("push_subscriptions").delete().eq("endpoint", subscription.endpoint);
    if (error) throw error;
    await subscription.unsubscribe();
  }
  await existing?.unregister();
}
