# Latest repair — Nebu explanation, latency and build identity — 5 December 2026

The owner supplied the actual runtime URL:
https://nasih-studio-review-2026-12-05.ai.studio/.
The exact question `إزاي نبو بيشتغل وإيه فرق القيمة؟` independently failed
JSON/SSE at20.8/21.0seconds. Public health confirms Azure speech and the model
are configured; maps/places and demo mode are false. This supersedes the older
missing-URL and Azure-not-configured notes below.

The value keyword incorrectly selected external research before platform guidance.
The new concept route answers from documented prototype rules with zero model
calls;8/8 actual isolated JSON/SSE requests passed below1second.12routing/SDK
checks and1build-identity check passed. Actual mobile Chromium AR/EN passed.
Plain, non-complex platform explanations try advertised Argon with an18-second
cap and retain Pro backup. One ordinary live app request improved from32.7s
(Pro) to9.0s(Argon); this is not a general latency guarantee. Draft/image/research
primary routing remains unchanged. `/api/ready` now fingerprints running source
and served assets, including when an imported Studio app lacks `.git`.
Read docs/NASIH-NEBU-REPAIR-2026-12-05.md and its verification JSON.

Important newer Studio-only state supplied by the owner: transcription now has
30/48/55-second budgets, explicit user contents, no nested httpOptions, an Argon
backup before3.8Flash, and transcribe-only408/500 errors because Preview nginx
replaces502/503/504 JSON with warmup HTML. Reported real local-proxy speech input
succeeded in26.4s and the following chat in8.0s. Physical microphone use through
an authenticated external tab remains unverified. These source changes have not
been exported here; preserve them. Apply this new repair as targeted hunks, never
replace the whole server.ts/server/nasih.ts or reset Secrets/sync bindings.

Normal private development and draft PR5 remain authorized. No production merge
or public deployment occurred. Private repository commits/CI do not update the
Studio editor or its public runtime automatically. Verify live HEAD and CI.


Private review delivery of canonical f16955fa055d39e146342baa4b7558365480412c.
The Studio-only transcription changes described above are not in this GitHub
checkout. Preserve them by applying only the targeted runtime diff to Studio.

---

# Latest bounded repair — 5 December 2026

The owner requested only four changes:60-second chat deadlines with a preparing
state; medical refusal without need/draft cards; Azure key/region/voice credentials
and no1400-character clip; no bare KYC identity claims in demo cards/details.
This follow-up stays within those four items. The separate tutor-question wording
regression is preserved outside Git at /tmp/nasih-tutor-availability-regression.patch
and is not included in this bounded change.

The previous Studio review source is06377ae in the private repository
VISTARA-AI-GROUP/nasih-studio-review-2026-12-05. Its CI47442458472 succeeded.
The owner then imported that repository into Studio; the import banner said
compatibility files were rewritten. The displayed original logo/tagline, medical
refusal and350Nebu card were observed in owner screenshots, along with a timeout.
Do not claim an exact runtime-source match or working two-way GitHub binding.
Imported code explicitly does not stay synced; never send the owner back to an
unobserved Pull button or recreate connections. No current direct runtime URL
was provided to this session. See docs/verification/four-fixes-2026-12-05.json.

Local checks:43 core,11 Azure/HTTP,66 original, types/build and controlled
Arabic/English Chromium checks passed. Both real HTTP route handlers completed
synthetic23-second model requests with200. Cloud health: model=true, speech/maps/
places=false, demo=false. This is not proof of the AI Studio deployment's health,
live natural voice or live Maps. No credentials were added or exported.

---

# Latest: private Studio review copy — 5 December 2026

This checkout is `VISTARA-AI-GROUP/nasih-studio-review-2026-12-05`,
branch `main`, a private development review destination authorized by the owner.
Its parent snapshot `2eda23b6e13f7c694764a45dc875e364e2961fc2` is preserved on
`snapshot/studio-before-repairs-2026-12-05`. The runtime code comes from canonical
`hagati-mehtagati-v2` repair commit `9ccb98383f54d94b0d076f738247c7cd1e325ac1`.
See `STUDIO-REVIEW-IDENTITY.json` and `docs/STUDIO-REVIEW-2026-12-05.md`.

The owner subsequently requested the one-time Studio handoff step by step and
created/pushed this private repository. That explicit direction supersedes the
older stop-new-repository paragraph below. Preserve the working normal sync
binding; do not reset connections or force-push the original production main.
The GitHub copy is not proof Studio has pulled or run it. Canonical production
main and draft PR5 remain unchanged. Live natural voice, Maps and independent
judge hosting remain separate acceptance gates.

---

# Current NASIH work — resume here

Owner: HOSSAM ISMAIL. Current user-facing date: 5 December 2026, Africa/Cairo.
Submission target: 25 December; founder review: 23 December.

