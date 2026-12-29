import relay, { hash } from './account-relay.mjs';

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const key = /^[0-9a-f]{64}$/;
const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
const reply = (value, status = 200) => Response.json(value, { status, headers });
const allowed = new Set([
  'GET /v1/health', 'GET /v2/enrollment', 'POST /admin/invites', 'POST /v1/enroll',
  'POST /v1/pv', 'DELETE /v1/account'
]);

async function authorized(request, secret) {
  const offered = /^Bearer ([0-9a-f]{64})$/.exec(request.headers.get('Authorization') || '')?.[1];
  if (!offered || !key.test(secret || '')) return false;
  const [a, b] = await Promise.all([hash(offered), hash(secret)]);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.protocol !== 'https:') return reply({ error: 'https_required' }, 400);
    if (request.method === 'GET' && url.pathname === '/privacy') {
      if (!/^https:\/\/[a-z0-9.-]+(?:\/[^\s]*)?$/.test(env.OPERATOR_PRIVACY_URL || ''))
        return reply({ error: 'not_configured' }, 503);
      return Response.redirect(env.OPERATOR_PRIVACY_URL, 302);
    }
    if (request.method === 'GET' && url.pathname === '/self-host/v1/snapshot') {
      if (!await authorized(request, env.SELF_HOST_READ_KEY)) return reply({ error: 'unauthorized' }, 401);
      if (!uuid.test(env.SELF_HOST_LOCAL_TENANT || '')) return reply({ error: 'not_configured' }, 503);
      try {
        const row = await env.DB.prepare('SELECT live_at,live_json,history_at,history_json FROM households WHERE id=? AND disabled=0')
          .bind(env.SELF_HOST_LOCAL_TENANT).first();
        if (!row?.live_json) return reply({ error: 'no_data' }, 404);
        return reply({ tenant: env.SELF_HOST_LOCAL_TENANT, liveAt: row.live_at, live: JSON.parse(row.live_json),
          historyAt: row.history_at, history: row.history_json ? JSON.parse(row.history_json) : null });
      } catch {
        return reply({ error: 'unavailable' }, 503);
      }
    }
    if (!allowed.has(request.method + ' ' + url.pathname)) return reply({ error: 'not_found' }, 404);
    return relay.fetch(request, { ...env, PUBLIC_ENROLLMENT_ENABLED: 'false', MAX_HOUSEHOLDS: '1' });
  }
};
