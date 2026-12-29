"""Complete literal display packets, prepared in Home Assistant only.

Expiry alternatives preserve the existing day/month/year rollover behaviour
without asking the relay to format values, labels, units or dates.
"""
from datetime import timedelta
from .display import display_values


def _boundaries(now):
    midnight = now.replace(hour=0, minute=0, second=0, microsecond=0)
    day = midnight + timedelta(days=1)
    month = midnight.replace(day=1)
    month = month.replace(year=month.year + 1, month=1) if month.month == 12 else month.replace(month=month.month + 1)
    year = midnight.replace(year=midnight.year + 1, month=1, day=1)
    return {"day": int(day.timestamp() * 1000), "month": int(month.timestamp() * 1000), "year": int(year.timestamp() * 1000)}


def _history_values(display, month_ok, year_ok, status):
    values = {"historyStatus": status, "notice": ""}
    for prefix, valid in (("month", month_ok), ("year", year_ok)):
        def energy(name):
            return display["energy"][f"{prefix}_{name}_kwh"] if display and valid else "—"
        for i, name in enumerate(("pv", "home", "grid_export", "battery_charge")):
            values[f"{prefix}{i}v"] = energy(name)
        values[f"{prefix}2e"] = "Bezug " + energy("grid_import") + " kWh"
        values[f"{prefix}3e"] = "↓ " + energy("battery_discharge") + " kWh"
    return values


def prepared_values(payload, now):
    """Return versioned packets with the exact existing Alexa field contract."""
    display = display_values(payload, now)
    expires = _boundaries(now)
    if payload.get("kind") == "history":
        month_ok = payload["month_id"] == now.strftime("%Y-%m")
        year_ok = payload["year_id"] == now.strftime("%Y")
        status = display["time"]["status"]
        return {"version": 1, "kind": "history", "expires": {k: expires[k] for k in ("month", "year")},
                "variants": {str(mask): _history_values(display, month_ok and not mask & 1, year_ok and not mask & 2, status)
                             for mask in range(4)}}
    power = display["power"]
    live = {"live0v": power["power_w"], "live0d": "PV " + power["pv_dc_w"], "live0e": "BKW " + power["bkw_w"],
            "live1v": power["home_w"], "live2v": power["grid_export_w"], "live2e": "Bezug " + power["grid_import_w"],
            "live3v": display["battery"], "live3d": "Laden " + power["battery_charge_w"], "live3e": "Entladen " + power["battery_discharge_w"],
            "status": display["time"]["status"], "stale": False, "notice": ""}
    def with_day(valid):
        result = dict(live)
        def energy(name):
            return display["energy"][f"today_{name}_kwh"] if valid else "—"
        for i, name in enumerate(("pv", "home", "grid_export", "battery_charge")):
            result[f"daily{i}v"] = energy(name)
        result["daily2e"] = "Bezug " + energy("grid_import")
        result["daily3e"] = "Entladen " + energy("battery_discharge")
        return result
    return {"version": 1, "kind": "live", "expires": {"day": expires["day"]},
            "small": {**display["small"], "stamp": display["time"]["small"], "stale": False, "updateMessage": ""},
            "live": with_day(payload["energy_date"] == now.date().isoformat()), "dayExpired": with_day(False),
            "labels": {key: display["time"][key] for key in ("monthLabel", "yearLabel")},
            "emptyHistory": _history_values(None, False, False, "Noch keine Monats- und Jahreswerte"),
            "unavailableHistory": _history_values(None, False, False, "Monats- und Jahreswerte nicht verfügbar"),
            "reader": {"local_date": now.date().isoformat(), "received_local": now.strftime("%H:%M")}}
