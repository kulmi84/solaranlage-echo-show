const styles = `
  * { box-sizing: border-box; }
  body { margin: 0; padding: 1.25rem 1rem; background: #edf2f5; color: #16302b; font: 1rem/1.45 system-ui, sans-serif; }
  main { max-width: 32rem; margin: auto; padding: clamp(1rem, 5vw, 2rem); background: white; border: 1px solid #c7d7d2; border-radius: 1.25rem; }
  h1 { margin: 1rem 0; font-size: clamp(1.55rem, 5vw, 2rem); line-height: 1.2; }
  fieldset { border: 0; padding: 0; margin: 1.5rem 0 0; min-width: 0; }
  legend { padding: 0; font-size: 1.3rem; font-weight: 650; }
  p { margin: .5rem 0 1rem; color: #435954; }
  .context { display: block; padding: .65rem .8rem; border-radius: .55rem; background: #eff5f3; color: #14634d; font-weight: 650; }
  .code-label { display: block; font-weight: 650; }
  .code { display: block; width: 100%; margin-top: .5rem; border: 1px solid #92a9a0; border-radius: .55rem; padding: .8rem; font: inherit; }
  .plan { display: flex; align-items: flex-start; gap: .75rem; margin-bottom: .65rem; padding: .8rem; border: 1px solid #aebfb9; border-radius: .65rem; background: #f8fbfa; cursor: pointer; }
  .plan input { margin: .25rem 0 0; accent-color: #14634d; flex: 0 0 auto; }
  .plan:has(input:checked) { border-color: #14634d; background: #edf7f2; }
  .plan strong, .plan span span { display: block; }
  .price { color: #14634d; font-weight: 650; }
  .details { margin-top: .35rem; color: #435954; }
  .error { color: #861d1d; font-weight: 650; }
  button { width: 100%; min-height: 3rem; padding: .7rem; border: 0; border-radius: .55rem; background: #14634d; color: white; font: inherit; font-weight: 650; cursor: pointer; }
  :focus-visible { outline: 3px solid #187456; outline-offset: 3px; }
`;

const corrections = {
  hosting_plan_required: { status: 400, message: 'Wähle für deinen neuen Haushalt eine Hosting-Option und gib den Verbindungscode erneut ein.' },
  self_host_not_configured: { status: 403, message: 'Für diesen Haushalt ist noch kein eigener Server freigeschaltet. Richte zuerst dein Relay ein oder wähle Cloudflare-Hosting.' },
};

export async function hostingLinkPage({ hidden, formTargets }, headers, issue) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(styles));
  const styleHash = btoa(String.fromCharCode(...new Uint8Array(digest)));
  const correction = corrections[issue];

  return new Response(`<!doctype html><html lang="de"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Solaranlage verbinden</title><style>${styles}</style></head>
<body><main>
  <span class="context">Solaranlage · Kontoverknüpfung</span>
  <h1>Solaranlage verbinden</h1>
  ${correction ? `<p class="error" role="alert">${correction.message}</p>` : ''}
  <form method="post" action="/oauth/authorize">
    ${hidden}
    <label class="code-label" for="pair-code">Verbindungscode aus Home Assistant</label>
    <input class="code" id="pair-code" name="pair_code" type="password" placeholder="Verbindungscode eingeben" autocomplete="off" required maxlength="256" autocapitalize="none" spellcheck="false">
    <fieldset>
      <legend>Hosting auswählen</legend>
      <p>Die Auswahl gilt für neue Haushalte. Bestehende Haushalte bleiben kostenlos und können diesen Schritt bei einer Neuverknüpfung überspringen.</p>
      <label class="plan"><input type="radio" name="hosting_plan" value="hosted"><span>
        <strong>Cloudflare-Hosting</strong><span class="price">7 Tage kostenlos, danach 0,99 € pro Monat und Haushalt</span>
        <span class="details">Unser Cloudflare Worker stellt deine Messwerte für Alexa bereit.</span>
        <span class="details">Wenn du während der Testphase kündigst, zahlst du nichts.</span>
      </span></label>
      <label class="plan"><input type="radio" name="hosting_plan" value="self_hosted"><span>
        <strong>Eigener Server</strong><span class="price">Keine Gebühr an uns</span>
        <span class="details">Du richtest den Dienst anhand unserer Anleitung selbst ein. Dafür brauchst du ein freigeschaltetes Relay.</span>
      </span></label>
    </fieldset>
    <p>Die Auswahl allein startet kein Abo. Beim Verknüpfen darf Alexa die ausgewählten Solar-, Verbrauchs-, Netz- und Akkuwerte abrufen.</p>
    <button type="submit">Meine Anlage verbinden</button>
  </form>
</main></body></html>`, {
    status: correction?.status ?? 200,
    headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': `default-src 'none'; style-src 'sha256-${styleHash}'; form-action 'self' ${formTargets}; frame-ancestors 'none'; base-uri 'none'` },
  });
}
