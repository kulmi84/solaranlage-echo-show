# FHEM-Anbindung für den Alexa-Skill „Solaranlage“

Ein Community-Beispiel von Michael.

## 1. Zweck und Teststand

Dieser Python-Adapter ermöglicht die Nutzung des Alexa-Skills „Solaranlage“ ohne Home Assistant. Er liest die Messwerte eines vorhandenen FHEM-Geräts aus, bereitet sie für die API des Solaranlagen-Kontodienstes auf und überträgt sie regelmäßig per HTTPS.

Michael hat Registrierung, Alexa-Kontoverknüpfung und minütliche Übertragung mit FHEM auf einer Debian-VM, einer EcoFlow PowerOcean und einem Echo Show 8 getestet (Skill 1.1.0, Build 2211).

Der [anonymisierte Adapter](solar.py) basiert auf dem im Test verwendeten Skript. Trage vor dem Einsatz den Namen deines FHEM-Geräts ein.

## 2. Voraussetzungen

- FHEM mit einem Gerät, das die benötigten numerischen Readings bereitstellt.
- Lokaler FHEMWEB-Zugriff (im Test `http://127.0.0.1:8083/fhem`). Der Zugriff muss vom ausführenden Benutzer ohne zusätzliche HTTP-Authentifizierung möglich sein; der FHEM-CSRF-Schutz bleibt aktiv.
- Linux mit Python 3.9 oder neuer, System-Zeitzonendaten für `Europe/Berlin`, vertrauenswürdige TLS-Zertifikate und Cron. Es werden nur Module der Python-Standardbibliothek verwendet.
- Internetzugang zum Solaranlagen-Kontodienst und aktivierter Alexa-Skill „Solaranlage“.
- Verfügbare automatische Haushaltsregistrierung beim Kontodienst. Bestehende Haushalte sollten nicht unnötig neu registriert werden.

