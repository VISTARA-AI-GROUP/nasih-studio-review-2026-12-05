"""Actual JSON/SSE UI path, with no provider or browser response mocks."""
import json, os, shutil, socket, subprocess, tempfile, time, urllib.request
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[2]
OUT = Path(os.environ.get('NASIH_TEST_OUTPUT', str(ROOT / 'docs/judge-v2-2026-12-04')))
OUT.mkdir(parents=True, exist_ok=True)

with tempfile.TemporaryDirectory(prefix='nasih-nebu-browser-') as state:
    sock = socket.socket(); sock.bind(('127.0.0.1', 0)); port = sock.getsockname()[1]; sock.close()
    env = dict(os.environ, NODE_ENV='production', PORT=str(port), HAGATI_DATA_DIR=state, DEMO_MODE_ENABLED='0')
    for key in ('KHABEER_API_KEY', 'GEMINI_API_KEY', 'AZURE_SPEECH_KEY', 'AZURE_SPEECH_REGION', 'AZURE_SPEECH_VOICE', 'NASIH_TTS_PROVIDER', 'ELEVENLABS_API_KEY', 'ELEVENLABS_VOICE_ID', 'GOOGLE_MAPS_SERVER_API_KEY', 'GOOGLE_MAPS_BROWSER_KEY', 'VITE_GOOGLE_MAPS_API_KEY'):
        env[key] = ''
    server = subprocess.Popen([os.environ.get('NASIH_TEST_NODE', 'node'), 'server.ts'], cwd=ROOT, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    base = f'http://127.0.0.1:{port}'
    try:
        for _ in range(150):
            try:
                urllib.request.urlopen(base + '/api/ready', timeout=1); break
            except Exception: time.sleep(.1)
        else: raise RuntimeError('Isolated Nebu browser server not ready')
        rows = []
        with sync_playwright() as p:
            browser = p.chromium.launch(executable_path=shutil.which('chromium') or shutil.which('google-chrome'), headless=True)
            try:
                for lang, question in [('ar', 'إزاي نبو بيشتغل وإيه فرق القيمة؟'), ('en', 'How does Nebu work and what is the value difference?')]:
                    ctx = browser.new_context(viewport={'width': 390, 'height': 844})
                    page = ctx.new_page(); replies = []
                    page.on('response', lambda r: replies.append({'status': r.status, 'contentType': r.headers.get('content-type')}) if r.url.endswith('/api/nasih/chat/stream') else None)
                    page.goto(base + '/#home', wait_until='networkidle')
                    if lang == 'en': page.locator('[data-lang-toggle]').click()
                    page.locator('[data-nasih-launcher]').click(force=True)
                    page.locator('[data-nasih-input]').fill(question)
                    start = time.monotonic(); page.locator('[data-nasih-send]').click()
                    expect(page.get_by_text('نبو وحدة لتقدير وتسوية القيمة داخل المنصة' if lang == 'ar' else 'Nebu is the platform’s value and settlement unit.', exact=False)).to_be_visible(timeout=3000)
                    elapsed = round((time.monotonic() - start) * 1000)
                    expect(page.locator('[data-nasih-error]')).to_have_count(0)
                    assert len(replies) == 1 and replies[0]['status'] == 200, replies
                    body = page.locator('body').inner_text()
                    assert '300' in body and '600' in body and '900' in body
                    assert 'Draft Ready for Your Review' not in body and 'حالة الاحتياج: مقبول' not in body
                    page.screenshot(path=str(OUT / f'nebu-{lang}.png'))
                    rows.append({'lang': lang, 'elapsedMs': elapsed, 'responses': replies, 'noRedError': True, 'providerConfigured': False})
                    ctx.close()
            finally: browser.close()
        (OUT / 'nebu-browser.json').write_text(json.dumps(rows, indent=2) + '\n')
        print(json.dumps(rows))
    finally:
        server.terminate(); server.wait(timeout=10)
