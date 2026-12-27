import { buildAuthHeaders } from '../sync/syncClient';

function baseUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = window.atob(base64);
  const buffer = new ArrayBuffer(raw.length);
  const output = new Uint8Array(buffer);
  for (let i = 0; i < raw.length; i += 1) {
    output[i] = raw.charCodeAt(i);
  }
  return output;
}

export function isWebPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

export async function fetchPushPublicKey(
  serverUrl: string,
): Promise<{ configured: boolean; publicKey: string }> {
  const res = await fetch(`${baseUrl(serverUrl)}/api/push/public-key`, {
    credentials: 'include',
    headers: buildAuthHeaders(),
  });
  if (!res.ok) return { configured: false, publicKey: '' };
  return (await res.json()) as { configured: boolean; publicKey: string };
}

export async function subscribeToWebPush(
  serverUrl: string,
  csrfToken: string,
): Promise<{ ok: boolean; reason?: string }> {
  if (!isWebPushSupported()) return { ok: false, reason: 'unsupported' };
  if (Notification.permission !== 'granted') return { ok: false, reason: 'permission' };

  const keyInfo = await fetchPushPublicKey(serverUrl);
  if (!keyInfo.configured || !keyInfo.publicKey) {
    return { ok: false, reason: 'server_unconfigured' };
  }

  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(keyInfo.publicKey),
    });
  }

  const json = sub.toJSON();
  if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
    return { ok: false, reason: 'invalid_subscription' };
  }

  const res = await fetch(`${baseUrl(serverUrl)}/api/push/subscribe`, {
    method: 'POST',
    headers: buildAuthHeaders({
      'Content-Type': 'application/json',
      'X-CSRF-Token': csrfToken,
    }),
    credentials: 'include',
    body: JSON.stringify({
      endpoint: json.endpoint,
      keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
    }),
  });
  return { ok: res.ok, reason: res.ok ? undefined : `http_${res.status}` };
}

export async function unsubscribeFromWebPush(
  serverUrl: string,
  csrfToken?: string,
): Promise<void> {
  if (!isWebPushSupported()) return;
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (!sub) return;
    const endpoint = sub.endpoint;
    if (csrfToken) {
      await fetch(`${baseUrl(serverUrl)}/api/push/unsubscribe`, {
        method: 'DELETE',
        headers: buildAuthHeaders({
          'Content-Type': 'application/json',
          'X-CSRF-Token': csrfToken,
        }),
        credentials: 'include',
        body: JSON.stringify({ endpoint }),
      }).catch(() => undefined);
    }
    await sub.unsubscribe().catch(() => undefined);
  } catch {
    // ignore cleanup failures when offline
  }
}

export async function sendServerTestPush(
  serverUrl: string,
  csrfToken: string,
): Promise<{ sent: number; configured: boolean }> {
  const res = await fetch(`${baseUrl(serverUrl)}/api/push/test`, {
    method: 'POST',
    headers: buildAuthHeaders({ 'X-CSRF-Token': csrfToken }),
    credentials: 'include',
  });
  if (!res.ok) return { sent: 0, configured: false };
  return (await res.json()) as { sent: number; configured: boolean };
}
