"""Browser geolocation regressions with controlled callbacks, never real GPS."""
import json
import os
from pathlib import Path
import shutil
import socket
import subprocess
import tempfile
import time
import urllib.request
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[2]
OUTPUT = ROOT / 'docs/verification'
OUTPUT.mkdir(parents=True, exist_ok=True)
rows = []
MOCK = """(() => {
  Object.defineProperty(navigator, 'geolocation', {value: {
    getCurrentPosition(success, failure, options) {
      window.geoRequest = {success, failure, options};
    }
  }, configurable: true});
})();"""

def verify(browser, url, lang):
    context = browser.new_context(viewport={'width': 1280, 'height': 800})
    context.add_init_script(MOCK)
    page = context.new_page()
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.goto(url, wait_until='networkidle')
    if lang == 'en':
        page.locator('[data-lang-toggle]').click()
    page.locator('[data-welcome-guest]').click()
    page.locator('[data-bottom-nav="map"]').click()
    button = page.locator('[data-map-gps]')
    origin = page.locator('[data-map-origin]')
    initial_origin = origin.inner_text()
    cases = {
        1: ('لم يتم السماح', 'Location access was denied'),
        2: ('تعذر الحصول', 'currently unavailable'),
        3: ('انتهت مهلة', 'timed out'),
        99: ('تعذر تحديد', 'Could not determine'),
    }
    for code, messages in cases.items():
        button.click()
        expect(button).to_be_disabled()
        assert page.evaluate('window.geoRequest.options.timeout') == 15000
        page.evaluate('(code) => window.geoRequest.failure({code})', code)
        status = page.locator('[data-map-gps-status]')
        expect(status).to_contain_text(messages[lang == 'en'])
        expect(origin).to_have_text(initial_origin)
        expect(button).to_be_enabled()
        if code != 1:
            assert ('denied' not in status.inner_text()) and ('لم يتم السماح' not in status.inner_text())
        rows.append({'language': lang, 'case': f'error_{code}', 'status': 'passed'})
    button.click()
    expect(button).to_be_disabled()
    page.evaluate('window.geoRequest.success({coords: {latitude: 31.2, longitude: 29.9}})')
    expect(origin).to_have_text('موقعي الحالي (GPS)' if lang == 'ar' else 'My Current Location (GPS)')
    expect(page.locator('[data-map-gps-status]')).to_have_count(0)
    expect(button).to_be_enabled()
    assert not errors, errors
    rows.append({'language': lang, 'case': 'success_after_failures', 'status': 'passed'})
    context.close()

with tempfile.TemporaryDirectory(prefix='hagati-geolocation-') as temporary:
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0))
        port = sock.getsockname()[1]
    env = dict(os.environ, NODE_ENV='production', DEMO_MODE_ENABLED='1', PORT=str(port), HAGATI_DATA_DIR=temporary)
    for key in ('ELEVENLABS_API_KEY', 'ELEVENLABS_VOICE_ID', 'AZURE_SPEECH_KEY', 'AZURE_SPEECH_REGION', 'GOOGLE_MAPS_BROWSER_KEY', 'KHABEER_API_KEY', 'GEMINI_API_KEY', 'VITE_GOOGLE_MAPS_API_KEY', 'GOOGLE_MAPS_SERVER_API_KEY'):
        env.pop(key, None)
    with open(OUTPUT / 'geolocation-server.log', 'w') as log:
        server = subprocess.Popen(['node', 'server.ts'], cwd=ROOT, env=env, stdout=log, stderr=log)
        try:
            url = f'http://127.0.0.1:{port}'
            for attempt in range(150):
                try:
                    with urllib.request.urlopen(url + '/api/ready', timeout=1) as response:
                        if response.status == 200:
                            break
                except OSError:
                    time.sleep(0.1)
            else:
                raise RuntimeError('Isolated test server did not become ready')
            with sync_playwright() as playwright:
                browser = playwright.chromium.launch(executable_path=shutil.which('chromium'), headless=True, args=['--no-sandbox'])
                for lang in ('ar', 'en'):
                    verify(browser, url, lang)
                    print('PASS geolocation', lang, flush=True)
                browser.close()
        finally:
            server.terminate()
            server.wait(timeout=10)

(OUTPUT / 'geolocation.json').write_text(json.dumps({
    'executedAt': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()),
    'mockGeolocation': True, 'physicalLocationVerified': False, 'results': rows,
}, ensure_ascii=False, indent=2))
