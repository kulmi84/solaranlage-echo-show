const productPattern = /^amzn1\.adg\.product\.[a-zA-Z0-9._-]{1,150}$/;
const amazonOrigins = new Set(['https://api.amazonalexa.com', 'https://api.eu.amazonalexa.com', 'https://api.fe.amazonalexa.com']);

export const liveHostingEnabled = env => env.HOSTING_SUBSCRIPTIONS_ENABLED === 'true';
export const hostingEnabled = env => liveHostingEnabled(env) || env.HOSTING_REVIEW_ENABLED === 'true';
export function hostingReviewer(tenant, env, now = Date.now()) {
  return env.HOSTING_REVIEW_ENABLED === 'true'
    && typeof tenant === 'string' && /^review-[a-z0-9-]{8,80}$/.test(tenant)
    && tenant === env.REVIEW_TENANT_ID && Number(env.REVIEW_EXPIRES) * 1000 > now;
}
export function hostingError(code, status = 403) {
  return Object.assign(new Error(code), { code, status });
}
export async function hostingGrant(env, tenant) {
  if (!liveHostingEnabled(env) && !hostingReviewer(tenant, env)) return null;
  return env.DB.prepare('SELECT generation,plan FROM hosting_grants WHERE tenant=?').bind(tenant).first();
}
export async function requireHosting(env, tenant, now, subject, expectedGeneration) {
  if (!hostingEnabled(env)) return;
  if (env.HOSTING_REVIEW_ENABLED === 'true' && tenant?.startsWith('review-') && !hostingReviewer(tenant, env, now))
    throw hostingError('review_access_expired', 401);
  if (!liveHostingEnabled(env) && !hostingReviewer(tenant, env, now)) return;
  const grant = await env.DB.prepare(
    'SELECT g.*,s.subject_hash,s.valid_until,s.product_id FROM hosting_grants g ' +
    'LEFT JOIN hosting_subscriptions s ON s.tenant=g.tenant AND s.generation=g.generation WHERE g.tenant=?'
  ).bind(tenant).first();
  if (expectedGeneration !== undefined && expectedGeneration !== (grant?.generation ?? null))
    throw hostingError('hosting_link_changed', 401);
  if (!grant || grant.plan === 'existing') return;
  if (grant.plan === 'self_hosted') {
    if (env.SELF_HOST_ENABLED !== 'true' || env.SELF_HOST_HOUSEHOLD !== tenant)
      throw hostingError('self_host_not_configured', 503);
    return grant.plan;
  }
  if (!grant.valid_until || grant.valid_until <= now || grant.product_id !== env.HOSTING_PRODUCT_ID ||
      (subject !== undefined && subject !== grant.subject_hash))
    throw hostingError('hosting_subscription_required', 402);
  return grant.plan;
}

export async function verifySubscription({origin, token, product, mode, locale = 'de-DE'}, now, fetchAmazon = fetch) {
  if (!amazonOrigins.has(origin) || typeof token !== 'string' || !/^[\x21-\x7e]{1,4096}$/.test(token) ||
      !productPattern.test(product) || !['LIVE','TEST'].includes(mode) || !['de-DE','en-GB'].includes(locale)) throw hostingError('hosting_unavailable', 503);
  const response = await fetchAmazon(origin + '/v1/users/~current/skills/~current/inSkillProducts/' + product, {
    headers: { Authorization: 'Bearer ' + token, 'Accept-Language': locale, Accept: 'application/json' },
    redirect: 'manual', signal: AbortSignal.timeout(2500)
  });
  if (!response.ok) throw hostingError('hosting_unavailable', 503);
  const evidence = await response.json();
  if (evidence.productId !== product || evidence.type !== 'SUBSCRIPTION' ||
      !['ENTITLED','NOT_ENTITLED'].includes(evidence.entitled) ||
      (evidence.purchaseMode ?? (evidence.entitled === 'NOT_ENTITLED' ? mode : null)) !== mode)
    throw hostingError('hosting_unavailable', 503);

  const end = typeof evidence.endTime === 'string' ? Date.parse(evidence.endTime) : NaN;
  const subscription = typeof evidence.subscriptionId === 'string' && /^[A-Za-z0-9._:-]{1,200}$/.test(evidence.subscriptionId)
    ? evidence.subscriptionId : null;
  if (evidence.entitled === 'ENTITLED' && (!subscription || !Number.isFinite(end)))
    throw hostingError('hosting_unavailable', 503);
  return { subscription, end, validUntil: evidence.entitled === 'ENTITLED' && end > now ? end : 0 };
}

