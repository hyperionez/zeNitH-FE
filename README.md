# zeNitH-FE

[![ci](https://github.com/hyperionez/zeNitH-FE/actions/workflows/ci.yml/badge.svg)](https://github.com/hyperionez/zeNitH-FE/actions/workflows/ci.yml)
![Tauri v2](https://img.shields.io/badge/tauri-v2-24C8DB)
![React 19](https://img.shields.io/badge/react-19-61DAFB)
![License: MIT](https://img.shields.io/badge/license-MIT-blue)

The desktop app for **zeNitH**, a crypto portfolio ledger whose history can be proven to have never been altered.

zeNitH runs locally on your machine. It records every transaction as an append-only event, recomputes the portfolio from the full history, verifies the ledger's hash chain, anchors batches on HyperEVM testnet, and provides risk analytics, forecasts, exchange reconciliation, and an assistant that answers from your own data. All bookkeeping and math happen in Rust; the React interface only displays the results.

> Windows installers are **unsigned**, so SmartScreen is expected to warn. Anchoring uses a **testnet**. Read [Limits](#limits) before relying on it.

## Contents

- [Demo and screenshots](#demo-and-screenshots)
- [Features](#features)
- [Tech stack](#tech-stack)
- [Getting started](#getting-started)
- [Project structure](#project-structure)
- [Architecture rules](#architecture-rules)
- [Development scripts](#development-scripts)
- [Working across repositories](#working-across-repositories)
- [Testing and CI](#testing-and-ci)
- [Download and verify a release](#download-and-verify-a-release)
- [Verify a ledger record](#verify-a-ledger-record)
- [Privacy](#privacy)
- [Limits](#limits)
- [Roadmap](#roadmap)
- [Related repositories](#related-repositories)
- [License](#license)

## Demo and screenshots

Demo mode shows the app with a synthetic dataset in a separate database, so nothing real is needed or touched.

1. Create the demo database once: `psql -f infra/demo.sql postgres` from `zeNitH-BE`, in an interactive terminal.
2. Start the app and enter the database connection in Settings.
3. In Settings, turn on Demo mode and enter the demo role password. The app migrates and fills the demo database, and shows a DEMO badge.

| Screenshot | Shows |
|---|---|
| _Screenshot 1 pending_ | Overview in demo mode |
| _Screenshot 2 pending_ | Risk page |
| _Screenshot 3 pending_ | Verification page |

## Features

### Overview
- Cash, contributed capital, realized and unrealized PnL, and open positions with average cost.
- Allocation donut versus target weights, drift, and a rebalance suggestion.
- Ledger integrity card: event count, chain head, and the latest verification result.
- Data quality card for missing prices, plus market attention and insight cards.
- Performance chart that marks partial days, names the assets that caused them (no price, or a price carried from an earlier day), and offers a way to fix each one.

### Events
- Event list with filters kept in the URL; reversed events are shown struck through.
- Event detail page (`/events/:seq`) with its leaf and chain hashes.
- Record form with a live preview of the effect on cash and positions before saving.
- Reversal flow with a mandatory note. Nothing is ever edited or deleted.

### Assets
- Asset list and detail page (`/assets/:symbol`) with the price history, BUY and SELL markers, and the average-cost line.
- Hourly prices aggregated on the backend into 1H, 4H, 1D, and 1W intervals.

### Risk
- **Forward risk:** current weights applied to each asset's price history, with volatility, drawdown, Sharpe, Sortino, VaR, CVaR, beta, correlations, risk contributions, concentration, and stress tests.
- **Historical performance:** time-weighted return of the real portfolio, allocation history, and drift over time.
- **Forecasts:** today's volatility, VaR 95% and 99%, and Expected Shortfall per asset and for the portfolio, with the model used for each asset (including Chronos-3 Tiny where it was selected), whether the forecast was anchored in time, and a track record.
- **Risk attribution:** marginal and component contributions and the effective number of bets.
- **Market regime and anomalies:** a regime panel, market anomaly alerts, and unusual transactions that can be marked as confirmed.
- Values that cannot be computed are shown as "undefined" together with the reason.

### Reconciliation
- Read-only Bybit connection that syncs fills and balance snapshots.
- Statement CSV import as a second source.
- Side-by-side view of differences between the exchange and the ledger, with resolutions saved per difference.

### Proposals
- Corrections suggested by reconciliation or the assistant appear as proposal batches.
- CSV files and screenshots can be imported as proposal drafts.
- Each batch is reviewed, edited if needed, and approved or rejected before anything reaches the ledger.

### Assistant
- Chat about your portfolio. Answers are built from read-only tools (summary, positions, events, risk report, rebalance simulation, reconciliation diff, and search over your own notes) and cite their sources.
- The assistant never does arithmetic and cannot write to the ledger; it can only create proposals.
- Usage panel with per-call token and cost telemetry.

### Verification
- Verify the local hash chain, list anchored batches, anchor now, and check a single event against the chain.
- Export a proof package for one event.
- A visible alarm when verification finds that the ledger no longer matches.

### News
- Headlines from HTTPS RSS feeds.

### Settings
- Database connection, with the password kept in the Windows Credential Manager.
- Target allocation, benchmark, and risk-free rate.
- Encrypted backups: folder, passphrase, and automatic daily backups on startup.
- Exchange API keys, AI provider and model, billing tier, MCP access, and anchoring (RPC, contract, and signer file).
- Demo mode with a synthetic dataset, and light and dark themes.

### Everywhere
- Header with database status, a DEMO badge, and a "hide numbers" switch (Ctrl+H) for screen sharing.
- English and Indonesian interface, light and dark themes, and a command palette.
- Every route has its own error boundary, so one failing page never blanks the whole app.

## Tech stack

| Layer | Technology |
|---|---|
| Shell | Tauri v2 |
| UI | React 19, TypeScript, Vite, Tailwind CSS v4, shadcn/ui |
| Routing and data | TanStack Router (file-based), TanStack Query |
| Charts | Recharts |
| IPC types | tauri-specta, generated from Rust signatures |
| Backend | Rust crates from [`zeNitH-BE`](https://github.com/hyperionez/zeNitH-BE), pinned by git tag |
| Tests | Vitest and Testing Library; `cargo test` for `src-tauri` |

## Getting started

### Prerequisites
- Rust (version pinned in `rust-toolchain.toml`)
- Node.js 22
- [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for your operating system
- A running PostgreSQL from `zeNitH-BE/infra` (or use demo mode)

### Run the app

```sh
cd apps/desktop
npm install
npm run tauri dev
```

`src/bindings.ts` is regenerated on every debug run and every `cargo test`.

## Project structure

```
apps/desktop/
  src/
    app/              composition: router, query client, error and not-found cards, api.ts
    routes/           file-based routes: landing, summary, events, assets, risk, reconcile, proposals, assistant, news, verify, settings
    features/<name>/  pages and components per feature, plus api.ts when the feature calls Rust
    components/ui/    shadcn primitives
    lib/              pure utilities
    bindings.ts       generated IPC types (do not edit)
    routeTree.gen.ts  generated route tree (committed)
  src-tauri/
    src/              thin composition root: assembles zeNitH-BE crates and registers commands
  tests/              Vitest + Testing Library
apps/verify-web/      static page that checks a proof package against the contract
```

Files in `routes/` only connect a URL to a feature page; the UI lives in `features/`.

## Architecture rules

1. Components never call `commands.*` directly. All IPC goes through an `api.ts`, and ESLint rejects imports of `bindings` from anywhere else.
2. Features do not import each other.
3. No money arithmetic in TypeScript. Decimals arrive from Rust as strings and are only formatted for display.
4. `src-tauri` stays thin. Business logic belongs in `zeNitH-BE`.

## Development scripts

Run from `apps/desktop`:

| Script | Description |
|---|---|
| `npm run tauri dev` | run the app |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | ESLint |
| `npm run format` / `format:check` | Prettier |
| `npm test` | Vitest |
| `npm run build` | typecheck and production build |

## Working across repositories

Backend crates come from `zeNitH-BE` by tag. To build against a local clone next to this repository, create an uncommitted `.cargo/config.toml` at the repository root:

```toml
[net]
git-fetch-with-cli = true

[patch."https://github.com/hyperionez/zeNitH-BE"]
ledger-core = { path = "../zeNitH-BE/crates/ledger-core" }
ledger-app = { path = "../zeNitH-BE/crates/ledger-app" }
adapter-postgres = { path = "../zeNitH-BE/crates/adapter-postgres" }
analytics = { path = "../zeNitH-BE/crates/analytics" }
```

## Testing and CI

GitHub Actions runs typecheck, lint, format check, tests, and the frontend build of the desktop app; checks that the committed `routeTree.gen.ts` is up to date; runs `cargo fmt`, `clippy`, tests, `cargo deny`, and `cargo audit` for `src-tauri`; and scans for secrets with Gitleaks. `apps/verify-web` has its own scripts and is not part of CI yet. Security and abuse cases live in dedicated `*.security.test.tsx` files.

## Download and verify a release

Releases are created as drafts by the `release` workflow and published by hand. Each one contains `zeNitH_<version>_x64-setup.exe` and `SHA256SUMS.txt`. There is no auto-updater: upgrade by installing the newer version.

```powershell
Get-FileHash .\zeNitH_<version>_x64-setup.exe -Algorithm SHA256
Get-Content .\SHA256SUMS.txt
gh attestation verify .\zeNitH_<version>_x64-setup.exe --repo hyperionez/zeNitH-FE
```

The hash must match the line for the installer. The attestation shows that the file was built by this repository's workflow from the tagged commit. It is not a code signature, so Windows SmartScreen still warns about an unknown publisher.

## Verify a ledger record

1. In the app, open an event and export its proof package (a JSON file).
2. Run the verification page locally: `cd apps/verify-web && npm install && npm run dev`.
3. Load the file and choose Verify. The page recomputes the leaf and the Merkle root in the browser and compares the root with the one stored in the contract, using read-only RPC calls.

The package reveals that one record, including its contents. Share it only with someone who may see it.

## Privacy

zeNitH is local-first. Portfolio data stays in your own PostgreSQL. Credentials are stored in the operating system's credential store. Data is sent to an AI provider only when you configure one: through the assistant's tools and the screenshot import. Anchoring publishes hashes and batch ranges, not record contents.

## Limits

- The installer is unsigned and only Windows x64 is built.
- Anchoring uses HyperEVM testnet, which can be reset. It demonstrates tamper evidence; it is not a permanent record.
- Records that have not been anchored yet are protected only by the local hash chain. Anchoring runs while the app is open.
- The ledger proves that records did not change, not that they were correct when entered.
- Forecasts are model estimates, not advice, and models fail in conditions they have not seen.

## Roadmap

- A research track on reinforcement learning with the ledger as the verifier (in progress, not part of a release).
- Read-only tracking of futures positions (planned).
- Code signing for the Windows installer.

## Related repositories

| Repository | Contents |
|---|---|
| [`zeNitH-BE`](https://github.com/hyperionez/zeNitH-BE) | Rust ledger, use cases, data contract, version compatibility matrix |
| [`zeNitH-ML`](https://github.com/hyperionez/zeNitH-ML) | Python oracle, RAG, risk forecasting, experiment results |
| [`zeNitH-CHAIN`](https://github.com/hyperionez/zeNitH-Chain) | `LedgerAnchor` contract |

## License

Released under the [MIT License](LICENSE).
