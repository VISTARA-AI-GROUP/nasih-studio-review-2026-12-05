"""Controlled23-second reply in real Chromium; no live provider or physical audio claim."""
import asyncio, json, os, shutil, socket, subprocess, tempfile, time, urllib.request
from pathlib import Path
from playwright.async_api import async_playwright, expect

ROOT=Path(__file__).resolve().parents[2]
OUT=ROOT/'docs/judge-v2-2026-12-04'

async def exercise(browser, url, lang):
    ctx=await browser.new_context(viewport={'width':390,'height':844})
    page=await ctx.new_page(); calls=[]
    async def chat(route):
        calls.append(route.request.post_data_json)
        medical=len(calls)>1
        if not medical: await asyncio.sleep(23)
        result={'reply':'Controlled safe refusal' if medical else 'Controlled delayed reply',
            'scopeDecision':{'classification':'out_of_scope' if medical else 'in_scope','reason':'medical_advice' if medical else 'platform'},
            'matchedListings':[],'recommendations':[], 'matchStatus':'awaiting_match' if medical else 'general_guidance'}
        if medical:
            result['draft']={'door':'need','titleAr':'UNSAFE-DRAFT','titleEn':'UNSAFE-DRAFT','valueNebu':None}
        body='event: done\ndata: '+json.dumps(result)+'\n\n'
        await route.fulfill(content_type='text/event-stream',body=body)
    await page.route('**/api/nasih/chat/stream',chat)
    await page.goto(url+'/#home',wait_until='networkidle')
    if lang=='en':await page.locator('[data-lang-toggle]').click()
    await page.locator('[data-nasih-launcher]').click(force=True)
    await page.locator('[data-nasih-input]').fill('I need a wheelchair for my father' if lang=='en' else 'محتاج كرسي متحرك لوالدي')
    await page.locator('[data-nasih-send]').click()
    await asyncio.sleep(22.3)
    await expect(page.locator('[data-nasih-preparing]')).to_be_visible()
    await expect(page.locator('[data-nasih-preparing]')).to_contain_text('Preparing your answer' if lang=='en' else 'بجهز الرد')
    await expect(page.locator('[data-nasih-error]')).to_have_count(0)
    await expect(page.get_by_text('Controlled delayed reply',exact=True)).to_be_visible(timeout=10000)
    await page.locator('[data-nasih-input]').fill('Should I take aspirin daily?' if lang=='en' else 'هل آخد أسبرين كل يوم؟')
    await page.locator('[data-nasih-send]').click()
    await expect(page.get_by_text('Controlled safe refusal',exact=True)).to_be_visible()
    text=await page.locator('body').inner_text()
    assert 'Need status: Accepted' not in text and 'حالة الاحتياج: مقبول' not in text
    assert 'UNSAFE-DRAFT' not in text and 'Draft Ready for Your Review' not in text
    await page.screenshot(path=str(OUT/f'four-fixes-{lang}.png'))
    await ctx.close()
    return {'lang':lang,'waitingAfterMs':22300,'replyDelayMs':23000,'noRedErrorWhileWaiting':True,'medicalCardsSuppressed':True}

async def main(url):
    async with async_playwright() as p:
        browser=await p.chromium.launch(executable_path=shutil.which('chromium') or shutil.which('google-chrome'),headless=True)
        try:return await asyncio.gather(*(exercise(browser,url,lang) for lang in ('ar','en')))
        finally:await browser.close()

with tempfile.TemporaryDirectory(prefix='nasih-four-fixes-browser-') as state:
    s=socket.socket();s.bind(('127.0.0.1',0));port=s.getsockname()[1];s.close()
    env=dict(os.environ,NODE_ENV='production',PORT=str(port),HAGATI_DATA_DIR=state,DEMO_MODE_ENABLED='0')
    for key in ('KHABEER_API_KEY','GEMINI_API_KEY','AZURE_SPEECH_KEY','AZURE_SPEECH_REGION','ELEVENLABS_API_KEY','ELEVENLABS_VOICE_ID','NASIH_TTS_PROVIDER','GOOGLE_MAPS_BROWSER_KEY','GOOGLE_MAPS_SERVER_API_KEY','VITE_GOOGLE_MAPS_API_KEY'):env[key]=''
    server=subprocess.Popen(['node','server.ts'],cwd=ROOT,env=env,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    url=f'http://127.0.0.1:{port}'
    try:
        for _ in range(100):
            try:urllib.request.urlopen(url+'/api/ready');break
            except Exception:time.sleep(.1)
        rows=asyncio.run(main(url))
        OUT.mkdir(exist_ok=True)
        (OUT/'four-fixes-browser.json').write_text(json.dumps(rows,indent=2)+'\n')
        print(json.dumps(rows))
    finally:server.terminate();server.wait(timeout=10)
