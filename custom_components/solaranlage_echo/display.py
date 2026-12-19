"""Optional versioned display strings; raw measurements remain authoritative.

Upload-bound time text is prepared here; receiving code retains authorization
and period checks. No automatic stale warning is requested for this format. This module has no HA, network, locale or account dependencies.
"""
from decimal import Decimal, ROUND_HALF_UP
from datetime import timezone
import math

POWER_KEYS = ("power_w", "pv_dc_w", "bkw_w", "home_w", "grid_import_w",
              "grid_export_w", "battery_charge_w", "battery_discharge_w")
ENERGY_NAMES = ("pv", "home", "grid_import", "grid_export", "battery_charge", "battery_discharge")


def _number(value, maximum=10_000_000):
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    if not math.isfinite(value) or not 0 <= value <= maximum:
        return None
    # JSON storage canonicalizes -0 to 0; texts must describe that same value.
    return 0 if value == 0 else value


def _fixed(value, digits, *, small=False, grouping=False):
    if value is None:
        return "—"
    if small:
        # Intl.NumberFormat de-DE uses halfExpand, unlike Python's binary
        # half-even formatting used by the existing fullscreen renderer.
        rounded = Decimal(str(value)).quantize(Decimal(1).scaleb(-digits), rounding=ROUND_HALF_UP)
        result = format(rounded, f".{digits}f")
    else:
        result = format(value, f",.{digits}f" if grouping else f".{digits}f")
    return result.replace(",", "_").replace(".", ",").replace("_", ".")


def _power(value, *, small=False):
    value = _number(value)
    if value is None:
        return "—"
    if value >= 1000:
        return _fixed(value / 1000, 2, small=small) + " kW"
    return _fixed(value, 0, small=small) + " W"


def _timed_display(text, observed_at):
    if observed_at is None:
        return text
    if observed_at.tzinfo is None or observed_at.utcoffset() is None:
        raise ValueError("An aware upload timestamp is required")
    text["version"] = 2
    if text["kind"] == "history":
        text["time"] = {"status": "Stand " + observed_at.astimezone(timezone.utc).strftime("%Y-%m-%d %H:%M") + " UTC · alle 6 Stunden"}
    else:
        text["time"] = {"small": observed_at.strftime("Stand: %d.%m.%y, %H:%M"),
                        "status": observed_at.strftime("Stand %d.%m.%Y, %H:%M Uhr") + " · Auto alle 60 s · Tageswerte aus HA-Statistik",
                        "monthLabel": observed_at.strftime("MONAT · %Y-%m"), "yearLabel": observed_at.strftime("JAHR · %Y")}
    return text


def display_values(payload, observed_at=None):
    """Return only deterministic text for the same upload, never credentials.

    Missing values stay missing. Dates are identifiers, not a claim that the
    values are still current when a receiver later renders them.
    """
    if payload.get("kind") == "history":
        return _timed_display({"version": 1, "kind": "history",
                "month_id": payload["month_id"], "year_id": payload["year_id"],
                "energy": {f"{prefix}_{name}_kwh": _fixed(
                    _number(payload.get(f"{prefix}_{name}_kwh")), 2, grouping=True)
                    for prefix in ("month", "year") for name in ENERGY_NAMES}}, observed_at)
    battery = _number(payload.get("battery_soc"), 100)
    return _timed_display({"version": 1, "kind": "live", "energy_date": payload["energy_date"],
            "small": {"solar": _power(payload.get("power_w"), small=True),
                      "home": _power(payload.get("home_w"), small=True),
                      "battery": _fixed(battery, 0, small=True) + " %" if battery is not None else "—"},
            "power": {key: _power(payload.get(key)) for key in POWER_KEYS},
            "battery": _fixed(battery, 0) + " %" if battery is not None else "—",
            "energy": {f"today_{name}_kwh": _fixed(_number(payload.get(f"today_{name}_kwh")), 2) + " kWh"
                       if _number(payload.get(f"today_{name}_kwh")) is not None else "—"
                       for name in ENERGY_NAMES}}, observed_at)
