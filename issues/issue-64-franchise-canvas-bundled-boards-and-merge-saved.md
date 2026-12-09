# Issue #64: Franchise Canvas Auto-Seeded Marvel Boards & Merge Saved Board

## Summary
Automatically seed 18 curated non-MCU live-action Marvel universe Franchise Canvas boards into the user's board list once on first canvas load (including extended cuts, sequel TV movies, and series split per season), and add a **Merge Saved Board** tab inside the Import modal so saved boards can be merged with automatic crossover bridge deduplication in one click.

## Root / Feature Scope
1. **Bundled Curated Marvel Boards (`src/data/bundledCanvases.ts`, 18 universes / 47 nodes):**
   - **Connected to `Deadpool & Wolverine` (`tmdbId: 533535`):**
     - `Blade Universe` (*Blade*, *Blade II*, *Blade: Trinity*, *Blade: Trinity — Unrated Extended Version*, *Blade: The Series*, bridge *Deadpool & Wolverine*)
     - `Daredevil & Elektra (2003–2005) Universe` (*Daredevil*, *Daredevil: Director's Cut*, *Elektra*, *Elektra: Director's Cut*, bridge *Deadpool & Wolverine*)
   - **Multi-Entry Legacy Universes:**
     - `The Incredible Hulk (1977–1990) Universe` (2 pilot TV movies, *The Incredible Hulk* S1–S5, 3 sequel TV movies)
     - `The Amazing Spider-Man (1977–1979) Universe` (1977 pilot movie, S1–S2 series, *Spider-Man Strikes Back*, *Spider-Man: The Dragon's Challenge*)
     - `Japanese Spider-Man (Supaidaman 1978) Universe` (*Supaidaman* TV series + *The Movie*)
     - `Captain America (1979) Universe` (*Captain America*, *Captain America II: Death Too Soon*)
     - `Ghost Rider (2007–2011) Universe` (*Ghost Rider*, *Extended Cut*, *Spirit of Vengeance*)
   - **Standalone Legacy Universes:**
     - `Captain America (1944) Serial`, `Dr. Strange (1978)`, `Howard the Duck (1986)`, `The Punisher (1989)` (+ Workprint/Uncut), `The Punisher (2004)` (+ Extended Cut + *Dirty Laundry* short), `Punisher: War Zone (2008)`, `Nick Fury: Agent of S.H.I.E.L.D. (1998)`, `Hulk (2003)`, `Man-Thing (2005)`, `Captain America (1990)`, and `Generation X (1996)`.
2. **Idempotent One-Time Board Seeding (`src/utils/canvasSeed.ts` + `src/components/canvas/FranchiseCanvasView.tsx`):**
   - Persists seeded `seedKey`s in `db.settings` (`seeded_bundled_canvas_ids`) so user deletions or renames never respawn on future loads.
   - Skips creating duplicate boards when a board with the same name already exists (case-insensitive) and keeps the user's current active board selected when seeding completes.
3. **Merge Saved Board Tab (`src/components/canvas/CanvasImportModal.tsx`):**
   - Adds a **Merge Saved Board** tab alongside **Import JSON** to search, preview bridge intersections (`Bridge • N`), and merge any saved board into the active canvas via `mergeCanvasGraphs`.

## Verification
- `tsc --noEmit` (0 errors)
- `npx oxlint` on changed files (0 errors)
- `npm test`: **282/282** tests passing across 86 suites (including unit tests for `BUNDLED_CANVASES` schema/bridges and `seedBundledCanvases` idempotency)
- `npm run build`: rebuilt standalone `index.html` and updated `public/sw.js`