export async function hostingStatus(env, { tenant, subject, generation, origin, token, now, passive, operation, locale }, fetchAmazon) {
  if (env.HOSTING_REVIEW_ENABLED === 'true' && tenant?.startsWith('review-') && !hostingReviewer(tenant, env, now))
    throw hostingError('review_access_expired', 401);
  const grant = await hostingGrant(env, tenant);
  if (!grant) return { plan: 'existing' };
  if (grant.generation !== generation) throw hostingError('hosting_link_changed', 401);
  if (grant.plan === 'existing') return { plan: 'existing' };
  if (grant.plan === 'self_hosted') return { plan: 'self_hosted' };
  const existing = await env.DB.prepare('SELECT * FROM hosting_subscriptions WHERE tenant=?').bind(tenant).first();
  if (passive && (!existing || existing.subject_hash !== subject || existing.observed_at > now - 3600000 && existing.generation === generation))
    return { plan: 'hosted', entitled: existing?.generation === generation && existing.subject_hash === subject && existing.valid_until > now };
  const product = env.HOSTING_PRODUCT_ID;
  const mode = hostingReviewer(tenant, env, now) ? 'TEST' : env.HOSTING_PURCHASE_MODE;
  const evidence = await verifySubscription({origin, token, product, mode, locale}, now, fetchAmazon);
  // A cancellation can still include the verified current period. Never
  // extend it on a negative response or use it for an unverified purchase.
  let cancellationUntil = 0;
  if (existing?.subject_hash === subject && existing.generation === generation && existing.product_id === product &&
      existing.valid_until > now && operation !== 'refund') {
    const reported = existing.subscription_id === evidence.subscription && evidence.end > now ? evidence.end : 0;
    const confirmed = operation === 'cancel' ? existing.valid_until : existing.cancellation_until;
    cancellationUntil = Math.min(Math.max(confirmed, !evidence.validUntil ? reported : 0), existing.valid_until);
    if (!evidence.validUntil && cancellationUntil > now) {
      evidence.validUntil = cancellationUntil;
      evidence.subscription = existing.subscription_id;
    }
  }
  // A negative lookup may withdraw only the same Amazon account's access.
  // A failed API call never erases a previously verified paid period.
  if (!evidence.validUntil) {
    await env.DB.prepare(
      'UPDATE hosting_subscriptions SET valid_until=0,cancellation_until=0,observed_at=? WHERE tenant=? AND subject_hash=? AND generation=? AND observed_at<?'
    ).bind(now, tenant, subject, generation, now).run();
    return { plan: 'hosted', entitled: false };
  }
  // An explicit activation can move the same confirmed purchase to the
  // newly authenticated household. Passive checks never move active access.
  // Unique keys enforce one household per Amazon account and per purchase.
  const second = Math.floor(now / 1000);
  await env.DB.batch([
    env.DB.prepare(
      'DELETE FROM hosting_subscriptions WHERE tenant<>? AND subject_hash=? AND product_id=? AND subscription_id=? ' +
      'AND observed_at<? AND EXISTS(SELECT 1 FROM hosting_grants g JOIN households h ON h.id=g.tenant ' +
      "WHERE g.tenant=? AND g.generation=? AND g.plan='hosted' AND h.disabled=0) " +
      'AND NOT EXISTS(SELECT 1 FROM hosting_subscriptions s WHERE s.tenant=? AND s.generation=? AND s.subject_hash<>?) ' +
      'AND (?=1 OR NOT EXISTS(SELECT 1 FROM households h WHERE h.id=hosting_subscriptions.tenant AND h.disabled=0) ' +
      'OR (NOT EXISTS(SELECT 1 FROM access_tokens a WHERE a.tenant=hosting_subscriptions.tenant AND a.expires>?) ' +
      'AND NOT EXISTS(SELECT 1 FROM refresh_tokens r WHERE r.tenant=hosting_subscriptions.tenant AND r.expires>?)) ' +
      "OR EXISTS(SELECT 1 FROM hosting_grants g WHERE g.tenant=hosting_subscriptions.tenant AND g.plan='self_hosted'))"
    ).bind(tenant,subject,product,evidence.subscription,now,tenant,generation,tenant,generation,subject,
      operation==='activate'?1:0,second,second),
    env.DB.prepare(
      'INSERT INTO hosting_subscriptions(tenant,subject_hash,generation,product_id,subscription_id,valid_until,cancellation_until,observed_at) ' +
      "SELECT ?,?,?,?,?,?,?,? FROM hosting_grants g JOIN households h ON h.id=g.tenant WHERE g.tenant=? AND g.generation=? AND g.plan='hosted' AND h.disabled=0 " +
      'AND NOT EXISTS(SELECT 1 FROM hosting_subscriptions WHERE tenant<>? AND (subject_hash=? OR (product_id=? AND subscription_id=?))) ' +
      'ON CONFLICT(tenant) DO UPDATE SET subject_hash=excluded.subject_hash,generation=excluded.generation,product_id=excluded.product_id,' +
      'subscription_id=excluded.subscription_id,valid_until=excluded.valid_until,cancellation_until=excluded.cancellation_until,observed_at=excluded.observed_at ' +
      'WHERE excluded.observed_at>hosting_subscriptions.observed_at AND ' +
      '(hosting_subscriptions.subject_hash=excluded.subject_hash OR hosting_subscriptions.generation<>excluded.generation)'
    ).bind(tenant,subject,generation,product,evidence.subscription,evidence.validUntil,cancellationUntil,now,tenant,generation,
      tenant,subject,product,evidence.subscription)
  ]);
  const saved = await env.DB.prepare('SELECT * FROM hosting_subscriptions WHERE tenant=?').bind(tenant).first();
  if (saved?.generation !== generation || saved.subject_hash !== subject || saved.product_id !== product || saved.valid_until <= now)
    throw hostingError('hosting_subscription_in_use', 409);
  return { plan: 'hosted', entitled: true };
}
