"""Real Chromium smoke tests; Python Playwright required (not a runtime dependency)."""
import json, threading, os
from pathlib import Path
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]
server=ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=str(root)))
threading.Thread(target=server.serve_forever,daemon=True).start()
base=f'http://127.0.0.1:{server.server_port}'
try:
 with sync_playwright() as p:
  browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox'])
  page=browser.new_page(viewport={'width':1280,'height':800});errors=[];page.on('pageerror',lambda error:errors.append(str(error)))
  page.set_content((root/'tests/demo.html').read_text());page.add_script_tag(path=str(root/'extension/collector.js'))
  assert page.evaluate('window.__motionScope.start().ok')
  page.wait_for_timeout(350);page.click('#stall');page.click('#shiftButton');page.wait_for_timeout(1100)
  report=page.evaluate('window.__motionScope.stop().report')
  assert len(report['frames'])>20, report
  assert max(f['dt'] for f in report['frames'])>70
  assert any(e['kind']=='longtask' and e['duration']>=100 for e in report['events']), report['events']
  assert any(e['kind']=='layout-shift' and not e['hadRecentInput'] for e in report['events']),report['events']
  assert any(a['name']=='rotate' for a in report['animations']),report['animations']
  assert not page.evaluate('window.__motionScope.status().active')
  print(f"PASS collector: {len(report['frames'])} frames, {len(report['events'])} events, {len(report['animations'])} animations; detected real stall and shift")
  page2=browser.new_page(viewport={'width':1280,'height':800});page2.on('pageerror',lambda error:errors.append(str(error)));page=page2
  html=(root/'extension/report.html').read_text().replace('<link rel="stylesheet" href="report.css">','').replace('<script type="module" src="report.js"></script>','')
  page.set_content(html);page.add_style_tag(path=str(root/'extension/report.css'))
  code=(root/'extension/metrics.js').read_text().replace('export function','function')+'\n'+(root/'extension/report.js').read_text().split('\n',1)[1]
  page.add_script_tag(content=code);page.locator('#demo').click();assert page.locator('#metrics .metric').count()==6
  assert 'Synthetic example' in page.locator('#notice').inner_text()
  page.select_option('#threshold','50');page.locator('#cursor').fill('50');assert 'Frame 51' in page.locator('#traceInfo').inner_text()
  payload={'name':'recording.json','mimeType':'application/json','buffer':json.dumps(report).encode()}
  page.locator('#import').set_input_files(payload);assert 'Recording loaded' in page.locator('#notice').inner_text()
  page.locator('#baseline').set_input_files(payload);assert page.locator('#comparison tr').count()==5
  page.select_option('#filter','longtask');assert page.locator('#events .event').count()>=1
  with page.expect_download() as info:page.locator('#export').click()
  assert info.value.suggested_filename=='motionscope-report.json'
  page.screenshot(path=str(root.parent/'motionscope-preview.png'),full_page=True)
  page.set_viewport_size({'width':390,'height':844});assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
  assert not errors,errors
  print('PASS report: demo, real JSON import, baseline comparison, cursor, filtering, export, mobile layout; no page errors')
  browser.close()
finally:server.shutdown()
