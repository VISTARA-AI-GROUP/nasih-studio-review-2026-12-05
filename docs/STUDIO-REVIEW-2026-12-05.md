# NASIH private Studio review — 5 December 2026

Display name: **NASIH — مراجعة 05-12-2026**. This names the editor review copy;
the approved customer-facing product names and original identity stay intact.

## Source and rollback

- Canonical repair: `VISTARA-AI-GROUP/hagati-mehtagati-v2` at
  `9ccb98383f54d94b0d076f738247c7cd1e325ac1`; its CI run47439198221 succeeded.
- Studio upload: `2eda23b6e13f7c694764a45dc875e364e2961fc2`, preserved on
  `snapshot/studio-before-repairs-2026-12-05`.
- Destination: this private review repository, branch `main`, via a normal commit
  on top of the Studio upload. No force push, original production merge or public Publish.
- The compared package.json, package-lock.json, vite.config.ts and metadata frame
  permissions required no Studio-specific runtime changes. Application source,
  configuration, original assets and tests match the canonical repair. Only the
  editor metadata name and review provenance/resumption documents differ.

## Studio handoff

The owner created this repository from Studio and pushed the148-file snapshot.
With the same app open, refresh its GitHub sync status and pull the incoming
GitHub change. If Studio has new unsaved edits, preserve them before resolving
any conflict; do not select Force push. Pull completion and preview startup must
be verified before calling the Studio copy updated. If the editor title does not
follow metadata.json automatically, rename the project beside its title.

## Review route

1. Confirm the large original Hagati logo has only نفع واستنفع beneath it.
2. Confirm compact Visitor/User controls and the NASIH invitation; only the owl
   icon opens the assistant.
3. In Arabic and English, ask an out-of-scope medical question: safe refusal.
4. Ask for the Maadi maths tutor: catalogue listing350Nebu, conditional status.
5. Open map, then opportunities/home and a listing URL, refresh, back/forward.
6. Confirm voice availability, visible retry/error text and text preservation.
   A text-only provider account cannot establish working natural speech.

Automated test fixtures do not establish natural Egyptian/English voice quality,
live Maps API authorization or independent judge availability. Configure selected
voice and Maps credentials only in the target server secret store; never copy
Cloud-bound Khabeer or company integration credentials to this repository.
