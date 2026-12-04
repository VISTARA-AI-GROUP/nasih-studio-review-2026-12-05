# Voice transcription regression, 30 November 2026

The reported Windows browser failure was a transcription timeout. The cloud
diagnostic reproduced it with a 2.75-second synthetic English speech fixture:
the original 9.5-second attempts both expired. A tuned PCM WAV request returned
the correct words in 8.6 seconds. Sending raw WebM still expired at the expanded
36-second deadline, so extending the timeout alone was insufficient.

The browser now converts WebM to mono 16 kHz PCM WAV locally before uploading it.
The original recording remains available for playback. Transcription generation
has bounded output, a small Gemini 2.5 thinking budget, one HTTP attempt per model,
and a shared 36-second server / 40-second browser deadline.

Validation:

- TypeScript and the production build passed.
- Five offline tests passed: transcript, generation limits, bounded failover,
  failure and silence handling, and WAV encoding.
- A real Chromium MediaRecorder captured the synthetic speech as WebM; the app
  uploaded a valid 2.94-second mono 16 kHz WAV and handled a mocked timeout.
- That browser-normalized recording was sent to the real
  `POST /api/nasih/transcribe` on an isolated cloud server. Khabeer / Gemini 2.5
  Pro returned HTTP 200 and the correct English transcript in 9.98 seconds.

This verifies a controlled synthetic English fixture. The user's physical
Windows microphone and Arabic speech must be checked after applying the update
locally. No Windows launcher, encrypted key store, account or design was changed
by this patch. Detailed measurements are in `voice-live.json` and
`voice-browser.json`.
