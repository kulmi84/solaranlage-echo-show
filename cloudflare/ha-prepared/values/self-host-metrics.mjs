import {checkedPrepared} from "../prepared-display.mjs";
import {checkedDisplay} from "./self-host-display-text.mjs";
function failure(code) { throw new Error(code); }
export function metrics(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) failure('invalid_data');
  const result = {};
  const keys = input.kind === 'history'
    ? ['month', 'year'].flatMap(p => ['pv', 'home', 'grid_import', 'grid_export', 'battery_charge', 'battery_discharge'].map(k => `${p}_${k}_kwh`))
    : ['power_w', 'pv_dc_w', 'bkw_w', 'home_w', 'grid_import_w', 'grid_export_w', 'battery_soc', 'battery_charge_w', 'battery_discharge_w',
       ...['pv', 'home', 'grid_import', 'grid_export', 'battery_charge', 'battery_discharge'].map(k => `today_${k}_kwh`)];
  for (const key of keys) {
    const v = input[key];
    if (v == null) result[key] = null;
    else if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > (key === 'battery_soc' ? 100 : 10000000)) failure('invalid_metric');
    else result[key] = v;
  }
  if (input.kind === 'history') {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(input.month_id || '') || !/^\d{4}$/.test(input.year_id || '') || !input.month_id.startsWith(input.year_id + '-')) failure('invalid_period');
    Object.assign(result, { month_id: input.month_id, year_id: input.year_id });
  } else {
    if (result.power_w === null || !/^\d{4}-\d{2}-\d{2}$/.test(input.energy_date || '')) failure('invalid_data');
    result.energy_date = input.energy_date;
  }
  const hasPrepared = Object.prototype.hasOwnProperty.call(input,'prepared');
  const prepared = hasPrepared ? checkedPrepared(input.prepared, input.kind==='history'?'history':'live') : null;
  if(hasPrepared && !prepared)failure('invalid_prepared_display');
  const display = checkedDisplay(input.display, result, !prepared);
  if(prepared && !display)failure('invalid_prepared_display');
  if(prepared)result.prepared=JSON.parse(JSON.stringify(prepared));
  if (display) result.display = display;
  return result;
}
