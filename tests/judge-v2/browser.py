"""Real Chromium DOM/routing/outage checks; no paid providers or physical audio claims."""
import json, os, socket, subprocess, tempfile, time, urllib.request, shutil, base64
from urllib.parse import urlsplit
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
ROOT=Path(__file__).resolve().parents[2]
OUT=ROOT/'docs/judge-v2-2026-12-04'
OUT.mkdir(exist_ok=True)
rows=[]
with tempfile.TemporaryDirectory(prefix='judge-browser-') as state:
 s=socket.socket();s.bind(('127.0.0.1',0));port=s.getsockname()[1];s.close()
 env=dict(os.environ,NODE_ENV='production',PORT=str(port),HAGATI_DATA_DIR=state,DEMO_MODE_ENABLED='0')
 for key in ('AZURE_SPEECH_KEY','AZURE_SPEECH_REGION','ELEVENLABS_API_KEY','ELEVENLABS_VOICE_ID','NASIH_TTS_PROVIDER','KHABEER_API_KEY','GEMINI_API_KEY','GOOGLE_MAPS_BROWSER_KEY','VITE_GOOGLE_MAPS_API_KEY','GOOGLE_MAPS_SERVER_API_KEY') : env[key]=''
 with open(OUT/'browser-server.log','w') as log:
  server=subprocess.Popen(['node','server.ts'],cwd=ROOT,env=env,stdout=log,stderr=log)
  url=f'http://127.0.0.1:{port}'
  try:
   for _ in range(100):
    try:
     urllib.request.urlopen(url+'/api/ready');break
    except Exception:time.sleep(.1)
   with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=shutil.which('chromium') or shutil.which('google-chrome'),headless=True)
    for lang in ('ar','en'):
     for device,width,height in [('mobile',390,844),('desktop',1440,1000)]:
      ctx=browser.new_context(viewport={'width':width,'height':height});page=ctx.new_page();errors=[];maps=[]
      page.on('pageerror',lambda e:errors.append(str(e)))
      page.on('request',lambda r:maps.append(r.url) if 'maps.googleapis.com' in r.url else None)
      page.goto(url,wait_until='networkidle')
      if lang=='en':page.locator('[data-lang-toggle]').click()
      for route in ('#home','#discover','#circles','#paths','#nebu','#discover-value','#door-need','#map'):
       page.goto(url+'/'+route,wait_until='networkidle')
       expect(page.locator('[data-bottom-nav]').first).to_be_visible()
       assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1'),route+' overflow'
       if route=='#map':expect(page.locator('[data-map-fallback]')).to_be_visible()
       assert not errors,errors
      # A failed map never poisons any subsequent route or refresh.
      page.goto(url+'/#listing/lst-102',wait_until='networkidle')
      expect(page.locator('[role="dialog"]').first).to_be_visible()
      assert '350' in page.locator('[role="dialog"]').first.inner_text()
      page.keyboard.press('Shift+Tab')
      assert page.evaluate("!!document.activeElement.closest('[role=dialog]')")
      page.keyboard.press('Tab')
      assert page.evaluate("!!document.activeElement.closest('[role=dialog]')")
      page.keyboard.press('Escape');expect(page.locator('[role="dialog"]')).to_have_count(0)
      page.goto(url+'/#listing/does-not-exist',wait_until='networkidle')
      expect(page.get_by_role('alert').filter(has_text='غير موجود' if lang=='ar' else 'not found')).to_be_visible()
      page.goto(url+'/#home',wait_until='networkidle')
      page.locator('[data-nasih-launcher]').click(force=True)
      expect(page.locator('[data-voice-disabled]')).to_be_visible()
      assert not maps,'Maps script was loaded without a browser key'
      assert not errors,errors
      page.screenshot(path=str(OUT/f'judge-{device}-{lang}.png'))
      rows.append({'language':lang,'device':device,'routes':11,'noKeyMapsRequests':len(maps),'uncaughtErrors':errors,'voiceState':'explicitly disabled'})
      ctx.close()
    # Public server contract, demo guard, privacy, auth, headers.
    request=browser.new_context().request
    health=request.get(url+'/api/health').json()
    assert all(health[k] is False for k in ('mapsConfigured','ttsConfigured','modelConfigured','demoEnabled'))
    response=request.get(url+'/api/data'); data=response.json()
    assert response.headers['x-frame-options']=='SAMEORIGIN'
    assert response.headers['x-content-type-options']=='nosniff'
    assert 'x-powered-by' not in response.headers
    assert "frame-ancestors 'self' https://aistudio.google.com;" in response.headers['content-security-policy']
    assert all('ownerAccountId' not in item for item in data['listings'])
    assert request.post(url+'/api/demo/switch-state',data={'accessState':'kyc','role':'individual'}).status==403
    assert request.get(url+'/api/audit').status==401
    assert request.post(url+'/api/audit',data={'action':'forge'}).status==401
    assert request.post(url+'/api/nasih/tts',data={'text':'Welcome','lang':'en'}).status==503
    # A configured but failed SDK load is isolated too (requests intercepted, no Google API use).
    broken=browser.new_context(viewport={'width':390,'height':844});p=broken.new_page();uncaught=[]
    p.on('pageerror',lambda e:uncaught.append(str(e)))
    p.route('**/api/runtime-config',lambda r:r.fulfill(json={'mapsConfigured':True,'browserMapsKey':'AIza'+'fixture'*6}))
    p.route('https://maps.googleapis.com/**',lambda r:r.abort('failed'))
    p.goto(url+'/#map',wait_until='networkidle')
    expect(p.locator('[data-map-fallback]')).to_be_visible()
    p.goto(url+'/#discover',wait_until='networkidle');expect(p.locator('[data-bottom-nav]').first).to_be_visible()
    assert not uncaught,uncaught
    rows.append({'invalidMapsLoader':'isolated','uncaughtErrors':uncaught})
    broken.close()
    # Isolated origin fixtures model Studio embedding without logging in or loading Google pages.
    frame_ctx=browser.new_context(viewport={'width':1440,'height':1000})
    def preview_response(route):
     parsed=urlsplit(route.request.url)
     result=frame_ctx.request.get(url+parsed.path+('?' + parsed.query if parsed.query else ''))
     route.fulfill(response=result)
    frame_ctx.route('https://nasih-preview.test/**',preview_response)
    frame_html='<iframe title="Nasih preview" style="width:100%;height:900px" src="https://nasih-preview.test/#home"></iframe>'
    for origin in ('https://aistudio.google.com','https://untrusted-preview.test'):
     frame_ctx.route(origin+'/vistara-preview-test',lambda r:r.fulfill(content_type='text/html',body=frame_html))
    embedded=frame_ctx.new_page()
    embedded.goto('https://aistudio.google.com/vistara-preview-test',wait_until='networkidle')
    expect(embedded.frame_locator('iframe').locator('[data-bottom-nav]').first).to_be_visible(timeout=10000)
    violations=[]
    embedded.on('console',lambda m:violations.append(m.text) if 'frame-ancestors' in m.text else None)
    embedded.goto('https://untrusted-preview.test/vistara-preview-test',wait_until='networkidle')
    assert violations,'An unrelated origin was not blocked by the frame policy'
    rows.append({'studioFrameOrigin':'allowed in isolated fixture','untrustedFrameOrigin':'blocked','realStudioLoginTested':False})
    frame_ctx.close()
    # Real DOM retry after an upstream failure; delayed audio is not prematurely cancelled.
    # Playback events are controlled here; natural voice and physical speakers are not claimed.
    for lang in ('ar','en'):
     voice=browser.new_context(viewport={'width':390,'height':844});vp=voice.new_page();calls=[];chats=[]
     vp.add_init_script("window.__voicePlays=0; HTMLMediaElement.prototype.play=function(){window.__voicePlays++;queueMicrotask(()=>{this.dispatchEvent(new Event('playing'));this.dispatchEvent(new Event('ended'));});return Promise.resolve();};HTMLMediaElement.prototype.pause=function(){};")
     vp.route('**/api/health',lambda r:r.fulfill(json={'status':'ok','ttsConfigured':True,'mapsConfigured':False,'modelConfigured':False}))
     audio=base64.b64encode((ROOT/'tests/prototype/fixtures/voice.wav').read_bytes()).decode()
     def respond_voice(route):
      calls.append(route.request.post_data_json)
      if len(calls)==1:route.fulfill(status=502,json={'error':'Voice unavailable','code':'SPEECH_INVALID_AUDIO'})
      else:
       time.sleep(3.1)
       route.fulfill(json={'audioBase64':audio,'mimeType':'audio/wav'})
     vp.route('**/api/nasih/tts',respond_voice)
     vp.on('request',lambda r:chats.append(r.url) if r.method=='POST' and '/api/nasih/chat' in r.url else None)
     vp.goto(url+'/#home',wait_until='networkidle')
     if lang=='en':vp.locator('[data-lang-toggle]').click()
     vp.locator('[data-nasih-launcher]').click(force=True)
     vp.get_by_role('button',name='استمع لناصح' if lang=='ar' else 'Listen',exact=True).first.click()
     expect(vp.locator('[data-nasih-voice-retry]')).to_be_visible()
     before=vp.locator('[data-nasih-voice-notice]').inner_text()
     assert ('إعادة محاولة الصوت' if lang=='ar' else 'Retry voice') in before
     vp.locator('[data-nasih-voice-retry]').click()
     deadline=time.monotonic()+12
     while time.monotonic()<deadline:
      if vp.evaluate('window.__voicePlays')>0:break
      time.sleep(.1)
     vp.wait_for_load_state('networkidle',timeout=20000)
     expect(vp.locator('[data-nasih-voice-notice]')).to_have_count(0,timeout=8000)
     expect(vp.get_by_role('button',name='استمع لناصح' if lang=='ar' else 'Listen',exact=True).first).to_be_enabled(timeout=8000)
     assert len(calls)>=2 and not chats,{'tts':len(calls),'chat':chats}
     assert calls[0]['text']==calls[1]['text'],'The explicit retry must restart the failed sentence'
     assert vp.evaluate('window.__voicePlays')==len(calls)-1
     rows.append({'language':lang,'voiceRetry':'passed','delayedAudioMs':3100,'ttsRequests':len(calls),'chatRequests':len(chats),'playback':'controlled events; no physical audio claim'})
     vp.screenshot(path=str(OUT/f'voice-retry-{lang}.png'))
     voice.close()
    browser.close()
  finally:
   server.terminate();server.wait(timeout=10)
(OUT/'browser-results.json').write_text(json.dumps({'checks':rows,'providers':'disabled; no paid calls'},ensure_ascii=False,indent=2))
print(json.dumps(rows,ensure_ascii=False))