Der Adapter überträgt die ausgewählten Leistungs- und Energiewerte an den Solaranlagen-Kontodienst. Lies vor der Registrierung die [Datenschutzhinweise](https://solaranlage-kontodienst.kulmi84.workers.dev/privacy).

## 3. Installation

Führe die folgenden Befehle mit dem normalen Linux-Benutzer aus, der später auch den Cronjob ausführt (im Beispiel `pi`). Speichere die Datei [`solar.py`](solar.py) zuerst in deinem Home-Verzeichnis.

```bash
mkdir -p ~/solaranlage-alexa
chmod 700 ~/solaranlage-alexa
cp ~/solar.py ~/solaranlage-alexa/solar.py
chmod 700 ~/solaranlage-alexa/solar.py
nano ~/solaranlage-alexa/solar.py
```

Wenn du die Datei an einem anderen Ort gespeichert hast, passe den Quellpfad im `cp`-Befehl an.

Im oberen Konfigurationsabschnitt des Skripts folgende Angaben einstellen:

```python
FHEM = "http://127.0.0.1:8083/fhem"
FHEM_DEVICE = "DEIN_FHEM_DEVICE"
RELAY = "https://solaranlage-kontodienst.kulmi84.workers.dev"
TZ = ZoneInfo("Europe/Berlin")
```

`DEIN_FHEM_DEVICE` durch den tatsächlichen FHEM-Gerätenamen ersetzen. URL und Port gegebenenfalls anpassen. Bei Einsatz außerhalb Deutschlands müssen sowohl die Zeitzone im Skript als auch der `timezone`-Wert in `register()` angepasst werden. Im Test wurde die deutsche Zeitzone verwendet.

Die Verbindung zu FHEM erfolgt über `jsonlist2`. Der Adapter liest vorher den HTTP-Header `X-FHEM-csrfToken` aus und übergibt den Token als `fwcsrf`. Der CSRF-Schutz muss nicht abgeschaltet werden. Für FHEMWEB mit Basic Auth oder anderen Anmeldeverfahren ist eine zusätzliche Authentifizierungsimplementierung erforderlich; diese ist im Beispielskript nicht enthalten. FHEM darf nicht für diese Integration öffentlich freigegeben werden.

## 4. Zuordnung der Messwerte

Die folgenden Readingnamen stammen aus dem getesteten EcoFlow-PowerOcean-Setup. Bei anderen Anlagen müssen die Namen in `measurements()` angepasst werden. Leistungswerte werden in Watt, Tagesenergiewerte in kWh und der Ladezustand in Prozent erwartet.

| FHEM-Reading | JSON-Feld des Kontodienstes | Umrechnung |
| --- | --- | --- |
| PVLeistung | power_w, pv_dc_w | Nichtnegativer Wert in W |
| Hausverbrauch | home_w | Nichtnegativer Wert in W |
| SOC | battery_soc | 0 bis 100 % |
| Batterieleistung | battery_charge_w | Positiver Anteil |
| Batterieleistung | battery_discharge_w | Betrag des negativen Anteils |
| Netzleistung | grid_import_w | Positiver Anteil |
| Netzleistung | grid_export_w | Betrag des negativen Anteils |
| PVEnergieHeute | today_pv_kwh | kWh |
| NetzbezugHeute | today_grid_import_kwh | kWh |
| NetzeinspeisungHeute | today_grid_export_kwh | kWh |
| Lokales Datum | energy_date | YYYY-MM-DD |

Die Vorzeichen entsprechen der getesteten FHEM-Konfiguration: positive Netzleistung = Bezug, negative Netzleistung = Einspeisung; positive Batterieleistung = Laden, negative Batterieleistung = Entladen. Bei anderen Geräten müssen diese Vorzeichen geprüft werden.

Im aktuellen Adapter wird `PVLeistung` sowohl als `power_w` als auch als `pv_dc_w` übertragen. Für eine allgemeine Integration sollte geprüft werden, ob die jeweilige Anlage AC- und DC-Leistung getrennt erfasst und welche Semantik die API für beide Felder verlangt.

Nicht vorhandene Werte (`bkw_w`, `today_home_kwh`, `today_battery_charge_kwh`, `today_battery_discharge_kwh`) werden bewusst als JSON `null` übertragen, nicht als gemessene Null. Sie können bei vorhandenen geeigneten Readings ergänzt werden. Es werden keine fehlenden Energiezähler aus Momentanwerten geschätzt.

Der Adapter prüft, ob die Werte endlich sind, ob der SOC im gültigen Bereich liegt und ob der Zeitstempel von `PVLeistung` maximal 180 Sekunden alt ist. Die übrigen Reading-Zeitstempel werden in dieser Version nicht einzeln auf Aktualität geprüft.

## 5. Lokaler Funktionstest

```bash
python3 ~/solaranlage-alexa/solar.py test
```

Dieser Befehl liest FHEM aus und zeigt die aufbereiteten JSON-Daten in der Konsole an. Er überträgt keine Messwerte an den Kontodienst und benötigt keine Registrierung.

Bei Fehlern zunächst den FHEM-Gerätenamen, die Readingnamen, den lokalen FHEMWEB-Zugriff und die Aktualität der Readings überprüfen.

## 6. Registrierung beim Kontodienst

Nur für eine neue Installation und nach Zustimmung zur externen Datenverarbeitung:

```bash
python3 ~/solaranlage-alexa/solar.py register
```

Der Adapter prüft `/v2/enrollment` auf den Modus `automatic`, erstellt einen zufälligen Installationsschlüssel und registriert einen Haushalt über `/v2/enroll`. Die erhaltene Haushalts-ID und der Schreibtoken werden lokal in `account.json` gespeichert. Der Installationsschlüssel steht in `installation.key`.

Beide Dateien sind vertraulich und dürfen nicht veröffentlicht, per E-Mail verschickt oder in ein Git-Repository eingecheckt werden. Der Adapter legt sie mit restriktiven Dateirechten an. Ein erneuter Aufruf von `register` registriert bei vorhandener `account.json` keinen weiteren Haushalt. Ein Fehler oder eine geschlossene Registrierung ist kein Anlass, wiederholt neue Schlüssel zu erzeugen.

## 7. Erste Messwerte übertragen und Alexa verknüpfen

```bash
python3 ~/solaranlage-alexa/solar.py send
python3 ~/solaranlage-alexa/solar.py pair
```

`send` überträgt aktuelle Messwerte per HTTPS an `/v1/pv` mit dem persönlichen Bearer-Token. `pair` fordert über `/v1/pair` einen zeitlich begrenzten Verbindungscode an. Den ausgegebenen Code im vorgesehenen Kontoverknüpfungsdialog des Alexa-Skills eingeben. Nicht öffentlich teilen.

Anschließend den Skill auf dem Echo Show öffnen (z. B. „Alexa, öffne meine Solaranlage“, mit dem jeweils eingestellten Aktivierungswort). Die Werte mit FHEM vergleichen.

## 8. Automatische Übertragung jede Minute

Erst nach erfolgreichem manuellen Test den Cronjob einrichten:

```bash
crontab -e
```

Für den Benutzer `pi` lautet der Eintrag (als eine einzige Zeile):

```cron
* * * * * /usr/bin/flock -n /home/pi/solaranlage-alexa/solar.lock /usr/bin/python3 /home/pi/solaranlage-alexa/solar.py send >> /home/pi/solaranlage-alexa/solar.log 2>&1
```

Bei anderen Benutzern den Pfad entsprechend anpassen. `flock` verhindert überlappende Aufrufe. Eventuelle frühere Cronjobs für die JPG-Hintergrundbildlösung deaktivieren.

Optional: Logdatei täglich um 03:00 Uhr leeren (alte Protokolle gehen verloren):

```cron
0 3 * * * /usr/bin/truncate -s 0 /home/pi/solaranlage-alexa/solar.log
```

Alternativ eine reguläre Logrotation mit Aufbewahrungsfrist verwenden.

Kontrolle:

```bash
crontab -l
systemctl is-active cron
tail -F ~/solaranlage-alexa/solar.log
```

Das Protokoll sollte minütlich eine erfolgreiche Übertragung melden. `Strg+C` beendet nur die Protokollansicht, nicht den Cronjob. Die Erfolgsmeldung belegt den erfolgreichen API-Aufruf, nicht die tatsächliche Aktualisierung des Echo-Displays.

## 9. Schnittstellenübersicht für den Entwickler

| Methode | Pfad | Zweck |
| --- | --- | --- |
| GET | /v2/enrollment | Registrierungsmodus abfragen |
| POST | /v2/enroll | Haushalt registrieren |
| POST | /v1/pv | Messwerte schreiben (Bearer-Token) |
| POST | /v1/pair | Verbindungscode anfordern (Bearer-Token) |

Datenfluss: Solaranlage -> FHEM-Readings -> lokales Python-Skript -> HTTPS-Kontodienst -> Alexa-Skill.

Es sind kein Home Assistant, kein Chromium, keine JPG-Dateien, kein eingehender Internetzugriff auf FHEM und kein modifiziertes echodevice-Modul erforderlich.

## 10. Grenzen und Herkunft

Diese Anleitung beschreibt die im Chat erstellte und im ursprünglichen Setup erprobte Integration. Der anonymisierte Anhang wurde nicht nochmals gegen einen neuen Haushalt oder andere FHEM-Geräte getestet. Die API-Verfügbarkeit und die Darstellung im Alexa-Skill liegen außerhalb des Adapters. Der Adapter ist ein Implementierungsbeispiel, keine offiziell unterstützte FHEM-Integration.

[Zurück zur Projektübersicht](../../README.md)
