"""Repeatable UI acceptance checks against an isolated production server.

Requires Python Playwright and a Chromium installation. This checks local camera
fallback attributes/file injection, not a physical phone camera or microphone.
"""
import base64
import json
import os
from pathlib import Path
import re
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
PNG = base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jJ1kAAAAASUVORK5CYII=')
rows = []

def check_width(page):
    assert page.evaluate('document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1'), 'Horizontal overflow'

def verify_matrix(browser, url, language, viewport, device):
    context = browser.new_context(viewport=viewport, locale='ar-EG' if language == 'ar' else 'en-US')
    page = context.new_page()
    page.set_default_timeout(12000)
    errors, publications, external_uploads = [], [], []
    page.on('pageerror', lambda error: errors.append(str(error)))
    def record(request):
        if request.method == 'POST' and request.url.endswith('/api/listings'):
            body = request.post_data_json
            publications.append({'consent': body.get('publishConsent'), 'photos': len(body.get('photos', []))})
        if request.method in ('POST', 'PUT') and not request.url.startswith(url):
            external_uploads.append(request.url.split('?')[0])
    page.on('request', record)
    page.goto(url, wait_until='networkidle')
    expect(page.locator('[data-vistara-hero] button')).to_have_count(3)
    expect(page.locator('[data-welcome-action]')).to_have_count(0)
    expect(page.locator('[data-bottom-nav]')).to_have_count(0)
    expect(page.locator('[data-welcome-login]')).to_be_visible()
    if language == 'en':
        page.locator('[data-lang-toggle]').click()
    page.screenshot(path=str(OUTPUT / f'welcome-{device}-{language}.png'), full_page=True)
    check_width(page)
    for entry in ('have', 'need', 'both', 'all'):
        page.locator('[data-welcome-guest]').click()
        page.locator(f'[data-home-action="{entry}"]').click()
        expect(page.locator('[data-back-home]')).to_be_visible()
        expect(page.locator('[data-home-action]')).to_have_count(0)
        if entry != 'all': expect(page.locator('form').first).to_be_visible()
        page.reload(wait_until='networkidle')
        expect(page.locator('[data-back-home]')).to_be_visible()
        assert page.url.endswith('#door-'+entry) if entry != 'all' else page.url.endswith('#discover')
        page.goto(url, wait_until='networkidle')
    page.locator('[data-welcome-login]').click()
    expect(page.get_by_role('dialog')).to_be_visible()
    expect(page.locator('input[type="checkbox"]').nth(1)).to_be_visible()
    page.reload(wait_until='networkidle')
    page.locator('[data-welcome-guest]').click()
    page.locator('[data-home-discover-value]').click()
    expect(page.locator('[data-discover-value-page]')).to_be_visible()
    page.reload(wait_until='networkidle')
    expect(page.locator('[data-discover-value-page]')).to_be_visible()
    page.goto(url, wait_until='networkidle')
    page.locator('[data-welcome-nasih]').click()
    expect(page.locator('[data-welcome-screen]')).to_be_visible()
    expect(page.locator('[data-nasih-input]')).to_be_visible()
    page.reload(wait_until='networkidle')
    page.locator('[data-welcome-guest]').click()
    assert page.locator('html').get_attribute('dir') == ('rtl' if language == 'ar' else 'ltr')
    # A server-issued isolated demo account is fixture setup, not a claim of
    # testing real Google OAuth, real OTP delivery, or real KYC.
    response = context.request.post(url + '/api/demo/switch-state', data={'accessState': 'phone', 'role': 'individual'})
    assert response.ok and response.json()['productionPrivilegesGranted'] is False, f'Demo fixture setup failed with HTTP {response.status}'
    page.reload(wait_until='networkidle')
    assert page.locator('html').get_attribute('dir') == ('rtl' if language == 'ar' else 'ltr')
    expect(page.locator('[data-home-action]')).to_have_count(4)
    launcher = page.locator('[data-nasih-launcher]')
    expect(launcher).to_be_visible()
    assert launcher.bounding_box()['width'] >= 95, 'Approved Nasih pill must not shrink into an icon'
    assert launcher.inner_text().strip(), 'Nasih name must stay visible on mobile'
    check_width(page)
    page.screenshot(path=str(OUTPUT / f'home-{device}-{language}.png'), full_page=True)
    for mode in ('have', 'need', 'both'):
        page.locator(f'[data-home-action="{mode}"]').click()
        expect(page.locator('[data-back-home]')).to_be_visible()
        expect(page.locator('[data-home-action]')).to_have_count(0)
        assert page.locator('[data-nasih-launcher]').bounding_box()['width'] >= 95
        form = page.locator('form').first
        form.locator('input[type="text"]').first.fill('عرض اختبار مصور' if language == 'ar' else 'Illustrated test offering')
        form.locator('textarea').first.fill('تفاصيل اختبار واضحة لعرض محلي دون سعر مفروض.' if language == 'ar' else 'Clear test details for a local offering with no imposed price.')
        if mode == 'both':
            form.locator('input[type="text"]').nth(2).fill('احتياج اختبار' if language == 'ar' else 'Test need')
            form.locator('textarea').nth(1).fill('احتياج مفتوح لا يشترط وجود تصنيف مسبق.' if language == 'ar' else 'An open need without requiring a predefined category.')
        if mode == 'have':
            page.get_by_role('button', name='تصوير بالكاميرا' if language == 'ar' else 'Take Photo', exact=True).click()
            native = page.locator('input[type="file"][capture="environment"]')
            expect(native).to_have_count(1)
            assert native.get_attribute('accept') == 'image/*'
            native.set_input_files({'name': 'notes.txt', 'mimeType': 'text/plain', 'buffer': b'not an image'})
            expect(page.get_by_text(re.compile('10 ميجابايت|10 MB'))).to_be_visible()
            native.set_input_files({'name': 'camera-fixture.png', 'mimeType': 'image/png', 'buffer': PNG})
            page.get_by_role('button', name='اعتماد الصورة' if language == 'ar' else 'Use Photo', exact=True).click()
            upload = page.locator('input[type="file"]').first
            upload.set_input_files([{'name': f'local-{i}.png', 'mimeType': 'image/png', 'buffer': PNG} for i in range(3)])
            expect(page.locator('img[src^="data:image/"]')).to_have_count(4)
            upload.set_input_files({'name': 'fifth.png', 'mimeType': 'image/png', 'buffer': PNG})
            expect(page.locator('img[src^="data:image/"]')).to_have_count(4)
            page.get_by_role('button', name='حذف الصورة' if language == 'ar' else 'Remove photo', exact=True).first.click()
            expect(page.locator('img[src^="data:image/"]')).to_have_count(3)
        before = len(publications)
        page.get_by_role('button', name='مراجعة البيانات قبل النشر' if language == 'ar' else 'Review Before Publishing', exact=True).click()
        approval = page.locator('input[type="checkbox"]').first
        publish = page.get_by_role('button', name='حفظ ونشر بموافقتي الآن' if language == 'ar' else 'Save & Publish with My Approval', exact=True)
        expect(publish).to_be_disabled()
        assert len(publications) == before, 'Review must never publish automatically'
        check_width(page)
        approval.check()
        with page.expect_response(lambda r: r.url.endswith('/api/listings') and r.request.method == 'POST') as saved:
            publish.click()
        assert saved.value.status == 201, f'Publish returned HTTP {saved.value.status}'
        expect(page.locator('[data-activate-engine-btn]')).to_be_visible()
        assert publications[-1]['consent'] is True
        if mode == 'have': assert publications[-1]['photos'] == 3
        with page.expect_response(lambda r: r.url.endswith('/api/engine/activate')) as activated:
            page.locator('[data-activate-engine-btn]').click()
        assert activated.value.status == 201, f'Engine activation returned HTTP {activated.value.status}'
        assert activated.value.json()['run']['aiMode'] == 'deterministic_fallback_provider_unavailable'
        check_width(page)
        if mode == 'have': page.screenshot(path=str(OUTPUT / f'published-{device}-{language}.png'), full_page=True)
        page.locator('[data-back-home]').click()
        expect(page.locator('[data-home-action]')).to_have_count(4)
    page.locator('[data-home-action="all"]').click()
    expect(page.locator('[data-back-home]')).to_be_visible()
    expect(page.locator('[data-home-action]')).to_have_count(0)
    expect(page.get_by_role('heading', name='جميع الفرص' if language == 'ar' else 'All Opportunities', exact=True)).to_be_visible()
    assert page.locator('[data-track-filter]').count() > 1
    assert page.locator('input[type="text"]').count() >= 1
    check_width(page)
    page.screenshot(path=str(OUTPUT / f'opportunities-{device}-{language}.png'), full_page=True)
    page.locator('[data-back-home]').click()
    page.locator('[data-home-discover-value]').click()
    expect(page.locator('[data-discover-value-disclaimer]')).to_be_visible()
    expect(page.locator('[data-purpose-toggle="have"]')).to_be_visible()
    expect(page.locator('[data-purpose-toggle="need"]')).to_be_visible()
    check_width(page)
    page.locator('[data-discover-value-back-home]').click()
    # The approved launcher continuously floats. Click its visible centre with
    # a real pointer rather than waiting for CSS animation to become stationary.
    launcher_box = page.locator('[data-nasih-launcher]').bounding_box()
    page.mouse.click(launcher_box['x'] + launcher_box['width'] / 2, launcher_box['y'] + launcher_box['height'] / 2)
    expect(page.locator('[data-nasih-input]')).to_be_visible()
    expect(page.locator('[data-nasih-discover-value-btn]')).to_be_visible()
    check_width(page)
    # Location sharing enriches the existing question; it must not duplicate it
    # as a new user bubble or repeat it in the provider history.
    context.grant_permissions(['geolocation'])
    context.set_geolocation({'latitude': 30.1, 'longitude': 31.2})
    chat_requests = []
    question = 'محتاج خدمة قريبة' if language == 'ar' else 'I need a nearby service'
    def gps_chat(route):
        chat_requests.append(route.request.post_data_json)
        first = len(chat_requests) == 1
        payload = {'reply': 'حدد الموقع' if first else 'تم تحديث البحث بالموقع', 'clarificationNeeded': first}
        route.fulfill(content_type='text/event-stream', body='event: done\ndata: ' + json.dumps(payload) + '\n\n')
    page.route('**/api/nasih/chat/stream', gps_chat)
    page.get_by_title('تشغيل الرد الصوتي التلقائي لناصح' if language == 'ar' else 'Toggle automatic voice replies', exact=True).click()
    page.locator('[data-nasih-input]').fill(question)
    page.locator('[data-nasih-send]').click()
    expect(page.locator('[data-nasih-location-clarify]')).to_be_visible()
    page.get_by_role('button', name='استخدام موقعي الحالي (GPS)' if language == 'ar' else 'Use My Current Location (GPS)', exact=True).click()
    expect(page.get_by_text('تم تحديث البحث بالموقع', exact=True)).to_be_visible()
    expect(page.locator('[data-nasih-message="user"]')).to_have_count(1)
    assert len(chat_requests) == 2
    assert chat_requests[0]['message'] == chat_requests[1]['message'] == question
    assert chat_requests[1]['userLatLng'] == {'lat': 30.1, 'lng': 31.2}
    assert not any(row['text'] == question for row in chat_requests[1]['history'])
    page.get_by_role('button', name='إغلاق ناصح' if language == 'ar' else 'Close Nasih', exact=True).click()
    assert not errors, errors
    assert not external_uploads, external_uploads
    context.close()
    return {'device': device, 'viewport': viewport, 'language': language, 'status': 'passed', 'reviewedPublications': len(publications), 'pageErrors': errors, 'externalUploads': 0, 'physicalCameraVerified': False, 'liveProviderVerified': False}

