"""UI outage/reload/restart recovery and TTS channel regression.

All provider replies and voices are controlled fixtures. No paid AI calls,
physical microphone, or physical speaker claim is made.
"""
import base64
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
MOCK = r"""(() => {
  window.__spoken = 0; window.__played = 0; window.__ttsMode = 'unavailable';
  window.__audioMimeTypes = [];
  const createAudioUrl = URL.createObjectURL.bind(URL);
  URL.createObjectURL = blob => { window.__audioMimeTypes.push(blob.type); return createAudioUrl(blob); };
  Object.defineProperty(window, 'speechSynthesis', {value: {
    getVoices: () => [{name: 'English only', lang: 'en-US', localService: true}],
    speak: () => { window.__spoken++; }, cancel: () => {},
    addEventListener: () => {}, removeEventListener: () => {}
  }});
  window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
  window.Audio = class {
    play() { window.__played++; setTimeout(() => this.onended?.(), 20); return Promise.resolve(); }
    pause() {}
  };
  const actualFetch = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    if (String(input).endsWith('/api/health')) return new Response(JSON.stringify({ttsConfigured:true}), {headers:{'Content-Type':'application/json'}});
    if (String(input).endsWith('/api/nasih/tts')) {
      if (window.__ttsMode === 'unavailable') return new Response(JSON.stringify({error: 'Controlled voice provider unavailable'}), {status:503, headers:{'Content-Type':'application/json'}});
      if (window.__ttsMode === 'mp3') return new Response(JSON.stringify({audioBase64: 'SUQzZml4dHVyZQ==', mimeType: 'audio/mpeg'}), {headers:{'Content-Type':'application/json'}});
      await new Promise((resolve, reject) => {
        const timer = setTimeout(resolve, 2200);
        init?.signal?.addEventListener('abort', () => {clearTimeout(timer); reject(new DOMException('Aborted','AbortError'));}, {once:true});
      });
      return new Response(JSON.stringify({audioBase64: 'UklGRgAAAAA='}), {headers:{'Content-Type':'application/json'}});
    }
    return actualFetch(input, init);
  };
})();"""


def wait_js(page, expression, timeout=12000):
    # Poll via CDP evaluation; Playwright's in-page string eval is rejected by CSP.
    deadline = time.monotonic() + timeout / 1000
    while time.monotonic() < deadline:
        if page.evaluate('() => (' + expression + ')'): return
        page.wait_for_timeout(50)
    raise AssertionError('Browser condition timed out: ' + expression)

