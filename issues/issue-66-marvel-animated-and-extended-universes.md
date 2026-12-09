# Issue #66: Add 22 Remaining Live-Action, Imprint & Animated Marvel Universes (X-Men '97 Bridge)

## Summary
Add all **22 remaining Marvel universes** (108 nodes, 100% with TMDB posters and valid `YYYY-MM-DD` release dates) both as individual portable JSON exports in `exports/` and bundled compactly into `src/data/bundledCanvases.ts` (`40` total bundled boards: existing `18` `marvel_legacy_*` + new `22` `marvel_ext_*`). Existing seeded boards are skipped cleanly while all 22 new boards are added automatically on next reload.

## Added Universes (22 Boards)
1. **1990s Marvel Animated Universe (Earth-92131)** — includes *X-Men: The Animated Series* (S1–S5), *Iron Man* (1994, S1–S2), *Fantastic Four* (1994, S1–S2), *Spider-Man: The Animated Series* (S1–S5), *The Incredible Hulk* (1996, S1–S2), *Silver Surfer* (S1), *Spider-Man Unlimited* (S1), and **bridge *X-Men '97* (S1–S2, `tmdbId: 138502`)** matching the MCU board!
2. **Live-Action Gap:** *Mutant X (2001–2004)* (S1–S3)
3. **Marvel Imprints / Ultraverse:** *Night Man (1997–1999)* (S1–S2), *Men in Black Universe* (4 films + *MIB: The Series* S1–S4), *Kick-Ass Universe* (2 films), *Kingsman Universe* (3 films), *Powers (2015–2016)* (S1–S2), and *Big Hero 6 Universe* (film + series S1–S3 + *Baymax!* S1)
4. **Other Marvel Animated Universes:**
   - *Marvel Yostverse (Earth-8096)* (*Wolverine and the X-Men*, *Hulk Vs.*, *Avengers: Earth's Mightiest Heroes* S1–S2, *Thor: Tales of Asgard*)
   - *2010s Disney XD Marvel Universe (Earth-12041)* (*Ultimate Spider-Man* S1–S4, *Avengers Assemble* S1–S5, *Hulk and the Agents of S.M.A.S.H.* S1–S2, *Guardians of the Galaxy* S1–S3)
   - *Marvel Anime Universe (Madhouse)* (4 series + 2 animated features)
   - *Spider-Man (1981) & Amazing Friends Universe*, *X-Men: Evolution* (S1–S4), *The Spectacular Spider-Man* (S1–S2), *Spider-Man (1967)* (S1–S3), *M.O.D.O.K. (2021)*, *Hit-Monkey* (S1–S2), *Marvel Rising* (Initiation + Secret Warriors + 5 2019 specials), *Moon Girl and Devil Dinosaur* (S1–S2), *Spidey and His Amazing Friends* (S1–S5), *Iron Man: Armored Adventures* (S1–S2), and *Marvel's Spider-Man (2017)* (S1–S3)

## Verification
- Verified all 52 exported Marvel boards (339 total nodes): 0 API key leaks, 0 invalid dates, 0 missing posters on the 22 new boards, and exact bridge keys `tmdb:tv:138502:s1` & `tmdb:tv:138502:s2` linking *1990s Marvel Animated Universe (Earth-92131)* to *Marvel Cinematic Universe (Complete)*.
- `tsc --noEmit` (0 errors), `oxlint` (0 warnings, 0 errors), `npm test` (**283/283** passing across 86 suites), `npm run build` (standalone `index.html` and `public/sw.js` regenerated cleanly).
