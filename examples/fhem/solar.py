# FHEM-Adapter fuer den Alexa-Skill "Solaranlage"
# Anonymisierte Kopie der im Chat erstellten Version.
# Vor der Benutzung FHEM_DEVICE anpassen.
# account.json und installation.key sind NICHT Teil dieses Anhangs.

import json
import secrets
import sys
import os
import math
from pathlib import Path
from datetime import datetime
from zoneinfo import ZoneInfo
from urllib.request import (
    Request, build_opener, HTTPRedirectHandler
)
from urllib.parse import urlencode
from urllib.error import HTTPError

os.umask(0o077)

BASE = Path(__file__).resolve().parent
ACCOUNT = BASE / "account.json"
KEY = BASE / "installation.key"

FHEM = "http://127.0.0.1:8083/fhem"
FHEM_DEVICE = "DEIN_FHEM_DEVICE"
RELAY = "https://solaranlage-kontodienst.kulmi84.workers.dev"

TZ = ZoneInfo("Europe/Berlin")


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


opener = build_opener(NoRedirect())


def api(method, path, payload=None, token=None):
    headers = {
        "Accept": "application/json",
        "Content-Type": "application/json",
        "User-Agent": "Solaranlage-FHEM/1.0"
    }

    if token:
        headers["Authorization"] = "Bearer " + token

    body = None if payload is None else (
        json.dumps(payload, allow_nan=False).encode()
    )

    request = Request(
        RELAY + path,
        data=body,
        headers=headers,
        method=method
    )

    with opener.open(request, timeout=15) as response:
        return json.load(response)


def register():
    if ACCOUNT.exists():
        print("Haushalt bereits registriert.")
        return

    mode = api("GET", "/v2/enrollment")

    if mode.get("mode") != "automatic":
        raise RuntimeError(
            "Automatische Registrierung nicht verfügbar."
        )

    if not KEY.exists():
        KEY.write_text(secrets.token_hex(32))

    result = api("POST", "/v2/enroll", {
        "installation_key": KEY.read_text().strip(),
        "timezone": "Europe/Berlin"
    })

    account = {
        "tenant_id": result["tenant_id"],
        "write_token": result["write_token"]
    }

    temp = ACCOUNT.with_suffix(".tmp")
    temp.write_text(json.dumps(account))
    temp.chmod(0o600)
    temp.replace(ACCOUNT)

    print("Haushalt erfolgreich registriert.")
    print("Zugangsdaten lokal gespeichert.")


def token():
    return json.loads(
        ACCOUNT.read_text()
    )["write_token"]


def readings():
    with opener.open(FHEM, timeout=15) as response:
        csrf = response.headers.get("X-FHEM-csrfToken", "")

    params = urlencode({
        "cmd": "jsonlist2 " + FHEM_DEVICE,
        "XHR": "1",
        "fwcsrf": csrf
    })

    with opener.open(
        FHEM + "?" + params, timeout=15
    ) as response:
        data = json.load(response)

    return data["Results"][0]["Readings"]


def measurements():
    r = readings()
    now = datetime.now(TZ)

    def n(key):
        value = float(r[key]["Value"])
        if not math.isfinite(value):
            raise ValueError(key)
        return value

    stamp = datetime.fromisoformat(
        r["PVLeistung"]["Time"]
    ).replace(tzinfo=TZ)

    if now.timestamp() - stamp.timestamp() > 180:
        raise RuntimeError("EcoFlow-Messwerte veraltet.")

    grid = n("Netzleistung")
    bat = n("Batterieleistung")
    pv = max(0, n("PVLeistung"))
    soc = n("SOC")

    if not 0 <= soc <= 100:
        raise ValueError("Ungültiger SOC")

    return {
        "power_w": round(pv, 1),
        "pv_dc_w": round(pv, 1),
        "bkw_w": None,
        "home_w": round(max(0, n("Hausverbrauch")), 1),
        "battery_soc": round(soc, 1),
        "battery_charge_w": round(max(0, bat), 1),
        "battery_discharge_w": round(max(0, -bat), 1),
        "grid_import_w": round(max(0, grid), 1),
        "grid_export_w": round(max(0, -grid), 1),
        "today_pv_kwh": round(n("PVEnergieHeute"), 3),
        "today_grid_import_kwh": round(
            n("NetzbezugHeute"), 3
        ),
        "today_grid_export_kwh": round(
            n("NetzeinspeisungHeute"), 3
        ),
        "today_home_kwh": None,
        "today_battery_charge_kwh": None,
        "today_battery_discharge_kwh": None,
        "energy_date": now.date().isoformat()
    }


def send():
    payload = measurements()
    api("POST", "/v1/pv", payload, token())

    print(
        datetime.now(TZ).strftime("%d.%m.%Y %H:%M:%S"),
        "| Übertragung erfolgreich",
        "| PV:", payload["power_w"], "W",
        "| Haus:", payload["home_w"], "W",
        "| Akku:", payload["battery_soc"], "%"
    )


def pair():
    result = api("POST", "/v1/pair", {}, token())

    print("Alexa-Verbindungscode:", result["pair_code"])
    print("Gültigkeit: 10 Minuten")


try:
    action = sys.argv[1] if len(sys.argv) > 1 else "test"

    if action == "register":
        register()
    elif action == "send":
        send()
    elif action == "pair":
        pair()
    elif action == "test":
        print(json.dumps(measurements(), indent=2))
    else:
        raise ValueError("Unbekannter Befehl")

except HTTPError as error:
    print("HTTP-Fehler:", error.code, file=sys.stderr)
    sys.exit(1)
except Exception as error:
    print("Fehler:", error, file=sys.stderr)
    sys.exit(1)
