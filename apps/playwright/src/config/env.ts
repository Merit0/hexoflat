export const WEB_URL = process.env.E2E_WEB_URL ?? 'http://localhost:5273';

export const WEB_PORT = new URL(WEB_URL).port || '5273';

// 127.0.0.1, not 'localhost': apps/api binds explicitly to 0.0.0.0 (IPv4-only —
// see apps/api/src/main.ts's `app.listen(port, '0.0.0.0')`). Node's `fetch`
// (used by the health check/register calls below, unlike a browser) doesn't
// retry across address families, so if the OS resolver hands 'localhost'
// back as ::1 first, the health check fails with ECONNREFUSED even though
// the API is genuinely up and reachable on IPv4.
export const API_URL = process.env.E2E_API_URL ?? 'http://127.0.0.1:3101';

// playwright.config.ts builds apps/web with this host as VITE_API_URL —
// the *browser* always calls the API at this host, so the storage-state
// cookie global-setup.ts mints must be scoped to this hostname, not
// API_URL's 127.0.0.1 (which exists only to dodge Node fetch's IPv6-first
// resolution, see the comment above — a concern that's specific to Node's
// fetch, not the browser).
export const BROWSER_API_URL = process.env.E2E_BROWSER_API_URL ?? 'http://localhost:3101';
