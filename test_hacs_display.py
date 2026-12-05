"""Optional display strings retain the existing raw upload and formatting."""
import copy
import importlib.util
from pathlib import Path
import unittest

component = Path(__file__).parent / 'custom_components/solaranlage_echo/display.py'
spec = importlib.util.spec_from_file_location('solar_display_test', component)
display = importlib.util.module_from_spec(spec)
spec.loader.exec_module(display)


class DisplayTests(unittest.TestCase):
    def test_rounding_matches_each_existing_display(self):
        value = display.display_values({'energy_date': '2026-12-05', 'power_w': 2.5,
                                       'home_w': 1250, 'battery_soc': 72.5})
        self.assertEqual(value['small'], {'solar': '3 W', 'home': '1,25 kW', 'battery': '73 %'})
        self.assertEqual(value['power']['power_w'], '2 W')
        self.assertEqual(value['battery'], '72 %')

    def test_absent_invalid_and_zero_are_distinct(self):
        for value in (None, True, float('nan'), float('inf'), -1, 10000001, '12'):
            self.assertEqual(display._power(value), '—')
        self.assertEqual(display._power(-0.0), '0 W')
        self.assertEqual(display._power(0), '0 W')

    def test_raw_upload_and_authoritative_status_are_untouched(self):
        raw = {'energy_date': '2026-12-05', 'power_w': 0, 'home_w': None}
        original = copy.deepcopy(raw)
        text = display.display_values(raw)
        self.assertEqual(raw, original)
        self.assertEqual(text['version'], 1)
        self.assertNotIn('sampleTime', text)
        self.assertNotIn('stale', text)
        self.assertEqual(text['power']['home_w'], '—')

    def test_history_grouping_and_period_identifiers(self):
        text = display.display_values({'kind': 'history', 'month_id': '2026-12',
                                       'year_id': '2026', 'month_pv_kwh': 1234.565})
        self.assertEqual(text['energy']['month_pv_kwh'], '1.234,57')
        self.assertEqual(text['energy']['year_pv_kwh'], '—')
        self.assertEqual(text['month_id'], '2026-12')


if __name__ == '__main__':
    unittest.main()
