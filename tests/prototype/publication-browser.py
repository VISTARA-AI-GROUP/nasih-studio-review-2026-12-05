"""Lose a real saved HTTP response, reload the UI, and retry the publication.

No model keys, paid calls, private user data or physical-device claims.
"""
import json, os, shutil, socket, subprocess, tempfile, time, urllib.request
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[2]
OUTPUT = ROOT / 'docs/verification'

def wait_js(page, expression, timeout=12000):
    # Poll via CDP evaluation; Playwright's in-page string eval is rejected by CSP.
    deadline = time.monotonic() + timeout / 1000
    while time.monotonic() < deadline:
        if page.evaluate('() => (' + expression + ')'): return
        page.wait_for_timeout(50)
    raise AssertionError('Browser condition timed out: ' + expression)

with tempfile.TemporaryDirectory(prefix='nasih-publication-ui-') as temporary:
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0)); port = sock.getsockname()[1]
    env = dict(os.environ, NODE_ENV='production', DEMO_MODE_ENABLED='1', PORT=str(port), HAGATI_DATA_DIR=temporary, ENGINE_SIMULATE_AI_FAILURE='1')
    for key in ('KHABEER_API_KEY','GEMINI_API_KEY','GOOGLE_MAPS_SERVER_API_KEY','GOOGLE_PLACES_API_KEY','VITE_GOOGLE_MAPS_API_KEY','SYSTEM_OPERATOR_TOKEN','SESSION_HMAC_SECRET'):
        env.pop(key, None)
    with open(OUTPUT / 'publication-browser-server.log', 'w') as log:
        server = subprocess.Popen(['node','server.ts'], cwd=ROOT, env=env, stdout=log, stderr=log)
        try:
            url = f'http://127.0.0.1:{port}'
            for _ in range(150):
                try:
                    if urllib.request.urlopen(url+'/api/ready', timeout=1).status == 200: break
                except OSError: time.sleep(.1)
            else: raise RuntimeError('Server not ready')
            with sync_playwright() as p:
                browser = p.chromium.launch(executable_path=shutil.which('chromium'), headless=True, args=['--no-sandbox'])
                context = browser.new_context(viewport={'width':390,'height':844})
                context.request.post(url+'/api/demo/switch-state', data={'accessState':'phone','role':'individual'})
                count_before = len(context.request.get(url+'/api/data').json()['listings'])
                page = context.new_page()
                attempts = []
                def publish(route):
                    response = route.fetch()
                    attempts.append({'key':route.request.headers.get('idempotency-key'), 'status':response.status, 'id':response.json().get('listingId')})
                    if len(attempts) == 1: route.abort('failed')
                    else: route.fulfill(response=response)
                page.route('**/api/listings', publish)
                def fill_and_approve():
                    if page.locator('[data-welcome-screen]').is_visible():
                        page.locator('[data-welcome-guest]').click()
                    if not page.locator('form').count():
                        page.locator('[data-welcome-action="have"], [data-home-action="have"]').first.click()
                    form = page.locator('form').first
                    form.locator('input[type="text"]').first.fill('سجل اختبار انقطاع الرد')
                    form.locator('textarea').first.fill('تفاصيل صناعية لطلب واحد يحفظ مرة واحدة')
                    page.get_by_role('button', name='مراجعة البيانات قبل النشر', exact=True).click()
                    page.locator('input[type="checkbox"]').first.check()
                    page.get_by_role('button', name='حفظ ونشر بموافقتي الآن', exact=True).click()
                page.goto(url, wait_until='networkidle')
                fill_and_approve()
                expect(page.locator('[data-activate-engine-btn]')).to_have_count(0)
                wait_js(page, 'document.querySelectorAll("button:disabled").length < 20')
                for _ in range(100):
                    if attempts: break
                    page.wait_for_timeout(50)
                assert len(attempts) == 1 and attempts[0]['status'] == 201
                page.reload(wait_until='networkidle')
                fill_and_approve()
                expect(page.locator('[data-activate-engine-btn]')).to_be_visible()
                assert len(attempts) == 2 and attempts[1]['status'] == 200
                assert attempts[0]['key'] == attempts[1]['key'] and attempts[0]['key']
                assert attempts[0]['id'] == attempts[1]['id']
                assert len(context.request.get(url+'/api/data').json()['listings']) == count_before+1
                stored = page.evaluate('Object.keys(sessionStorage).filter(k=>k.startsWith("hm_publication_v1:")).map(k=>sessionStorage.getItem(k)).join(" ")')
                assert 'سجل اختبار' not in stored and 'details' not in stored
                report = {'executedAt':time.strftime('%Y-%m-%dT%H:%M:%SZ',time.gmtime()),'passed':True,'paidAiCalls':0,
                          'actualServerCommittedFirstRequest':True,'firstResponseLost':True,'pageReloaded':True,
                          'retryUsedSameKey':True,'retryReturnedSameListing':True,'listingCountIncrease':1,
                          'statuses':[x['status'] for x in attempts],'physicalMobileVerified':False}
                (OUTPUT/'publication-browser.json').write_text(json.dumps(report,indent=2))
                print(json.dumps(report))
                browser.close()
        finally:
            server.terminate(); server.wait(timeout=10)
