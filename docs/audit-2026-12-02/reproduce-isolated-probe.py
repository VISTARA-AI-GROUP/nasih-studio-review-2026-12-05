"""Audit-only probes against disposable local data. Never calls an AI provider."""
import json, os, pathlib, socket, subprocess, tempfile, time, urllib.request, urllib.error

ROOT = pathlib.Path(os.environ.get('NASIH_AUDIT_SOURCE', pathlib.Path(__file__).resolve().parents[2]))
OUT = pathlib.Path(os.environ.get('NASIH_AUDIT_OUTPUT', pathlib.Path(tempfile.gettempdir()) / 'nasih-dec2-audit-evidence'))
OUT.mkdir(parents=True, exist_ok=True)
with tempfile.TemporaryDirectory(prefix='nasih-dec2-audit-') as temporary:
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0)); port = sock.getsockname()[1]
    env = dict(os.environ, NODE_ENV='production', PORT=str(port), HAGATI_DATA_DIR=temporary,
               ENGINE_SIMULATE_AI_FAILURE='1')
    for key in ('KHABEER_API_KEY','GEMINI_API_KEY','GOOGLE_MAPS_SERVER_API_KEY','VITE_GOOGLE_MAPS_API_KEY','SYSTEM_OPERATOR_TOKEN','SESSION_HMAC_SECRET'):
        env.pop(key, None)
    token = None
    base = f'http://127.0.0.1:{port}'
    def call(path, body=None, idem=False):
        headers = {'Content-Type':'application/json'}
        if token: headers['Authorization'] = 'Bearer ' + token
        if idem: headers['Idempotency-Key'] = 'audit-listing-retry-20261202'
        request = urllib.request.Request(base+path, headers=headers,
            data=None if body is None else json.dumps(body).encode())
        try:
            with urllib.request.urlopen(request, timeout=10) as response:
                return response.status, json.load(response)
        except urllib.error.HTTPError as error:
            return error.code, json.load(error)
    with open(OUT/'isolated-probe-server.log','w') as log:
        def start():
            process = subprocess.Popen(['node','server.ts'], cwd=ROOT, env=env, stdout=log, stderr=log)
            for _ in range(150):
                try:
                    if call('/api/ready')[0] == 200: return process
                except OSError: pass
                time.sleep(.1)
            process.terminate(); process.wait(); raise RuntimeError('Not ready')
        server = start()
        try:
            _, account = call('/api/demo/switch-state', {'accessState':'phone','role':'individual'})
            token = account['token']
            payload = {'door':'have','track':'general','titleAr':'اختبار مراجعة مؤقت',
                       'descriptionAr':'سجل صناعي معزول؛ لا معاملة حقيقية',
                       'publishConsent':True,'isDemoData':True,'executionMode':'remote'}
            before = len(call('/api/data')[1]['listings'])
            first_status, first = call('/api/listings', payload, True)
            second_status, second = call('/api/listings', payload, True)
            after = len(call('/api/data')[1]['listings'])
            # Force only this disposable store's atomic rename to fail.
            state = pathlib.Path(temporary)/'platform-state.json'
            saved = pathlib.Path(temporary)/'before-fault.json'
            state.rename(saved); state.mkdir()
            fault_status, fault = call('/api/listings', dict(payload, titleAr='اختبار فشل القرص المعزول'))
            readiness_during_fault = call('/api/ready')[0]
            acknowledged_id = fault.get('listingId')
            server.terminate(); server.wait(timeout=10)
            state.rmdir(); saved.rename(state)
            server = start()
            still_present = any(x['id']==acknowledged_id for x in call('/api/data')[1]['listings'])
            result = {'executedAt':time.strftime('%Y-%m-%dT%H:%M:%SZ',time.gmtime()),
                      'baseCommit':'5df1948089c6ab6d503a78ed3fa44e5795be16b3',
                      'disposableDataOnly':True,'paidAiCalls':0,'realTransactions':0,
                      'listingRetry':{'httpStatuses':[first_status,second_status],
                                      'sameIdempotencyKey':True,'listingCountIncrease':after-before,
                                      'differentListingIds':first.get('listingId')!=second.get('listingId'),
                                      'deduplicated':after-before==1},
                      'diskWriteFailure':{'httpStatus':fault_status,
                                          'readinessHttpStatus':readiness_during_fault,
                                          'acknowledgedListingSurvivesRestart':still_present,
                                          'fault':'atomic rename target replaced with directory in disposable store'}}
            (OUT/'isolated-probe.json').write_text(json.dumps(result,ensure_ascii=False,indent=2))
            print(json.dumps(result,ensure_ascii=False))
        finally:
            server.terminate(); server.wait(timeout=10)
