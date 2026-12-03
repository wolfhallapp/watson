// Which device a connection comes from (front-door step 3, 12/3/2026).
// Horace's answer 1C: approvals count only from his PC. The Oracle listens on 127.0.0.1, so a page opened on the
// PC reaches it straight over loopback, while a phone comes in through the Cloudflare tunnel, which runs on this
// PC too (so it is also loopback) but always adds its forwarding headers. A PC connection is therefore loopback,
// addressed to localhost, with no forwarding header at all. The page itself never gets a say.

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);
const FORWARD_HEADERS = ['cf-connecting-ip', 'cf-ray', 'cf-ipcountry', 'x-forwarded-for', 'x-forwarded-host', 'x-forwarded-proto', 'x-real-ip', 'forwarded', 'cdn-loop'];

/** True only for a request made on the PC itself (not through the tunnel). */
export function isPcRequest(req) {
  if (!req?.socket || !LOOPBACK.has(String(req.socket.remoteAddress || ''))) return false;
  const h = req.headers || {};
  if (FORWARD_HEADERS.some((k) => h[k] != null)) return false;
  let host = '';
  try { host = new URL(`http://${String(h.host || '')}`).hostname; } catch { return false; }
  if (!LOCAL_HOSTS.has(host)) return false;
  // The page's own origin must be local too (a tunnel page can't pass as the PC).
  if (h.origin) {
    try { if (!LOCAL_HOSTS.has(new URL(h.origin).hostname)) return false; } catch { return false; }
  }
  return true;
}
