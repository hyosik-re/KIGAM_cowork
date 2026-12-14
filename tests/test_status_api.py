import importlib.util
from pathlib import Path
from unittest.mock import patch
import unittest
import requests

spec=importlib.util.spec_from_file_location('api',Path.cwd()/'api/index.py')
api=importlib.util.module_from_spec(spec);spec.loader.exec_module(api)

class StatusTests(unittest.TestCase):
    def hydro(self,n,total=None):
        payload={'features':[{'properties':{'LEGEND':'A'},'geometry':{'type':'Point','coordinates':[127,36]}}]*n}
        if total is not None:payload['totalFeatures']=total
        with patch.object(api,'get_json',return_value=payload),patch.object(api,'cache_get',return_value=None),patch.object(api,'cache_set'):
            return api.hydro_map('hydrogeology',36,127,37,128)
    def test_exact_limit_not_false_alarm(self):
        self.assertTrue(self.hydro(800,800)['query_complete'])
    def test_over_limit_is_explicit(self):
        d=self.hydro(801,999);self.assertFalse(d['query_complete']);self.assertEqual(len(d['features']),800)
    def test_unknown_total_extra_feature(self):
        self.assertFalse(self.hydro(801,'unknown')['query_complete'])
    def test_upstream_cap_reported_total(self):
        self.assertFalse(self.hydro(500,1000)['query_complete'])
    def test_empty_success(self):
        d=self.hydro(0,0);self.assertTrue(d['query_complete']);self.assertIn('fetched_at',d)
    def test_invalid_not_empty(self):
        with patch.object(api,'get_json',return_value={'error':'oops'}),patch.object(api,'cache_get',return_value=None):
            with self.assertRaises(api.HTTPException) as cm:api.hydro_map('depth',36,127,37,128)
            self.assertEqual(cm.exception.headers['X-Data-Error'],'invalid_response')
    def test_transport_errors(self):
        for exc,expected in [(requests.Timeout(),'timeout'),(requests.exceptions.SSLError(),'tls'),(requests.ConnectionError(),'unavailable'),(ValueError(),'invalid_response')]:
            with patch.object(api.requests,'get',side_effect=exc):
                with self.assertRaises(api.HTTPException) as cm:api.get_json('https://example.com',params={})
                self.assertEqual(cm.exception.headers['X-Data-Error'],expected)
    def test_auth_http_and_service_errors(self):
        response=requests.Response();response.status_code=403
        with patch.object(api.requests,'get',side_effect=requests.HTTPError(response=response)):
            with self.assertRaises(api.HTTPException) as cm:api.get_json('https://example.com',params={})
            self.assertEqual(cm.exception.headers['X-Data-Error'],'auth')
        with self.assertRaises(api.HTTPException) as cm:api._check_gims_error({'response':{'resultCode':'INVALID_KEY'}})
        self.assertEqual(cm.exception.headers['X-Data-Error'],'auth')
        api._check_gims_error({'resultCode':'NORMAL_SERVICE','items':[]})

if __name__=='__main__':unittest.main()
