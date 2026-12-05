# Nebu routing, explanation latency and running build identity — 5 December 2026

The owner reported that `إزاي نبو بيشتغل وإيه فرق القيمة؟` failed four times
at about20.6seconds, other replies took15–34seconds, and `/api/ready` still
displayed an old release. These requests extend the earlier four-fix scope.

## Independently reproduced runtime failure

The owner supplied https://nasih-studio-review-2026-12-05.ai.studio/.
On5December at14:27UTC, the exact question returned504 in20,805ms through
JSON chat; SSE carried a504 `DEADLINE_EXCEEDED` error in21,041ms.
Health independently reported model=true, speech=true, maps/places=false and
demo=false. Readiness still said `NASIH-JUDGE-V2-2026-12-04` without build data.
This is evidence from the public runtime before this private repair, not evidence
that the repaired source has been deployed there.

The router recognized `قيمة` as an external appraisal before checking platform
inquiries. Nebu/value-difference explanations therefore entered web research,
whose model synthesis attempt still had a20-second cap. Raising every timeout
would leave this incorrect route in place.

## Resulting behavior

- Explicit Nebu concept questions, and value-difference follow-ups to a recent
  user Nebu question, use documented platform guidance with zero provider calls.
  It explains the prototype comparison scale and an illustrative600/900/300 gap,
  identifies simulated balances, and preserves permissions and explicit approval.
  Item appraisals, personal balances, wallet actions, medical refusals, images
  and service matching retain their existing paths.
- Plain, non-complex platform explanations try an advertised `gemini-4-argon`
  for at most18seconds, retaining the existing Pro/independent-provider fallback
  within the overall60-second deadline. Draft requests, discovery, complex work,
  images and research retain their primary routing. Short explanations cap
  output at1024tokens; ordinary text Gemini2.5 thinking is bounded at128.
  Discovery keeps its output budget for structured drafts.
- `/api/ready` returns `Cache-Control: no-store`, actual runtime-source and served
  client SHA256 fingerprints, optional Git commit/dirty state, and a release ID
  derived from those fingerprints. It works without `.git`. Hidden files and
  source symlinks are excluded; environment variables and secrets are not hashed.

## Validation and practical limits

New routing/SDK checks:12passed. Build identity regression:1passed. Actual isolated
production HTTP handlers answered the exact question4times each via JSON and SSE,
all200, below1second, without any configured provider. Actual390x844 Chromium
UI checks passed in Arabic and English,264ms/128ms, without response mocks,
red errors or draft cards. TypeScript and Vite build passed. Original66checks,
43judge-core cases,11Azure/HTTP cases,5transcription cases and existing recovery,
speech and delayed23-second handler/browser checks passed locally. CI repeats
the complete repository workflow on the new commit; its live result must be
checked separately, never inferred from these local checks.

Live Cloud timing samples used the existing Khabeer host-bound credential:
Pro took32,700ms on a platform introduction. Catalog-constrained Argon samples
took11,308ms and6,932ms. After the routing change, an unconstrained application
request selected Argon itself and succeeded in8,976ms with one model call.
These are small samples, not a general latency guarantee. A separate draft
comparison exceeded an18-second test abort; therefore draft primary routing
was not changed. Gemini2.5Flash was absent from this account's advertised catalog
and was not invoked. No credential was copied, printed or sent to another host.

The failover suite's old Nebu prompt was replaced by a non-Nebu platform question:
the test must still exercise four provider attempts and select `g1`, rather than
being bypassed by the new zero-call concept answer. Its assertions were retained.

Local raw evidence and screenshots are in
`/workspace/deliverables/nasih-nebu-latency-2026-12-05`. The committed machine
summary is `docs/verification/nebu-2026-12-05.json`.

## Preserve the newer Studio voice repair

The owner reported activating Azure FreeF0 in NorthEurope and successful MP3
output with `ar-EG-ShakirNeural`. Independent public health confirmed speech=true;
this assistant has not auditioned the voice. Keys stay in Studio Secrets.

The owner also supplied a newer Studio-only transcription repair:30/48/55-second
attempt/server/client limits, explicit user contents, no nested httpOptions,
Argon before3.8Flash backup, and transcribe-only408/500 errors to pass Preview
nginx without its502/503/504 HTML replacement. The reported live local-proxy
transcription took26,399ms and the following chat8,031ms. Physical microphone
capture through an authenticated external browser was not tested in that report.

Those Studio edits have not been exported or source-compared here. This repair
does not change `shared/transcriptionPolicy.ts` or the transcription function/
route. Apply only its targeted hunks/new files to Studio; replacing whole
`server.ts` or `server/nasih.ts` could erase the newer voice repair. GitHub private
development copies are not proof that Studio or the public runtime updated.

No production merge, public publication, purchase, outbound message or real
transaction is part of this change. PR5 remains draft.
