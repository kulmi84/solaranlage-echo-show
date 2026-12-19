"""Upload-bound HA time texts and unchanged uploader behavior."""
import copy
from datetime import datetime
import importlib.util
from pathlib import Path
import unittest
from test_hacs import UploadTests
spec=importlib.util.spec_from_file_location('time_display',Path(__file__).parent/'custom_components/solaranlage_echo/display.py')
display=importlib.util.module_from_spec(spec);spec.loader.exec_module(display)

class TimeDisplayTests(unittest.TestCase):
    def test_literal_date_time_dst_and_raw_values_are_preserved(self):
        raw={'energy_date':'2026-03-29','power_w':1250,'home_w':400,'battery_soc':50}
        before=copy.deepcopy(raw)
        for at in ['2026-03-29T01:59:00+01:00','2026-03-29T03:01:00+02:00','2026-10-25T02:01:00+02:00','2026-10-25T02:01:00+01:00']:
            now=datetime.fromisoformat(at);result=display.display_values(raw,now)
            self.assertEqual(result['version'],2)
            self.assertEqual(result['small'],display.display_values(raw)['small'])
            self.assertEqual(result['time']['small'],now.strftime('Stand: %d.%m.%y, %H:%M'))
            self.assertIn(now.strftime('%d.%m.%Y, %H:%M'),result['time']['status'])
            self.assertNotIn('Veraltet',str(result));self.assertNotIn('sampleTime',result)
        self.assertEqual(raw,before)

    def test_history_has_literal_utc_stand_time_and_unchanged_energy(self):
        raw={'kind':'history','month_id':'2026-12','year_id':'2026','month_pv_kwh':1234.5}
        result=display.display_values(raw,datetime.fromisoformat('2026-12-19T22:04:00+01:00'))
        self.assertEqual(result['time']['status'],'Stand 2026-12-19 21:04 UTC · alle 6 Stunden')
        self.assertEqual(result['energy']['month_pv_kwh'],'1.234,50')
        self.assertRaises(ValueError,display.display_values,raw,datetime(2026,12,19))

class TimeUploadTests(UploadTests):
    async def test_real_uploader_includes_time_text_without_extra_requests(self):
        instance,_=self.create();await instance.upload()
        calls=instance.relay.call.call_args_list
        self.assertEqual(len(calls),2)
        for call in calls:
            raw=call.args[2];self.assertEqual(raw['display']['version'],2)
            self.assertTrue(raw['display']['time']['status'].startswith('Stand '))
            self.assertNotIn('at',raw['display']['time'])
            self.assertNotIn('write_token',raw)
            self.assertNotIn('sampleTime',raw['display'])
