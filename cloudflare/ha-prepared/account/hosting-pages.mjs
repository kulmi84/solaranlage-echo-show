const example = '<h2>Vorschau mit Beispieldaten</h2><dl><dt>Solarleistung</dt><dd>3.200 W</dd><dt>Hausverbrauch</dt><dd>1.200 W</dd><dt>Akku</dt><dd>72 %</dd></dl>';

export function hostingPage(path) {
  if (path === '/') return [
    '<h1>Solaranlage auf Alexa</h1>',
    '<p>Sieh die Energiewerte aus Home Assistant auf dem Echo Show oder frage sie per Sprache ab. Die kostenlose Vorschau funktioniert ohne Kontoverknüpfung. Sage im Skill „Zeige mir Beispieldaten“.</p>',
    example,
    '<h2>Cloudflare-Datendienst · 7 Tage kostenlos, danach 0,99 € pro Monat und Haushalt</h2>',
    '<p>Unser Cloudflare Worker empfängt die ausgewählten Messwerte aus Home Assistant und stellt sie für Alexa-Sprachauskunft, kleine Kachel und Vollbild bereit. Das Abo wird über Amazon gebucht und verlängert sich monatlich, bis du es kündigst.</p>',
    '<h2>Eigener Server · keine Gebühr an uns</h2>',
    '<p>Im Pilot brauchst du ein eingerichtetes und zugeordnetes eigenes Relay. Der Betrieb und mögliche Kosten deines Anbieters liegen bei dir.</p>',
    '<p>Die Tarifauswahl gilt für neue Haushalte. Bestehende Haushalte bleiben kostenlos, auch wenn sie ihr Alexa-Konto neu verknüpfen.</p>',
    '<p><a href="https://github.com/kulmi84/solaranlage-echo-show/blob/main/docs/HACS.md">Home-Assistant-Integration einrichten</a></p>',
    '<p>Für die Anzeige brauchst du ein kompatibles Echo-Gerät mit Bildschirm. Du kannst dein Abo über Amazon verwalten oder im Skill ausdrücklich um Kündigung oder Erstattung bitten.</p>',
  ].join('');
  return null;
}

export const hostingPrivacy = [
  '<h2>Alexa-Anzeige und Abo</h2>',
  '<p>Die aktuellen Widgets und das Vollbild geben Werte als Text aus. Zur Anzeige und Gerätezuordnung verarbeitet der zentrale Alexa-Dienst unter anderem Haushalts-, Geräte- und Widget-Kennungen sowie gehashte Kennungen des Alexa-Kontos. Soweit Alexa geplante Aktualisierungen empfängt, werden die anzuzeigenden Werte an den Alexa-Datenspeicher des zugeordneten Geräts gesendet.</p>',
  '<p>Beim Cloudflare-Abo verarbeitet Amazon die Zahlung. Für die Freischaltung verarbeitet der Dienst die Tarifwahl, eine gehashte Alexa-Kontokennung, die Amazon-Produkt- und Abokennung, das bestätigte Laufzeitende und den Zeitpunkt der Prüfung. Zahlungsdaten wie Karten- oder Bankangaben werden im Solaranlage-Dienst nicht gespeichert. Der Dienst fragt die Amazon-Kaufberechtigung mit einem von Alexa mitgegebenen API-Token ab, ohne diesen Token in seiner Abo-Datenbank zu speichern.</p>',
  '<p>Beim eigenen Relay werden Messwerte an den gewählten Betreiber übertragen und dort gespeichert. Der zentrale Dienst verarbeitet die Weitergabe autorisierter Werte an Alexa sowie die Kontoverknüpfung und Gerätezuordnung. Ergänzend gelten die Datenschutzinformationen des jeweiligen Hosting-Anbieters und von Amazon.</p>',
  '<p>Die kostenlose Vorschau verwendet feste Beispieldaten. Sie benötigt keine Verknüpfung mit einem Haushalt, keine Messdaten aus Home Assistant und keinen Kauf.</p>',
].join('');
