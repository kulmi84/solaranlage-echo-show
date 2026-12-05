# HACS 1.2.0: Anzeigetexte

HACS 1.2.0 ist veröffentlicht. Der Kontodienst nimmt die Zusatztexte an;
der Werte-Worker verwendet sie seit 05.12.2026, 22:39 Uhr Berlin.
Rohwerte, Kontozuordnung, Sprache, Layout und Aktualisierungsintervalle bleiben erhalten.
Ältere HACS-Versionen und FHEM laufen über den bisherigen Zahlenformatierer weiter.
Ungültige oder fehlende Zusatztexte fallen auf diesen Weg zurück.

Beim Upload werden die Texte auf Vollständigkeit und numerische Gleichheit
geprüft und im selben JSON-Schreibvorgang wie die Messung gespeichert.
Zeitstempel, Veraltet-Status und Periodenwechsel bleiben serverseitig geprüft.
Es gibt keine zusätzliche Datenbankabfrage oder Migration für diese Erweiterung.

## Nachweis vom 05.12.2026, 22:49 Uhr Berlin

- Ein Haushalt liefert gültige Live-/Tages- sowie Monats-/Jahrestexte;
  17 gespeicherte Haushalte senden noch das alte Format.
- Tatsächlich empfangene Texte vom Leser akzeptiert; erzeugte kleine und
  Vollbildanzeige stimmen mit dem bisherigen Formatierungsweg überein.
- 83 lokale Backend-Tests bestanden. Deployment-Code exakt zurückgelesen;
  Bindings, Logging, Kompatibilität und Zeitpläne unverändert.
- Gemeinsamer Minutenlauf: Median 42,25 ms vor und 41,81 ms nach der
  HA-Umstellung. Nur sechs vorherige und zwei nachfolgende Läufe: Der Unterschied
  von rund 1 % ist KEINE belastbare oder kausal nachgewiesene Einsparquote.
- Noch kein Nachweis für zuverlässigen Betrieb unter der Cloudflare-Free-CPU-Grenze.
  Backend-Erfolg ersetzt keine Echo-Abnahme.

Für die Nutzung: HACS 1.2.0 installieren und Home Assistant neu starten.
Eine erneute Kontoverknüpfung ist für dieses Update nicht erforderlich.

## Quellen und Rücknahme

`cloudflare/public-beta` ist der ungebündelte Kontodienst; `cloudflare/echo-values`
enthält den Werte-Worker. display-text.mjs und display-fixed.mjs gehören jeweils
zum Worker-Upload. Keine Settings oder Secrets aus einer alten Sicherung übernehmen.
Lokale Originale, Konfiguration und Rücksprungnachweise sind privat gesichert.
Bei Rücknahme nur betroffene Quellmodule zurücknehmen: Kontodienst zuerst,
dann Werte-Worker. Bestehende display-Felder stören den alten Renderer nicht.
Keine Konto-, Haushalts-, Mess- oder Widerrufsdaten aus Sicherungen zurückspielen.