## Source and authorization

- Repository: VISTARA-AI-GROUP/hagati-mehtagati-v2.
- Working branch: repair/nasih-judge-v2-2026-12-04; existing draft PR5.
- Application repair before this voice work: 8f4026e; previous documentation head: 3062d70.
- Read the live branch HEAD and CI rather than treating these historical SHAs as the latest.
- Normal private development, bounded tests, commits and private branch pushes are authorized.
- Public publication, production merge, purchases, outbound messages and real transactions need the owner's final approval.

## Concrete code work now

The voice repair adds MP3 frame and WAV sample/container validation across Azure,
ElevenLabs, direct Gemini and the existing PCM path. It removes the browser's
premature 2.5-second cancellation, adds an explicit voice retry with text preserved,
and makes capability reporting follow the selected provider. The frame policy now
allows the exact AI Studio origin while retaining protection against other origins.

Three regression tests failed before the repair: delayed valid speech, a truncated
MP3 tag reported as audio, and an empty RIFF header reported as audio. After the
repair, 32 core tests and 10 Azure/HTTP tests passed; TypeScript, build and the
original66 checks passed. Browser checks passed in Arabic/English, including
3.1-second delayed voice retry and allowed Studio/blocked unrelated frame origins.
Read the latest CI and docs/judge-v2-2026-12-04/browser-results.json for evidence.
The committed MP3 fixture is a synthetic test tone, not a natural voice sample.

## Verified integration and limits

- n8n Cloud71 → local132 → Bridge2.2.0 succeeded after Windows startup.
- Local execution133 returned the exact Antigravity canary VISTARA_AGY_READY.
  It used no tools or file operations; it does not prove a complete coding worker.
- MASTER CONTROLLER is a restricted diagnostic/read router, not a complete delivery worker.
- The Bridge browser contract exposes health, page listing and isolated inspection only.
  It provides no click/type/editor-write capability in this chat.
- AI Studio original app: 9bcb94f0-5f1b-4335-b533-0ff91d79da3e.
- Imported review app observed in the owner's screenshot:
  efcf38e6-7488-452a-aa27-f5ea86087101. Its imported branch has not been verified.
- Both Studio screens offered new-repository sync/force-push rather than a normal
  repository/branch/pull state. Do not force-push main or repeat OAuth setup.
- Stop the proposed new-repository setup and screenshot-by-screenshot UI loop.
  The owner explicitly rejected further manual operation as the development method.
- Windows dev worktree reports58 modifications. Only package.json, server.ts and
  src/App.tsx were content-compared: all match old main after BOM/EOL normalization.
  Do not overwrite that worktree or generalize the three-file comparison to all58.

## Live provider status

The bound KHABEER_API_KEY is ready only for api.5abeer.ai. Authenticated catalog
requests succeeded: OpenAI list8 models; native list10 entries; neither listed TTS.
No natural speech output has been generated with this account. Never send that key
to Google, a new host, GitHub, or another service. Direct Gemini/ElevenLabs/Azure
keys are not available in this Cloud environment. Do not claim natural voice,
1.5-second first audio, live Maps acceptance or laptop-off completion from fixtures.

## Continue without resetting the owner

A private Cloud review server was prepared from an isolated worktree at
/workspace/nasih-private-preview, port3000, with synthetic data in
/workspace/.nasih-preview/data. Runtime metadata and smoke evidence live in that
private runtime directory, outside Git. It is not judge hosting. The selected
Cloud environment currently has SSH22 only, no HTTP preview portal, and this chat
does not offer open_cloud_preview. Its change tool cannot add preview ports.
The owner must enable HTTP Previews3000 / Apply to this chat once before a hosted
owner-only URL can be returned. Do not substitute a public tunnel or invent a URL.
Preview deployment uncovered a generic500 when a text-only Khabeer key attempted
speech. The adapter now checks the catalogue first and returns a typed503 without
requesting synthesis. The core suite is now33 cases. Verify the latest CI and
update the preview worktree/server to its exact head before returning the link.

1. Read current HEAD, worktree and CI; collect/resolve the remaining code-test failures.
2. Continue authorized coding and tests directly through GitHub/Cloud.
3. Keep the real blockers explicit: selected voice provider/key and audition, live
   Maps configuration, durable judge hosting, protected submission requirements,
   founder footage and independent laptop-off acceptance.
4. A Cloud task workspace is not an always-on worker. Do not claim coding continues
   after this chat/session stops unless an actual queued external job is verified.
5. The n8n ledger read succeeded72. A later full-history ledger update was rejected
   by automatic review for private-data transfer. It remains unchanged; do not retry
   that transfer indirectly. Authorized project evidence is retained in this repository.
