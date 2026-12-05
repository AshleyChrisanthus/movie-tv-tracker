<div align="center">

<img src="./public/favicon.svg" alt="BingeLog logo" width="64" height="64" />

# BingeLog

**A local-first, privacy-focused media tracker for Movies, TV Shows, Books, and Audiobooks — available as an installable PWA and a standalone single-file web app.**

![React](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-5%2F7-3178C6?style=flat-square&logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-8-646CFF?style=flat-square&logo=vite&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-v4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)
![IndexedDB](https://img.shields.io/badge/Storage-IndexedDB_%2F_Dexie-0A84FF?style=flat-square)
![E2EE](https://img.shields.io/badge/Sync-AES--256--GCM_E2EE-30D158?style=flat-square)
![PWA](https://img.shields.io/badge/Format-PWA_%26_Single--File-FF9F0A?style=flat-square)

[Features](#key-features) · [Metadata Providers](#metadata--external-services) · [Getting Started](#getting-started) · [Self-Hosted Sync](#self-hosted-e2ee-cloud-sync-optional) · [Project Structure](#project-structure) · [Scripts & Testing](#available-scripts--testing) · [Privacy](#privacy--security)

</div>

---

## Overview

**BingeLog** is a fast, serverless personal media library that stores everything locally in your browser's IndexedDB (`BingeLogDB`) — no accounts, no tracking, and no required backend servers.

Out of the box, BingeLog searches across keyless public metadata APIs (with optional TMDB and Google Books API key support for richer movie, collection, and watch-provider data), compiles down to a single portable HTML file (`index.html`) alongside installable PWA assets, and optionally synchronizes your library and theme settings across devices using zero-knowledge **AES-256-GCM** client-side encryption.

---

## Key Features

### 🎬 Movies & TV Shows
- **Episode-Level & Multi-Season Tracking**: Toggle individual episodes, mark full seasons at once, or bulk **strike-off** all episodes up to any season and episode.
- **Smart Auto-Status**: Automatically transitions shows between `Plan to Watch`, `Watching`, `Caught Up` (when all aired episodes are watched on an ongoing series), and `Completed` (when a series has ended or been canceled), while respecting manual `On Hold` and `Dropped` states.
- **Aired-Episode Awareness & Runtimes**: Distinguishes aired vs. unaired episodes using network timezones, computes total and remaining watch time, and displays content certifications.
- **Personal vs. Community Ratings**: Keeps your personal score separate from community/provider ratings with configurable rating scales.
- **Theatrical-to-Streaming & Watch Providers**: Tracks regional theatrical/digital/streaming release dates and watch providers per configured streaming region.

### 📚 Books & Audiobooks
- **Dedicated Tracking Modes**: Separate Books and Audiobooks support with **pages**, **chapters**, **percentage**, and **listening time (`HH:MM:SS`)** progress tracking.
- **Editions & ISBN Lookup**: Search by ISBN, browse nested editions, and switch between print/eBook/audiobook editions with proportional progress scaling.
- **Audiobook Metadata**: Displays narrator details and supports audio previews where provided by the metadata source.

### 🕸️ Interactive Franchise Canvas
- **Visual Universe Mapper**: Build drag-and-drop watch-order graphs using `@xyflow/react` and automatic `dagre` layout.
- **Rich Nodes & Typed Relationships**: Add media nodes, group containers, and note nodes connected by typed edges (`chronological`, `release`, `sequel`, `prequel`, `spinoff`, `crossover`, `custom`).
- **Franchise Sequences**: Import TMDB movie collections, auto-detect franchise sequences across your library, surface **Next in Franchise** prompts, and mark or add titles with one click.

### ⏰ Upcoming Releases & Library Organization
- **Live Episode Countdown Ticker**: Timezone-aware countdowns to upcoming episodes with tab-visibility and PWA wake updates.
- **3-Tier Upcoming Filter**: Focus on imminent airings and theatrical/streaming releases across configurable day windows.
- **Flexible Organization**: Pin favorite titles with a dedicated pinned section, organize into custom folders/lists, switch between **Grid** and **Compact List** views with density and columns-per-row controls, and sort by release date, last-aired date, rating, or title.

### 🔐 End-to-End Encrypted Cloud Sync & QR Pairing
- **Zero-Knowledge Encryption**: Encrypts sync payloads client-side with the Web Crypto API using **AES-GCM (256-bit)**, a **128-bit authentication tag**, a fresh random **12-byte IV** on every upload, and optional **PBKDF2 (SHA-256, 100,000 iterations)** passphrase key derivation.
- **QR Code & URL-Fragment Pairing**: Pair another device by scanning a QR code or opening a URL-fragment link; keys never travel to the sync server.
- **Smart Merging & Controls**: Tombstone-aware bidirectional merging, theme settings synchronization, and dedicated Force Push / Force Pull controls.

### 💾 Local-First Storage & 3-Tier JSON Backups
- **IndexedDB Persistence**: Powered by Dexie.js (`BingeLogDB`) for instant offline reads and writes.
- **3 Backup Tiers**: Export in **Minimal**, **Compact**, or **Full** JSON modes, and restore with either **Merge** or **Clean Overwrite**.
- **Seamless Local Exports**: Save directly to a linked local directory via the File System Access API, write to `exports/` via the Vite dev server (`/api/export`), use the native file picker, or trigger a standard browser download.

### 🎨 Glassmorphic Themes & Responsive UI Mode
- **Light & Dark Modes + 7 Dual-Mode Presets**: Choose from *Modern Apple*, *Ocean Sapphire*, *Cyberpunk Neon*, *Emerald Forest*, *Sunset Amber*, *Rose Velvet*, and *Nordic Frost*, plus granular CSS variable overrides and dynamic genre tag tinting (documented in [`design.md`](./design.md)).
- **Native Responsive UI Mode**: An atmospheric living-sky mode (`dawn`, `day`, `goldenHour`, `dusk`, `night`) with solar polarity, live local weather effects, an ambient banner/weather pill, and an interactive city/location picker.

### 📱 Mobile PWA & Standalone Single-File Build
- **Installable PWA**: Includes a Web App Manifest (`public/manifest.webmanifest`), generated icon suite, Web Share Target integration, and a SHA-256 cache-busted service worker (`public/sw.js`).
- **Mobile-First Navigation**: Scroll-aware bottom navigation bar, dedicated Upcoming tab, carousel for in-progress titles, and bottom-sheet detail & filter views.
- **Portable Single-File HTML**: `npm run build` produces a self-contained `index.html` via `vite-plugin-singlefile` that can be hosted statically anywhere or opened directly.

---

## Metadata & External Services

| Provider | Coverage | API Key | Notes |
| :--- | :--- | :--- | :--- |
| **TMDB** | Movies, TV shows, collections, certifications, regional watch providers | Optional (`VITE_TMDB_API_KEY` or in-app Settings) | Unlocks full movie metadata, collections, and watch providers |
| **TVMaze** | TV shows, episode lists, air schedules | None (Keyless) | Automatic fallback when no TMDB key is configured |
| **iTunes / Apple Books** | Movies (fallback), eBooks, Audiobooks & audio previews | None (Keyless) | Default audiobook provider |
| **Open Library** | Books, editions, ISBN lookup, audiobooks | None (Keyless) | Default book provider |
| **Google Books** | Book search & metadata | Optional (in-app Settings) | Automatically falls back to Open Library on rate limits |
| **Open-Meteo** | Weather conditions, forecasts, and city geocoding | None (Keyless) | Powers Responsive UI Mode weather & solar timing |

---

## Tech Stack

| Layer | Technology |
| :--- | :--- |
| **UI Framework** | React 19, TypeScript |
| **Build & Bundling** | Vite 8, `vite-plugin-singlefile`, Tailwind CSS v4 |
| **Local Database** | IndexedDB via Dexie.js |
| **Franchise Graph** | `@xyflow/react` (React Flow) + `dagre` |
| **Icons** | `lucide-react` |
| **Cryptography** | Browser Web Crypto API (AES-256-GCM, PBKDF2-SHA256) |
| **Linting & Testing** | Oxlint, Node.js `node:test` + `fake-indexeddb` |

---

## Getting Started

### Prerequisites

- **Node.js** 20+ and **npm**

### Local Development

```bash
git clone <repository-url>
cd <project-folder>
npm install
npm run dev
```

Vite serves the development app from `index.dev.html` and includes local `/api/export` and `/api/exports` dev endpoints for saving JSON backups into `exports/`.

### Optional Environment Configuration

You can configure a TMDB API key directly in the in-app **Settings** modal (stored locally in IndexedDB), or copy [`.env.example`](./.env.example) to a gitignored `.env.local` file to pre-configure build/dev defaults:

```env
VITE_TMDB_API_KEY=your_tmdb_api_key_here
VITE_SYNC_WORKER_URL=https://your-sync-worker.your-subdomain.workers.dev
VITE_LIVE_PWA_URL=https://your-app-url.example.com
```

### Building the Standalone & PWA Bundle

```bash
npm run build
```

This runs TypeScript typechecking (`tsc --noEmit`), generates PWA icons, builds the single-file bundle with Vite, emits a standalone `index.html` (both at the repo root and in `dist/`), and updates the SHA-256 cache name in `public/sw.js` and `dist/sw.js`.

---

## Self-Hosted E2EE Cloud Sync (Optional)

All encryption and decryption happen in the browser before any payload leaves your device. BingeLog supports three vault storage backends configurable inside the **Cloud Sync** modal:

1. **Cloudflare Worker + KV (Recommended)**
   - Deploy [`server/cloudflare-sync-worker.js`](./server/cloudflare-sync-worker.js) to Cloudflare Workers.
   - Create a Cloudflare KV namespace named `SYNC_VAULTS` and bind it to the worker variable `SYNC_VAULTS`.
   - Point BingeLog's Cloud Sync custom endpoint to your deployed worker URL (e.g. `https://your-sync-worker.workers.dev`) directly in the **Cloud Sync** modal, or set `VITE_SYNC_WORKER_URL` in your gitignored `.env.local`. The worker exposes `GET` and `PUT /api/vault/:vaultId` with CORS support and 180-day KV TTL retention.

2. **Supabase**
   - Create the backing table in your Supabase project:
     ```sql
     create table sync_vaults (
       vault_id text primary key,
       envelope jsonb not null,
       updated_at timestamptz default now()
     );
     ```
   - Enter your Supabase project URL and anon key in the **Cloud Sync** modal.

3. **Public REST Relay**
   - Zero-configuration fallback suitable for quick testing across devices (data remains AES-256-GCM encrypted client-side).

---

## Project Structure

```text
├── public/                 # PWA manifest, service worker (sw.js), and icons
├── scripts/                # PWA icon generator, standalone HTML builder, cache-buster, deploy script
├── server/                 # Reference Cloudflare Worker for zero-knowledge E2EE sync
├── src/
│   ├── components/         # Desktop UI modals, cards, list/grid views, filter bar, navbar
│   │   ├── canvas/         # Interactive Franchise Canvas (React Flow nodes & edge editors)
│   │   └── mobile/         # Mobile PWA header, bottom nav, carousel, upcoming & bottom sheets
│   ├── db/                 # Dexie IndexedDB schema, CRUD, auto-status, backups, healing
│   ├── hooks/              # Live countdown ticker hook
│   ├── responsive-ui/      # Living sky atmosphere, weather pill, ambient banner & settings
│   ├── services/           # Multi-provider media API, local export service
│   │   └── cloudSync/      # AES-GCM crypto, vault adapters, merger, QR & pairing scanner
│   ├── styles/             # Dual-mode theme presets, color helpers, genre tinting
│   ├── types/              # TypeScript interfaces for media, APIs, backups, canvas, sync, themes
│   └── utils/              # Timezone air-date math, runtime/audio duration, ratings, regions, sharing
├── tests/                  # 4-tier E2E & unit test suite (Tier 1–4)
├── design.md               # Apple-inspired glassmorphic design tokens & preset reference
├── index.dev.html          # Vite dev/build HTML entry point
└── vite.config.js          # Vite + Tailwind v4 + SingleFile + local export middleware config
```

---

## Available Scripts & Testing

| Script | Command | Description |
| :--- | :--- | :--- |
| `dev` | `npm run dev` | Start the Vite development server |
| `build` | `npm run build` | Typecheck, generate PWA icons, build single-file bundle, and cache-bust `sw.js` |
| `preview` | `npm run preview` | Preview the built output locally with Vite |
| `typecheck` | `npm run typecheck` | Run TypeScript type checking (`tsc --noEmit`) |
| `lint` | `npm run lint` | Lint the codebase with Oxlint |
| `test` | `npm test` | Run the 44-suite, 4-tier test suite (`tests/run-all.js`) |
| `icons:pwa` | `npm run icons:pwa` | Regenerate PWA PNG icons in `public/icons/` |
| `cache:bust` | `npm run cache:bust` | Update the `CACHE_NAME` hash in `sw.js` |
| `deploy:herenow` | `npm run deploy:herenow` | Build and publish static PWA assets to `here.now` |

### Test Suite Architecture

`npm test` runs [`tests/run-all.js`](./tests/run-all.js) sequentially via Node's built-in `node:test` runner and `fake-indexeddb` across 44 suites in four tiers:
- **Tier 1 (Features)**: CRUD, provider search, episode sync, bulk strike-off, caught-up status, timezone countdowns, 3-tier backups, themes, Responsive UI Mode, deduplication, franchise canvas, books/audiobooks, pinned cards, E2EE sync & QR pairing, mobile PWA UI, and runtime/certification calculations.
- **Tier 2 (Boundary & Corner Cases)**: Empty/edge items, strike-off boundaries, corrupt backup parsing, and provider network edge cases.
- **Tier 3 (Cross-Feature Interactions)**: End-to-end search-to-backup workflows and cross-season strike-offs.
- **Tier 4 (Real-World Workloads)**: Realistic backup imports and standalone bundle verification.

---

## Privacy & Security

- **Local-First by Design**: Your library, watch history, lists, and franchise canvases live in your browser's IndexedDB.
- **No Accounts or Telemetry**: BingeLog sends zero analytics and requires no sign-up.
- **Local Key Storage**: Optional API keys (TMDB, Google Books) are stored only on your device and sent directly to the respective provider APIs when searching or syncing metadata.
- **Zero-Knowledge Sync**: When E2EE Cloud Sync is enabled, payloads are encrypted with AES-256-GCM in browser memory before upload; sync backends only ever store ciphertext envelopes.
