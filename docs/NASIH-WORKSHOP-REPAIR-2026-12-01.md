# NASIH workshop repair — 1 December 2026

Reference: `NASIH_Workshop_02_Consolidated_Readiness_V1_AR_2026-12-01.pdf`, the supplied workshop report and addenda. These repairs follow the engineering priorities in that material; they are not new competition requirements.

## Implemented in this repair

- GPS enriches the original question without adding another user message. Its history ends before that question. An explicit GPS change is a new, payload-bound request.
- Manual retry reuses the original request ID and serialized payload, including its original location/history. It replaces the partial assistant bubble rather than duplicating the user question.
- A completed reply is recorded before success is sent. Caller- and payload-bound receipts survive a same-disk server restart for up to 24 hours, bounded to the most recent 500 replies. An identical retry retrieves that reply without another provider call. The UI identifies a recovered reply as historical, not a fresh search.
- Private text and composer drafts are saved in the same browser tab for 24 hours, under a server-confirmed account/guest scope. A refresh restores them without resubmitting. Logout and a different confirmed caller clear the previous tab cache. Account changes remount the widget; a different caller cannot load the previous scope. Guest signing identity survives a same-disk restart when no explicit signing secret is supplied.
- Photos, raw voice clips, generated audio and actionable draft cards are not serialized into tab recovery. Image requests need reattachment after reload. Restored text does not grant publication approval.
- Partial responses remain visibly incomplete. Voice errors have their own notice and cannot create a chat retry.
- Provider TTS has a 20-second browser budget instead of a premature 1.8-second abort. Closing or replacing playback cancels pending audio. Browser speech must actually start before reporting success, retains the utterance, and never substitutes an English-only voice for Arabic.
- `/voice-check.html` checks Arabic voice availability and speaker output without using the Nasih API key. A physical Windows listening test remains required.
- `/api/ready` identifies this release as `NASIH-READINESS-FIX-2026-12-01`.

## Validation and workshop mapping

- TypeScript, production build, 55 existing isolated checks passed.
- Seven additional unit checks cover real-process receipt retrieval, owner/payload binding, expiry, text-only tab recovery, Arabic voice selection, speech startup and cancellation.
- Browser regression checks cover a provider outage, partial text, page reload plus same-disk server restart, stable guest identity, an identical explicit retry, completed-reply retrieval, account scope isolation, clear-chat persistence, missing Arabic voices, TTS slower than 1.8 seconds and cancellation of late audio. Providers/playback are controlled fixtures; no new paid provider call was used.
- Desktop/mobile Arabic/English matrix includes the GPS regression.

| Workshop area | Evidence added | Acceptance limit |
| --- | --- | --- |
| D02, S03, S07, S08 — recovery and safe failure | Tab text/pending payload recovery, completed-reply receipt, marked partial output | Same tab and same disk; not cross-device or server replacement |
| C04/C05 and G6 — conversation/voice channel | GPS and retry regression; voice-specific notice and matching language | Actual Arabic provider audio/device voice must still be heard on Windows |
| S02, W01/W02 — isolation | Scope-bound cache and receipt tests | Does not replace the planned two-account filmed acceptance scenario or audit trail |

The original 24-case workshop workbook remains NOT RUN as a formal acceptance record. These targeted regressions provide supporting evidence; they do not automatically mark all workshop cases PASS.

## Still pending

Physical Arabic voice output on Hossam's Windows device; provider TTS availability for the installed key; reliable public judge hosting; external user trials; business audit trail; measured live costs/latency; final competition materials.

This prototype uses a single Node process and local disk. In-flight work is not a durable transaction queue. A process crash before a completed receipt is saved can leave an uncertain provider result; no exactly-once billing guarantee is claimed. Chat recovery never automatically publishes, approves, transfers funds, contacts a human, or submits another paid request. Clearing the chat clears this tab's transcript, not already issued server receipts; receipts expire automatically as they are pruned by normal activity.

## Windows application

Apply the accompanying update to `C:\Users\Lenovo\Downloads\Hagati-Unified-Preview`. It preflights all source hashes, backs up affected files and refuses conflicting local edits before writing anything. Existing encrypted API key, `.local-preview` launchers/data and Windows test-runner changes are excluded. Rebuild, then run the existing owner-side `RESTART-LOCAL-PREVIEW.cmd` interactively. Use the address opened by that launcher and verify `/api/ready` release identity. Do not assume the port remains 3301.
