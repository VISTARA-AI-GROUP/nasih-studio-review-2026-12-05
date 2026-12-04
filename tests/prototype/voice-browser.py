"""Actual browser MediaRecorder/WebM -> PCM WAV, using synthetic fixture audio.

Provider response is mocked. This does not verify a physical microphone or AI.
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
from voice_signal import pcm_signal_stats, assert_speech_preserved

ROOT = Path(__file__).resolve().parents[2]
OUTPUT = ROOT / 'docs/verification'
OUTPUT.mkdir(parents=True, exist_ok=True)
# A failed run must not upload a successful report left by an earlier checkout.
for generated in ('voice-browser.json', 'voice-browser.wav'):
    (OUTPUT / generated).unlink(missing_ok=True)
fixture_signal = pcm_signal_stats(ROOT / 'tests/prototype/fixtures/voice.wav')
MOCK_MIC = """(() => {
  Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {value: async () => {
    const context = new AudioContext();
    await context.resume();
    const bytes = await (await fetch('/__voice_fixture.wav')).arrayBuffer();
    const buffer = await context.decodeAudioData(bytes);
    const source = context.createBufferSource();
    source.buffer = buffer;
    const output = context.createMediaStreamDestination();
    source.connect(output);
    source.start(context.currentTime + 0.2);
    return output.stream;
  }});
})();"""

with tempfile.TemporaryDirectory(prefix='hagati-voice-browser-') as temporary:
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0))
        port = sock.getsockname()[1]
    env = dict(os.environ, NODE_ENV='production', DEMO_MODE_ENABLED='1', PORT=str(port), HAGATI_DATA_DIR=temporary)
    for key in ('ELEVENLABS_API_KEY', 'ELEVENLABS_VOICE_ID', 'AZURE_SPEECH_KEY', 'AZURE_SPEECH_REGION', 'GOOGLE_MAPS_BROWSER_KEY', 'KHABEER_API_KEY', 'GEMINI_API_KEY', 'VITE_GOOGLE_MAPS_API_KEY', 'GOOGLE_MAPS_SERVER_API_KEY'):
        env.pop(key, None)
    with open(OUTPUT / 'voice-browser-server.log', 'w') as log:
        server = subprocess.Popen(['node', 'server.ts'], cwd=ROOT, env=env, stdout=log, stderr=log)
        try:
            url = f'http://127.0.0.1:{port}'
            for attempt in range(150):
                try:
                    with urllib.request.urlopen(url + '/api/ready', timeout=1) as response:
                        if response.status == 200: break
                except OSError: time.sleep(0.1)
            else: raise RuntimeError('Isolated server not ready')
            with sync_playwright() as playwright:
                browser = playwright.chromium.launch(executable_path=shutil.which('chromium'), headless=True, args=['--no-sandbox', '--autoplay-policy=no-user-gesture-required'])
                context = browser.new_context()
                context.add_init_script(MOCK_MIC)
                page = context.new_page()
                errors, payloads = [], []
                page.on('pageerror', lambda error: errors.append(str(error)))
                page.route('**/__voice_fixture.wav', lambda route: route.fulfill(path=str(ROOT / 'tests/prototype/fixtures/voice.wav'), content_type='audio/wav'))
                def transcribe(route):
                    payloads.append(route.request.post_data_json)
                    route.fulfill(status=504, content_type='application/json', body=json.dumps({'error': 'Controlled transcription timeout'}))
                page.route('**/api/nasih/transcribe', transcribe)
                page.goto(url, wait_until='networkidle')
                page.locator('[data-welcome-nasih]').click()
                page.get_by_title('سجّل رسالة صوتية بالعربية أو الإنجليزية', exact=True).click()
                expect(page.get_by_role('button', name='إرسال الصوت', exact=True)).to_be_visible()
                page.wait_for_timeout(3300)
                page.get_by_role('button', name='إرسال الصوت', exact=True).click()
                expect(page.get_by_text('تعذر إرسال الرسالة الصوتية: Controlled transcription timeout', exact=True)).to_be_visible(timeout=12000)
                assert len(payloads) == 1
                assert payloads[0]['mimeType'] == 'audio/wav'
                audio = base64.b64decode(payloads[0]['audioBase64'])
                (OUTPUT / 'voice-browser.wav').write_bytes(audio)
                captured_signal = pcm_signal_stats(OUTPUT / 'voice-browser.wav')
                signal_rms_ratio = assert_speech_preserved(captured_signal, fixture_signal)
                duration = captured_signal['duration']
                assert not errors, errors
                report = {'executedAt': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()), 'status': 'passed', 'input': 'browser MediaRecorder WebM/Opus', 'upload': 'mono 16 kHz PCM WAV', 'durationSeconds': round(duration, 2), 'speechSpanSeconds': round(captured_signal['speech_span'], 3), 'fixtureSpeechSpanSeconds': round(fixture_signal['speech_span'], 3), 'signalRmsRatio': round(signal_rms_ratio, 3), 'requests': len(payloads), 'timeoutReported': True, 'physicalMicrophoneVerified': False, 'liveProviderVerified': False}
                (OUTPUT / 'voice-browser.json').write_text(json.dumps(report, indent=2))
                print(json.dumps(report))
                context.close()
                browser.close()
        finally:
            server.terminate()
            server.wait(timeout=10)
