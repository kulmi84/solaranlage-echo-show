# HACS 1.2.2: fertige Anzeigepakete aus Home Assistant

Home Assistant erzeugt die komplette Anzeige für kleine Kachel und Vollbild. Die vorhandenen Messwerte und V2-Anzeigetexte werden weiter übertragen; `prepared.version=1` ergänzt die fertigen Pakete. D1 speichert sie in den vorhandenen JSON-Feldern. Der Kontodienst prüft Form, Größe und Messwerte, ohne die Texte zur Kontrolle erneut zu berechnen. Ungültige neue Pakete ersetzen keine gültigen gespeicherten Werte.

Der Worker formatiert für fertige Pakete keine Zahlen und kein Datum. HA liefert auch die Literale und Ablaufgrenzen für Tages-, Monats- und Jahreswechsel. Der Worker wählt nur das passende vorbereitete Paket und ergänzt die bisherigen Bindungs-/Transportdaten. Zugangs-, Haushalts-, Generations- und Widerrufsprüfungen sowie Zustellsperren bleiben erhalten.

Minutentakt, Sechs-Stunden-Historie, Optik, Navigation und Sprache bleiben unverändert. Keine automatische Veraltet-Warnung, keine Zahlenbilder und kein neuer Amazon-Paketname. HACS 1.2.2 installieren und die HACS-Hinweise zum Neustart beachten. Alexa-Kachel und Kontoverknüpfung bleiben bestehen.

Die aktuelle Backend-Unterstützung ist separat unter [cloudflare/ha-prepared](../cloudflare/ha-prepared/README.md) abgelegt. Frühere Quellverzeichnisse enthalten historische Vorlagen; ihre Existenz ist kein Hinweis auf eine neue Live-Bereitstellung. Das aktuelle Paket erhält insbesondere den bereits laufenden Hosting- und Abonnementstand.

Die Einführung bleibt kompatibel: Neue Pakete werden automatisch direkt weitergegeben; bisherige V2-Uploads funktionieren während der Umstellung weiter. `STORE_HA_PACKETS_REQUIRED=true` ist ein späteres, gesondertes Erzwingen ausschließlich neuer Pakete. Vor einer Aktivierung muss die Abdeckung der Haushalte geprüft werden; alte Formate erhalten dann den HACS-Hinweis. Das Flag wird bei dieser Veröffentlichung nicht aktiviert. Die zwei bereits alten Haushalte behalten den bestehenden HACS-Hinweis.

189 lokale Prüfungen, 168 Datenfälle und drei simulierte Cron-Runden mit 19 Haushalten bestätigten vor Bereitstellung gleiche Anzeigeinhalte und Transportdaten. CPU-Arbeit für Berechtigungen und Zustellungen bleibt erforderlich. Die realen Cloudflare-CPU-Werte müssen nach dem tatsächlichen Wechsel der Haushalte ausgewertet werden; eine Echo-Abnahme oder garantierte Gratisplan-Eignung wird daraus nicht abgeleitet.

Ein normaler Rücksprung erfolgt über die gesicherten Worker-Versionen und benötigt kein Zurückspielen von D1. Alte Datenbankstände dürfen nicht neue Verknüpfungen oder Widerrufe überschreiben. Die neue Integration bleibt mit dem vorherigen Backend kompatibel, weil sie weiterhin V2 mitliefert.
