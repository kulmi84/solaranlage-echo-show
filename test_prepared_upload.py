"""Exercise the actual uploader: no second minute call, no extra recorder work."""
import copy
import json
from test_hacs import UploadTests
from unittest.mock import patch


class PreparedUploadTests(UploadTests):
    async def test_complete_live_and_history_packets_follow_existing_cadence(self):
        instance, _ = self.create()
        await instance.upload()
        first_calls = instance.relay.call.call_args_list
        self.assertEqual(len(first_calls), 2)
        for call in first_calls:
            data = call.args[2]
            self.assertIn('prepared', data)
            self.assertLess(len(json.dumps(data, ensure_ascii=False).encode()), 8192)
            self.assertNotIn('write_token', json.dumps(data))
        small = copy.deepcopy(first_calls[0].args[2]['prepared']['small'])
        self.assertEqual(small['solar'], '5 W')
        self.assertEqual(first_calls[1].args[2]['prepared']['kind'], 'history')
        self.assertEqual(instance.hass.services.async_call.await_count, 3)
        await instance.upload()
        self.assertEqual(instance.relay.call.await_count, 3)
        self.assertEqual(instance.hass.services.async_call.await_count, 4)
        self.assertEqual(instance.relay.call.call_args_list[2].args[2]['prepared']['small'], small)

    async def test_setup_retains_exact_sixty_second_schedule(self):
        from test_hacs import upload
        from types import SimpleNamespace
        from unittest.mock import Mock, AsyncMock
        instance, _ = self.create()
        hass = instance.hass
        hass.data = {}
        hass.is_running = False
        hass.config_entries = SimpleNamespace(async_forward_entry_setups=AsyncMock())
        hass.bus = SimpleNamespace(async_listen_once=Mock())
        instance.entry.entry_id = 'synthetic'
        instance.entry.async_on_unload = Mock()
        instance.entry.add_update_listener = Mock()
        with patch.object(upload, 'migrate_relay_address', AsyncMock()), patch.object(upload, 'async_track_time_interval') as track:
            await upload.async_setup_entry(hass, instance.entry)
        self.assertEqual(track.call_args.args[2].total_seconds(), 60)
