// Optional literal display strings. Never account authority or a freshness signal.
import {fixed} from './self-host-display-fixed.mjs';
const powers = ['power_w','pv_dc_w','bkw_w','home_w','grid_import_w','grid_export_w','battery_charge_w','battery_discharge_w'];
const energies = ['pv','home','grid_import','grid_export','battery_charge','battery_discharge'];
const own = (o,k) => Object.prototype.hasOwnProperty.call(o,k);
const record = o => o !== null && typeof o === 'object' && !Array.isArray(o);
const exact = (o,keys) => record(o) && Object.keys(o).length === keys.length && keys.every(k=>own(o,k));
const valid = (v,max=1e7) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max;
const numberText = '-?(?:0|[1-9]\\d{0,7}|[1-9]\\d{0,2}(?:\\.\\d{3}){1,2})(?:,\\d{2})?';
const literal = (s,unit='') => typeof s === 'string' && s.length <= 32 &&
  (s === '—' || new RegExp('^'+numberText+(unit ? ' '+unit : '')+'$').test(s));
const smallFormat = (v,d) => new Intl.NumberFormat('de-DE',{useGrouping:false,minimumFractionDigits:d,maximumFractionDigits:d,roundingMode:'halfExpand'}).format(v || 0);
const power = (v,small=false) => v == null ? '—' : (small ? smallFormat(v>=1000?v/1000:v,v>=1000?2:0) : fixed(v>=1000?v/1000:(v || 0),v>=1000?2:0))+(v>=1000?' kW':' W');
const energy = (v,group=false) => v == null ? '—' : fixed(v || 0,2,group)+(group?'':' kWh');

export function checkedDisplay(input, raw, verify=false) {
  try {
    if (!record(input) || !record(raw) || JSON.stringify(input).length > 4096 || ![1,2].includes(input.version)) return null;
    const history = own(raw,'month_id');
    const keys = history ? ['version','kind','month_id','year_id','energy'] : ['version','kind','energy_date','small','power','battery','energy'];
    if (input.version === 2) keys.push('time');
    if (!exact(input,keys) || input.kind !== (history?'history':'live')) return null;
    if (input.version === 2) {
      const t=input.time;
      const timeKeys=history?['status']:['small','status','monthLabel','yearLabel'];
      if (!exact(t,timeKeys)) return null;
      if (timeKeys.some(k=>typeof t[k]!=='string'||t[k].length>160||/[<>\r\n]/.test(t[k]))) return null;
      if (history) {
        if (!/^Stand \d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC · alle 6 Stunden$/.test(t.status)) return null;
      } else if (!/^Stand: \d{2}\.\d{2}\.\d{2}, \d{2}:\d{2}$/.test(t.small)
        || !/^Stand \d{2}\.\d{2}\.\d{4}, \d{2}:\d{2} Uhr · Auto alle 60 s · Tageswerte aus HA-Statistik$/.test(t.status)
        || !/^MONAT · \d{4}-\d{2}$/.test(t.monthLabel) || !/^JAHR · \d{4}$/.test(t.yearLabel)) return null;
    }
    const energyKeys = (history?['month','year']:['today']).flatMap(p=>energies.map(k=>`${p}_${k}_kwh`));
    if (!exact(input.energy,energyKeys)) return null;
    for (const k of energyKeys) {
      const v = raw[k];
      if (v != null && !valid(v)) return null;
      if (!literal(input.energy[k], history?'':'kWh') || (v == null) !== (input.energy[k] === '—') ||
          (verify && input.energy[k] !== energy(v,history))) return null;
    }
    if (history) {
      if (input.month_id !== raw.month_id || input.year_id !== raw.year_id) return null;
    } else {
      if (input.energy_date !== raw.energy_date || !exact(input.power,powers) || !exact(input.small,['solar','home','battery'])) return null;
      for (const k of powers) {
        const v=raw[k];
        if (v != null && !valid(v)) return null;
        if (!literal(input.power[k],'(?:W|kW)') || (v == null) !== (input.power[k] === '—') ||
            (verify && input.power[k] !== power(v))) return null;
      }
      const b=raw.battery_soc;
      if (b != null && !valid(b,100)) return null;
      if (!literal(input.battery,'%') || (b == null) !== (input.battery === '—') ||
          (verify && input.battery !== (b == null?'—':fixed(b || 0,0)+' %'))) return null;
      for (const [k,v] of [['solar',raw.power_w],['home',raw.home_w],['battery',b]]) {
        const s=input.small[k];
        if (!literal(s,k==='battery'?'%':'(?:W|kW)') || (v == null) !== (s === '—')) return null;
        if (verify && s !== (k==='battery'?(b == null?'—':smallFormat(b,0)+' %'):power(v,true))) return null;
      }
    }
    // Reconstruct rather than retaining unexpected object prototypes/references.
    return JSON.parse(JSON.stringify(input));
  } catch { return null; }
}
