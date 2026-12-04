# VISTARA family UI — WABOTI reference

Owner direction: HOSSAM ISMAIL, 2026-12-03. WABOTI at commit 1688581f40dbfcd39bbcadd7922c85f72f51841f is the visual reference. Its rejected gold/blue replacement logo is not part of the identity. Keep product behavior and permissions separate from these presentation components.

`FamilyBrand.tsx` derives the original WABOTI logo frame, splash, header and desktop/mobile role navigation. `FamilyHomeHero.tsx` derives the original logo showcase and visitor/user entry cards. `theme.css` defines the navy #071B3E, surface #0B2A5E, blue #3FA9E0, cyan #4FC3F7, pale gold #FFF3A0 and Cairo typography. `products.ts` supplies only product identity and copy. `NasihInvitation.tsx` gives the same original assistant identity and decision-support wording.

For a new product, reuse this directory unchanged and add its approved identity/configuration. Supply actual destination callbacks and server-enforced permissions in the app. Do not create a new color system, redraw logos, generate a substitute identity, or grant roles by changing a UI tab. Preserve an image's aspect ratio. A successful UI click does not prove an AI/provider integration.

Hagati main hero copy: only نفع واستنفع below the original large logo; do not repeat the product name, الناس للناس or تعامل بذكاء. Do not add a descriptive paragraph below the Hagati tagline; an empty product description omits the paragraph. Keep the original logo artwork, including الناس للناس, in the top-right header. Source images remain byte-identical.

The same directory is currently vendored into the three development branches. This is not yet a separately published npm package. The manifest hashes and `node scripts/check-vistara-ui.mjs /path/to/other/checkout` detect drift. Update all consumers deliberately; never merge the SBAW entrypoint over WABOTI main.

The common visual shell applies to the entrance screen only. Compact visitor/user controls adapt to mobile width; the full-width NASIH label points to its animated original icon, and only the icon opens guidance. Keep each app’s internal screens, controls and roles independent.
