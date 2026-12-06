"""Public-export parser and transport: recorded OREE files and adversarial rows."""
import asyncio
from datetime import date, datetime, timedelta, timezone
import hashlib
import io
import json
from pathlib import Path
import unittest
from unittest.mock import patch
import aiohttp
from test_api import api, payload

FIXTURES=Path(__file__).parent/'fixtures'
HEADER=['Година','Ціна, грн/МВт.год']
def rows(day):
    a,b=api.day_bounds(day)
    return [HEADER]+[[f'{i:02d}:00','3 780,00'] for i in range(1,int((b-a).total_seconds()/3600)+1)]

class ParseTests(unittest.TestCase):
    def test_real_workbooks_today_tomorrow_dst_and_unpublished(self):
        metadata=json.loads((FIXTURES/'sources.json').read_text())
        for item in metadata['files']:
            raw=(FIXTURES/item['file']).read_bytes()
            with self.subTest(day=item['date']):
                self.assertEqual(hashlib.sha256(raw).hexdigest(),item['sha256'])
                out=api.parse_export(raw,date.fromisoformat(item['date']))
                self.assertEqual(out['status'],item['status'])
                self.assertEqual(len(out['prices']),item['periods'])
                if out['prices']:
                    self.assertEqual(out['prices'][0]['start'][:10],item['date'])
        first=api.parse_export((FIXTURES/'2026-12-06.xls').read_bytes(),date(2026,12,6))
        self.assertEqual(first['prices'][0]['price'],10)
        tomorrow=api.parse_export((FIXTURES/'2026-12-07.xls').read_bytes(),date(2026,12,7))
        self.assertAlmostEqual(tomorrow['prices'][0]['price'],14.97786)
        fall=api.parse_export((FIXTURES/'2026-10-25.xls').read_bytes(),date(2026,10,25))
        starts=[r['start'] for r in fall['prices'] if 'T03:00:' in r['start']]
        self.assertEqual(starts,['2026-10-25T03:00:00+03:00','2026-10-25T03:00:00+02:00'])

    def test_locale_prices_zero_negative_and_invalid(self):
        for value,expected in [('10 000,00',10000),('1\u00a0234,50',1234.5),('1\u202f234,50',1234.5),('0',0),('-1 250,75',-1250.75), (0,0),(-12.5,-12.5)]:
            self.assertEqual(api.parse_export_price(value),expected)
        for value in ['',None,True,'—','1,000.20','1 23,45','NaN',float('nan'),float('inf'),10**1000,'1e3']:
            with self.subTest(value=str(value)[:20]),self.assertRaises(api.PriceDataError):api.parse_export_price(value)

    def test_rejects_bad_headers_duplicate_missing_and_reordered_periods(self):
        day=date(2026,12,6)
        for data in [[],[['Error']], [['Година','Ціна, EUR/MWh']]+rows(day)[1:],rows(day)[:-1],rows(day)+[['25:00','1']]]:
            with self.assertRaises(api.PriceDataError):api.normalize_export_rows(data,day)
        for mutation in ['duplicate','reorder','missing_price','bad_price']:
            data=rows(day)
            if mutation=='duplicate':data[2][0]='01:00'
            elif mutation=='reorder':data[1],data[2]=data[2],data[1]
            elif mutation=='missing_price':data[1]=['01:00']
            else:data[1][1]=''
            with self.assertRaises(api.PriceDataError):api.normalize_export_rows(data,day)

    def test_rejects_html_empty_corrupt_and_large_bodies(self):
        for raw in [b'',b'<html>captcha</html>',b'PKfake',bytes.fromhex('d0cf11e0a1b11ae1')+b'broken',b'x'*(api.MAX_EXPORT_BYTES+1)]:
            with self.assertRaises(api.PriceDataError):api.parse_export(raw,date(2026,12,6))

class Content:
    def __init__(self,data):self.data=data
    async def iter_chunked(self,n):
        for i in range(0,len(self.data),n):yield self.data[i:i+n]
class Response:
    def __init__(self,data=b'',status=200,error=None,length=None):
        self.content=Content(data);self.status=status;self.error=error;self.content_length=length
    async def __aenter__(self):
        if self.error:raise self.error
        return self
    async def __aexit__(self,*args):pass
class Session:
    def __init__(self,response):self.response=response;self.calls=[]
    def get(self,*args,**kwargs):self.calls.append((args,kwargs));return self.response

class TransportTests(unittest.IsolatedAsyncioTestCase):
    async def test_no_key_fixed_url_and_parser_off_event_loop(self):
        day=date(2026,12,6);session=Session(Response((FIXTURES/'2026-12-06.xls').read_bytes()))
        with patch.object(api.asyncio,'to_thread',wraps=asyncio.to_thread) as thread:
            result=await api.fetch_day(session,None,day)
            self.assertEqual(result['status'],'ok');thread.assert_awaited_once()
        args,kwargs=session.calls[0]
        self.assertEqual(args[0],api.EXPORT_ROOT+'/06.12.2026/DAM/2')
        self.assertFalse(kwargs['allow_redirects']);self.assertNotIn('X-API-KEY',kwargs['headers'])
        self.assertNotIn('params',kwargs)

    async def test_errors_never_become_unpublished(self):
        cases=[Response(status=s) for s in [204,302,403,429,500]]
        cases += [Response(b'<html>error</html>'),Response(error=asyncio.TimeoutError()),Response(error=aiohttp.ClientError('SECRET')),
                  Response(b'x',length=api.MAX_EXPORT_BYTES+1),Response(b'x'*(api.MAX_EXPORT_BYTES+1))]
        for response in cases:
            result=await api.fetch_day(Session(response),None,date(2026,12,6))
            self.assertEqual(result['status'],'error');self.assertEqual(result['prices'],[])
            self.assertNotIn('SECRET',str(result))

    async def test_header_only_is_unpublished_only_for_future(self):
        raw=(FIXTURES/'2026-12-09.xls').read_bytes()
        for day in [date(2000,1,1),date(2099,1,1)]:
            result=await api.fetch_day(Session(Response(raw)),None,day)
            self.assertEqual(result['status'],'not_published' if day.year==2099 else 'error')

    async def test_no_key_feed_cache_midnight_and_independent_days(self):
        now=datetime(2026,12,6,21,50,tzinfo=timezone.utc);feed=api.PriceFeed(None)
        async def fake(session,key,day):
            self.assertIsNone(key)
            return api.normalize_export_rows(rows(day),day)
        with patch.object(api,'fetch_day',side_effect=fake) as fetch:
            await asyncio.gather(feed.refresh(now),feed.refresh(now));self.assertEqual(fetch.call_count,2)
            self.assertEqual(feed.attributes(now)['source_method'],'public_xls')
            await feed.refresh(now+timedelta(minutes=10));self.assertEqual(fetch.call_count,4)
            self.assertEqual(feed.attributes(now+timedelta(minutes=10))['today']['date'],'2026-12-07')
        async def partial(session,key,day):
            return {'date':day.isoformat(),'status':'error','prices':[],'error':'fetch_error'} if day==date(2026,12,7) else api.normalize_export_rows(rows(day),day)
        with patch.object(api,'fetch_day',side_effect=partial):await feed.refresh(now+timedelta(minutes=40))
        self.assertIsNone(feed.current_price(now+timedelta(minutes=40)))
        self.assertEqual(feed.attributes(now+timedelta(minutes=40))['tomorrow']['status'],'ok')
