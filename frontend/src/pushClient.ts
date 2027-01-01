export interface PushDeviceSubscription {
  endpoint: string;
  keys: { p256dh: string; auth: string };
  expirationTime: number | null;
}

export function isIosHomeScreenRequired(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ios = /iPhone|iPad|iPod/i.test(navigator.userAgent);
  const installed =
    ('standalone' in navigator && Boolean((navigator as Navigator & { standalone?: boolean }).standalone)) ||
    window.matchMedia('(display-mode: standalone)').matches;
  return ios && !installed;
}

export function supportsWebPush(): boolean {
  return typeof window !== 'undefined' &&
    'Notification' in window &&
    'serviceWorker' in navigator &&
    'PushManager' in window;
}

export function decodeVapidPublicKey(value: string): ArrayBuffer {
  const padding = '='.repeat((4 - (value.length % 4)) % 4);
  const base64 = (value + padding).replace(/-/g, '+').replace(/_/g, '/');
  const binary = window.atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes.buffer;
}

export async function getCurrentPushSubscription(): Promise<PushSubscription | null> {
  if (!supportsWebPush()) return null;
  const registration = await navigator.serviceWorker.getRegistration('/');
  return registration?.pushManager.getSubscription() ?? null;
}

export async function subscribeCurrentDevice(publicKey: string): Promise<PushDeviceSubscription> {
  if (!supportsWebPush()) throw new Error('This browser does not support Web Push.');
  if (isIosHomeScreenRequired()) {
    throw new Error('On iPhone or iPad, add eSokoko to the Home Screen before enabling notifications.');
  }
  const permission = await window.Notification.requestPermission();
  if (permission !== 'granted') throw new Error(
    permission === 'denied'
      ? 'Browser notification permission is denied. Change it in browser settings to enable push.'
      : 'Browser notification permission was not granted.'
  );
  const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  await navigator.serviceWorker.ready;
  const subscription = await registration.pushManager.getSubscription() ??
    await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: decodeVapidPublicKey(publicKey),
    });
  const serialized = subscription.toJSON();
  if (!serialized.endpoint || !serialized.keys?.p256dh || !serialized.keys.auth) {
    throw new Error('The browser returned an incomplete push subscription.');
  }
  return {
    endpoint: serialized.endpoint,
    keys: { p256dh: serialized.keys.p256dh, auth: serialized.keys.auth },
    expirationTime: subscription.expirationTime,
  };
}

export async function unsubscribeCurrentDevice(): Promise<string | null> {
  const subscription = await getCurrentPushSubscription();
  if (!subscription) return null;
  const endpoint = subscription.endpoint;
  const removed = await subscription.unsubscribe();
  if (!removed) throw new Error('The browser could not remove this device subscription.');
  return endpoint;
}