with tempfile.TemporaryDirectory(prefix='hagati-browser-') as temporary:
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0))
        port = sock.getsockname()[1]
    env = dict(os.environ, NODE_ENV='production', DEMO_MODE_ENABLED='1', PORT=str(port), HAGATI_DATA_DIR=temporary, ENGINE_SIMULATE_AI_FAILURE='1')
    for key in ('ELEVENLABS_API_KEY', 'ELEVENLABS_VOICE_ID', 'AZURE_SPEECH_KEY', 'AZURE_SPEECH_REGION', 'GOOGLE_MAPS_BROWSER_KEY', 'KHABEER_API_KEY', 'GEMINI_API_KEY', 'VITE_GOOGLE_MAPS_API_KEY', 'GOOGLE_MAPS_SERVER_API_KEY'): env.pop(key, None)
    with open(OUTPUT / 'browser-server.log', 'w') as log:
        server = subprocess.Popen(['node', 'server.ts'], cwd=ROOT, env=env, stdout=log, stderr=log)
        try:
            url = f'http://127.0.0.1:{port}'
            for attempt in range(150):
                try:
                    with urllib.request.urlopen(url + '/api/ready', timeout=1) as response:
                        if response.status == 200: break
                except OSError: time.sleep(0.1)
            with sync_playwright() as playwright:
                browser = playwright.chromium.launch(executable_path=shutil.which('chromium'), headless=True, args=['--no-sandbox'])
                for device, viewport in [('desktop', {'width': 1280, 'height': 800}), ('mobile', {'width': 390, 'height': 844})]:
                    for language in ('ar', 'en'):
                        try:
                            rows.append(verify_matrix(browser, url, language, viewport, device))
                            print('PASS', device, language, flush=True)
                        except Exception as error:
                            rows.append({'device': device, 'language': language, 'status': 'failed', 'error': str(error)})
                            print('FAIL', device, language, str(error), flush=True)
                browser.close()
        finally:
            server.terminate()
            server.wait(timeout=10)
report = {'executedAt': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()), 'mockProviders': True, 'results': rows}
(OUTPUT / 'browser-matrix.json').write_text(json.dumps(report, ensure_ascii=False, indent=2))
raise SystemExit(0 if len(rows) == 4 and all(r['status'] == 'passed' for r in rows) else 1)
