from unittest.mock import patch,Mock
from datetime import datetime
import os
from api import index as api
def row(time, temp, hourly, daily):
 fields=['0']*26
 for i,v in [(0,time),(1,133),(11,temp),(15,hourly),(16,daily)]: fields[i]=str(v)
 return ' '.join(fields)
def run(lines):
 response=Mock(text='\n'.join(lines))
 with patch.dict(api._CACHE,{},clear=True),patch.dict(os.environ,{'KMA_AUTH_KEY':'test'}),patch.object(api,'_nearest_kma_station',return_value={'id':133}),patch.object(api,'_kma_period',return_value=(datetime(2026,12,12),datetime(2026,12,12,23))),patch.object(api.requests,'get',return_value=response):
  _,rows,*_=api._kma_observations(36,127)
  daily=api._daily_weather(rows)

  return rows,daily[0]
import unittest
class WeatherAndMap(unittest.TestCase):
 def test_rain_without_temperature(self):
  base=[row('20261212%02d00'%n,5,0,0) for n in range(23)]
  for temp,count in [(5,24),(-9,23),('missing',23)]:
   rows,day=run(base+[row('202612122300',temp,8,8)])
   self.assertEqual((len(rows),day['temperature_count'],day['rainfall']),(24,count,8))
 def test_unknown_and_zero(self):
  for value,expected in [('missing',None),('nan',None),(0,0)]:
   self.assertEqual(run([row('202612122300',3,value,value)])[1]['rainfall'],expected)
  self.assertIsNone(run([row('202612120900',3,0,0)])[1]['rainfall'])
  self.assertEqual(run([row('20261212%02d00'%n,5,1,'missing') for n in range(24)])[1]['rainfall'],24)
 def test_fallback_cache_and_outage(self):
  bbox=(36.366,127.344,36.39,127.375)
  with patch.dict(api._CACHE,{},clear=True),patch.object(api,'_overpass',return_value=None),patch.object(api,'_tile_landuse',return_value=[{'type':'Feature'}]) as tile:
   result=api.landuse(*bbox)
   self.assertEqual(result['source'],'OpenFreeMap')
   self.assertEqual(result,api.landuse(*bbox))
   self.assertEqual(tile.call_count,1)
   api._CACHE.pop(next(k for k in api._CACHE if not k.endswith(':last')))
   tile.side_effect=ValueError()
   self.assertTrue(api.landuse(*bbox)['stale'])
   with self.assertRaises(api.HTTPException) as err:api.landuse(35.85,126.96,35.87,126.99)
   self.assertEqual(err.exception.status_code,503)
 def test_rate_limit(self):
  with patch.dict(api._CACHE,{},clear=True),patch.object(api.requests,'get',return_value=Mock(status_code=429,headers={'Retry-After':'120'})) as get:
   for _ in range(2):self.assertIsNone(api._overpass(36,127,36.01,127.01))
   self.assertEqual(get.call_count,2)

 def test_transient_weather_timeout_then_cache(self):
  response=Mock(text=row('202612122300',3,8,8))
  end=datetime(2026,12,12,23)
  with patch.dict(api._CACHE,{},clear=True),patch.dict(os.environ,{'KMA_AUTH_KEY':'test'}),patch.object(api,'_kma_period',return_value=(end,end)),patch.object(api.requests,'get',side_effect=[api.requests.Timeout(),response]) as get:
   for _ in range(2):
    self.assertEqual(api._kma_observations(36,127)[1][0]['rainfall'],8)
   self.assertEqual(get.call_count,2)
   self.assertLess(sum(get.call_args.kwargs['timeout'])*2,60)
 def test_no_retry_for_rate_limit(self):
  response=Mock(status_code=429)
  end=datetime(2026,12,12,23)
  with patch.dict(api._CACHE,{},clear=True),patch.dict(os.environ,{'KMA_AUTH_KEY':'test'}),patch.object(api,'_kma_period',return_value=(end,end)),patch.object(api.requests,'get',side_effect=api.requests.HTTPError(response=response)) as get:
   with self.assertRaises(api.HTTPException):api._kma_observations(36,127)
   self.assertEqual(get.call_count,1)
