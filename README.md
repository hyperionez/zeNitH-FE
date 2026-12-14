# zeNitH-FE

[![ci](https://github.com/hyperionez/zeNitH-FE/actions/workflows/ci.yml/badge.svg)](https://github.com/hyperionez/zeNitH-FE/actions/workflows/ci.yml)
![Tauri v2](https://img.shields.io/badge/tauri-v2-24C8DB)
![React 19](https://img.shields.io/badge/react-19-61DAFB)
![License: MIT](https://img.shields.io/badge/license-MIT-blue)

The desktop app for **zeNitH**, a crypto portfolio ledger whose history can be proven to have never been altered.

zeNitH runs locally on your machine. It records every transaction as an append-only event, recomputes your portfolio from the full history, verifies the ledger's hash chain, and gives you risk analytics, exchange reconciliation, and an assistant that answers from your own data. All bookkeeping and math happen in Rust; the React interface only displays the results.

## Contents

- [Features](#features)
- [Tech stack](#tech-stack)
- [Getting started](#getting-started)
- [Project structure](#project-structure)
- [Architecture rules](#architecture-rules)
- [Development scripts](#development-scripts)
- [Working across repositories](#working-across-repositories)
- [Testing and CI](#testing-and-ci)
- [Privacy](#privacy)
- [Roadmap](#roadmap)
- [License](#license)

## Features

### Summary
- Cash, contributed capital, realized and unrealized PnL, and open positions with average cost.
- Allocation donut versus target weights, drift, and a rebalance suggestion.
- Ledger integrity card: event count, chain head, and the latest verification result.
- Data quality card for missing prices, plus market attention and insight cards.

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
- Values that cannot be computed are shown as "undefined" together with the reason.

### Reconciliation
- Read-only Bybit connection that syncs fills and balance snapshots.
- Side-by-side view of differences between the exchange and the ledger, with resolutions saved per difference.

### Proposals
- Corrections suggested by reconciliation or the assistant appear as proposal batches.
- Each batch is reviewed and approved or rejected before anything reaches the ledger.

### Assistant
- Chat about your portfolio. Answers are built from read-only tools (summary, positions, events, risk report, rebalance simulation, reconciliation diff, and search over your own notes) and cite their sources.
- The assistant never does arithmetic and cannot write to the ledger; it can only create proposals.
- Usage panel with per-call token and cost telemetry.

### News
- Headlines from HTTPS RSS feeds.

### Settings
- Database connection, with the password kept in the Windows Credential Manager.
- Target allocation, benchmark, and risk-free rate.
- Encrypted backups: folder, passphrase, and automatic daily backups on startup.
- Exchange API keys, AI provider and model, billing tier, and MCP access.
- Demo mode with a synthetic dataset, and light and dark themes.

### Everywhere
- Header with database status, a DEMO badge, and a "hide numbers" switch for screen sharing.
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
    routes/           file-based routes: summary, events, assets, risk, reconcile, proposals, assistant, news, settings
    features/<name>/  pages and components per feature, plus api.ts when the feature calls Rust
    components/ui/    shadcn primitives
    lib/              pure utilities
    bindings.ts       generated IPC types (do not edit)
    routeTree.gen.ts  generated route tree (committed)
  src-tauri/
    src/              thin composition root: assembles zeNitH-BE crates and registers commands
  tests/              Vitest + Testing Library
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

GitHub Actions runs typecheck, lint, format check, tests, and the frontend build; checks that the committed `routeTree.gen.ts` is up to date; runs `cargo fmt`, `clippy`, and tests for `src-tauri`; and scans for secrets with Gitleaks. Security and abuse cases live in dedicated `*.security.test.tsx` files.

## Privacy

zeNitH is local-first. Portfolio data stays in your own PostgreSQL. Credentials are stored in the operating system's credential store. Data is sent to an AI provider only when you configure one, and only through the assistant's read-only tools.

## Roadmap

- On-chain verification: anchor status per batch, proof export for a single event, and a static verification page (`apps/verify-web`) that checks a proof against the HyperEVM contract in the browser.
- Risk model forecasts from `zeNitH-ML` in the risk page.
- Windows installer published on GitHub Releases.

## License

Released under the [MIT License](LICENSE).