with tempfile.TemporaryDirectory(prefix='nasih-recovery-browser-') as temporary:
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0)); port = sock.getsockname()[1]
    env = dict(os.environ, NODE_ENV='production', DEMO_MODE_ENABLED='1', PORT=str(port), HAGATI_DATA_DIR=temporary)
    for key in ('KHABEER_API_KEY','GEMINI_API_KEY','VITE_GOOGLE_MAPS_API_KEY','GOOGLE_MAPS_SERVER_API_KEY','SESSION_HMAC_SECRET','SYSTEM_OPERATOR_TOKEN'):
        env.pop(key, None)
    with open(OUTPUT / 'recovery-browser-server.log', 'w') as log:
        def start(): return subprocess.Popen(['node', 'server.ts'], cwd=ROOT, env=env, stdout=log, stderr=log)
        url = f'http://127.0.0.1:{port}'
        def ready():
            for attempt in range(150):
                try:
                    with urllib.request.urlopen(url + '/api/ready', timeout=1) as response:
                        if response.status == 200: return
                except OSError: time.sleep(0.1)
            raise RuntimeError('Server not ready')
        server = start()
        try:
            ready()
            with sync_playwright() as p:
                browser = p.chromium.launch(executable_path=shutil.which('chromium'), headless=True, args=['--no-sandbox'])
                context = browser.new_context()
                context.add_init_script(MOCK)
                page = context.new_page()
                page.set_default_timeout(12000)
                errors, requests, replay_requests = [], [], []
                page.on('pageerror', lambda error: errors.append(str(error)))
                stage = ['partial']
                def stream(route):
                    requests.append(route.request.post_data)
                    if stage[0] == 'partial':
                        body = 'event: delta\ndata: ' + json.dumps({'textChunk':'جزء من الرد قبل تعطل الخدمة'}) + '\n\nevent: error\ndata: ' + json.dumps({'error':'Controlled provider outage'}) + '\n\n'
                        route.fulfill(content_type='text/event-stream', body=body)
                    elif stage[0] == 'receipt':
                        route.fulfill(status=409, content_type='application/json', body=json.dumps({'code':'DUPLICATE_REQUEST_COMPLETED'}))
                    else:
                        route.fulfill(content_type='text/event-stream', body='event: done\ndata: ' + json.dumps({'reply':'رد عربي مكتمل للاختبار'}) + '\n\n')
                def replay(route):
                    replay_requests.append(route.request.post_data)
                    route.fulfill(content_type='application/json', body=json.dumps({'reply':'الرد المحفوظ المكتمل', 'deduplicated':True}))
                page.route('**/api/nasih/chat/stream', stream)
                page.route('**/api/nasih/chat', replay)
                page.goto(url, wait_until='networkidle')
                page.locator('[data-welcome-nasih]').click()
                question = 'محتاج مساعدة قريبة من بيتي'
                page.locator('[data-nasih-input]').fill(question)
                page.locator('[data-nasih-send]').click()
                expect(page.locator('[data-nasih-partial]')).to_be_visible()
                expect(page.get_by_role('button', name='إعادة المحاولة', exact=True)).to_be_visible()
                expect(page.locator('[data-nasih-message="user"]')).to_have_count(1)
                page.locator('[data-nasih-input]').fill('مسودة لم تُرسل')
                original_scope = context.request.get(url + '/api/nasih/context').json()['scope']
                server.terminate(); server.wait(timeout=10)
                server = start(); ready()
                assert context.request.get(url + '/api/nasih/context').json()['scope'] == original_scope, 'Guest identity changed across restart'
                page.reload(wait_until='networkidle')
                page.locator('[data-welcome-nasih]').click()
                expect(page.locator('[data-nasih-message="user"]')).to_have_count(1)
                expect(page.locator('[data-nasih-partial]')).to_be_visible()
                expect(page.locator('[data-nasih-input]')).to_have_value('مسودة لم تُرسل')
                assert len(requests) == 1, 'Reload silently re-sent a paid request'
                stage[0] = 'receipt'
                page.get_by_role('button', name='إعادة المحاولة', exact=True).click()
                expect(page.get_by_text('الرد المحفوظ المكتمل', exact=True)).to_be_visible()
                expect(page.locator('[data-nasih-message="user"]')).to_have_count(1)
                expect(page.locator('[data-nasih-partial]')).to_have_count(0)
                assert len(requests) == 2 and requests[0] == requests[1] == replay_requests[0], 'Retry changed its frozen ID/body'
                expect(page.locator('[data-nasih-voice-notice]')).to_contain_text('الصوت مش متاح')
                page.get_by_role('button', name='جرّب صوت الجهاز', exact=True).click()
                expect(page.locator('[data-nasih-voice-notice]')).to_contain_text('لا يوجد صوت عربي')
                expect(page.get_by_role('button', name='إعادة المحاولة', exact=True)).to_have_count(0)
                assert page.evaluate('window.__spoken') == 0, 'Arabic was passed to English speech'
                # A provider that takes more than 1.8s can now finish normally.
                page.evaluate("window.__ttsMode = 'delayed'")
                stage[0] = 'done'
                page.locator('[data-nasih-input]').fill('سؤال عربي آخر')
                page.locator('[data-nasih-send]').click()
                wait_js(page, 'window.__played === 1')
                assert page.evaluate('window.__spoken') == 0
                # Closing the drawer while TTS is pending must prevent late audio.
                page.locator('[data-nasih-input]').fill('سؤال لإلغاء الصوت')
                page.locator('[data-nasih-send]').click()
                expect(page.get_by_text('رد عربي مكتمل للاختبار', exact=True)).to_have_count(2)
                page.get_by_role('button', name='إغلاق ناصح', exact=True).click()
                page.wait_for_timeout(2400)
                assert page.evaluate('window.__played') == 1, 'Closed drawer played stale audio'
                # Azure MP3 plays with the right MIME, including a replay from the message cache.
                page.locator('[data-welcome-nasih]').click(force=True)
                page.evaluate("window.__ttsMode = 'mp3'")
                page.locator('[data-nasih-input]').fill('اختبار صوت مصري بصيغة إم بي ثري')
                page.locator('[data-nasih-send]').click()
                wait_js(page, "window.__audioMimeTypes.includes('audio/mpeg')")
                page.wait_for_timeout(100)
                mime_count = page.evaluate('window.__audioMimeTypes.length')
                page.locator('[data-nasih-message="nasih"]').last.get_by_role('button', name='استمع لناصح').click()
                wait_js(page, f'window.__audioMimeTypes.length > {mime_count}')
                assert page.evaluate('window.__audioMimeTypes.at(-1)') == 'audio/mpeg', 'MP3 cache was relabeled WAV'
                # Another account must not restore the existing private guest transcript.
                setup = context.request.post(url + '/api/demo/switch-state', data={'accessState':'phone','role':'individual'})
                assert setup.ok
                page.reload(wait_until='networkidle')
                page.locator('[data-nasih-launcher]').click(force=True)
                expect(page.locator('[data-nasih-message="user"]')).to_have_count(0)
                assert context.request.get(url + '/api/nasih/context').json()['scope'] != original_scope
                wait_js(page, "!Object.values(sessionStorage).some(v => v.includes('محتاج مساعدة قريبة من بيتي'))")
                page.locator('[data-nasih-input]').fill('اختبار مسح مستقل')
                page.locator('[data-nasih-send]').click()
                expect(page.locator('[data-nasih-message="user"]')).to_have_count(1)
                expect(page.get_by_text('رد عربي مكتمل للاختبار', exact=True)).to_be_visible()
                page.locator('[data-nasih-clear]').click()
                page.reload(wait_until='networkidle')
                page.locator('[data-nasih-launcher]').click(force=True)
                expect(page.locator('[data-nasih-message="user"]')).to_have_count(0)
                page.goto(url + '/voice-check.html', wait_until='networkidle')
                expect(page.locator('#speak')).to_be_disabled()
                expect(page.locator('#status')).to_contain_text('لم يظهر صوت عربي')
                page.evaluate("() => { speechSynthesis.getVoices = () => [{name:'Arabic fixture',lang:'ar-EG',localService:true}]; speechSynthesis.speak = u => { u.onstart?.(); setTimeout(() => u.onend?.(), 20); }; }")
                page.locator('#refresh').click()
                page.locator('#speak').click()
                expect(page.locator('#report')).to_contain_text('"arabicSpeech": "completed"')
                page.screenshot(path=str(OUTPUT / 'voice-check.png'), full_page=True)
                assert errors == [], errors
                report = {'executedAt':time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()), 'passed':True, 'paidAiCalls':0,
                    'providerAndPlaybackMocked':True,'sameTabRecovery':True,'sameDiskServerRestart':True,'stableGuestScope':True,
                    'identicalManualRetry':True,'completedReceiptUiRecovery':True,'partialMarked':True,'noAutomaticResend':True,
                    'missingArabicVoiceExplicit':True,'noEnglishSpeechForArabic':True,'ttsWaitedBeyond1800ms':True,
                    'lateAudioCancelled':True,'clearChatPersists':True,'accountScopeIsolation':True,'physicalWindowsVoiceVerified':False}
                report['mp3MimePreservedOnPlaybackAndCache'] = True
                (OUTPUT / 'recovery-browser.json').write_text(json.dumps(report, indent=2))
                print('PASS outage, reload/restart, retry, partial text, scoped recovery, TTS notices and cancellation', flush=True)
                browser.close()
        finally:
            server.terminate(); server.wait(timeout=10)
