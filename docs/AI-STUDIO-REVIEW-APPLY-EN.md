# Apply the existing NASIH review release

The canonical source is the private GitHub branch `repair/nasih-judge-v2-2026-12-04`, based on `5306a25313755552f1fa3124fea6bed4b6669f67`. Do not create a replacement app, redesign the entrance, re-enter credentials in chat, or treat an uploaded ZIP as proof AI Studio has applied the release.

The review package contains the full owned source, build, implementation diff and acceptance evidence. Use the existing project's repository workflow/editor to inspect the same commit. A direct authenticated AI Studio editing session is not available to this Codex environment; GitHub access does not confer that session. Public AI Studio changes and publishing require the owner's final approval of the exact release. The current public URL remains an older build until explicitly deployed and retested.

## Implementation contract for any editor/agent

Preserve approved identity assets and the entrance: original logo and only “نفع واستنفع” below it, compact Visitor/User controls, inert NASIH instruction rectangle and clickable animated original owl. Keep existing interior services, permissions, consent language and Nebu rules.

Integrate the actual reviewed source rather than asking a model to recreate it from screenshots. Changes include:

- Authoritative route parsing, listing URLs and isolated root/map error boundaries. Runtime Maps browser key only; no SDK load without it, and no server Places key in client code.
- Server scope refusal before provider calls, grounded matching from the catalogue, conditional availability, existing version-bound approval and publication idempotency.
- Explicit runtime capabilities and synthetic data labels, public payload projection, demo flag on the server, headers and actor-scoped audit.
- Separate server speech adapters for ElevenLabs, direct Gemini Interactions and Azure; same-language voice, sentence playback, cancellation, MIME-aware cache and explicit optional device speech.
- Bilingual failure states, modal focus/Escape lifecycle and preservation of drafts/request receipts after interruption.

## Review gates

Run the repository's CI on the exact commit, including `npm run verify`, speech/transcription contracts, the judge core suite and all Playwright flows. Provider tests use controlled fixtures; do not describe them as live API, microphone or speaker tests. Validate actual voice/map credentials, phone playback and the independent HTTPS host separately.

Use `.env.example` and `config/azure-speech.env.example` for names only. Add real secrets to the target's server secret store. `VITE_` variables must never contain Khabeer, speech, session or server Places credentials. A Maps browser key is necessarily public and must be restricted by HTTP referrer, API and quotas.

Before approval, compare the accepted source SHA, bundle hash, server `/api/ready`, runtime capability flags and built asset names. After approval and deployment, run the full independent acceptance route and record its evidence. No automatic merge, purchase, public publication or real transaction is included in this handoff.
