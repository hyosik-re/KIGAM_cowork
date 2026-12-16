import os
from datetime import datetime, timedelta, timezone
import unittest
from unittest.mock import patch
from test_status_api import api


class GroundwaterTests(unittest.TestCase):
    def setUp(self):
        self.daily = {"status": "success", "data": [
            {"obsrvnDt": "2025-01-03T00:00:00", "wtlv": "44.52", "elcdVl": 768, "wttmVl": 16.74},
            {"obsrvnDt": "2025-01-02T00:00:00", "wtlv": 0, "elcdVl": -9}]}
        for item in [patch.dict(os.environ, GIMS_API_KEY='test'),
                     patch.object(api, 'cache_get', return_value=None),
                     patch.object(api, 'cache_set')]:
            item.start()
            self.addCleanup(item.stop)

    def test_daily_on_outage(self):
        today = datetime.now(timezone(timedelta(hours=9))).date()
        self.daily['data'][0]['obsrvnDt'] = today.isoformat()
        self.daily['data'][1]['obsrvnDt'] = (today - timedelta(days=1)).isoformat()
        with patch.object(api, 'get_json', side_effect=[api.HTTPException(502), self.daily]) as get:
            data = api.groundwater_level(65016, None, None)
        self.assertEqual(get.call_args.kwargs['params']['gwelNo'], 65016)
        self.assertEqual(get.call_args.kwargs['params']['hrUnitId'], '4')
        self.assertEqual(data['interval'], 'daily')
        self.assertEqual(data['period']['end'], today.isoformat())
        self.assertIsNone(data['series'][0]['ec'])
        self.assertEqual(data['series'][0]['level_elev'], 0)
        self.assertEqual(data['series'][-1]['level_elev'], 44.52)
        self.assertIsNone(data['series'][-1]['level_depth'])

    def test_hourly_first(self):
        with patch.object(api,'get_json',return_value={'data':[{'ymd':'2025010311','elev':41,'lev':3}]}) as get:
            data = api.groundwater_level(9858, None, None)
        self.assertEqual(get.call_count, 1)
        self.assertEqual(data['interval'], 'hourly')
        self.assertEqual(data['series'][0]['level_depth'], 3)

    def test_date_filter(self):
        with patch.object(api,'get_json',return_value=self.daily):
            data = api.groundwater_level(9858, '2025-01-02', '2025-01-02')
        self.assertEqual(len(data['series']),1)

    def test_no_data_vs_bad_response(self):
        with patch.object(api,'get_json',return_value={'status':'success','data':[]}):
            self.assertEqual(api.groundwater_level(9858,None,None)['series'],[])
        with patch.object(api,'get_json',return_value={'status':'fail','data':[]}):
            with self.assertRaises(api.HTTPException):
                api.groundwater_level(9858,None,None)
