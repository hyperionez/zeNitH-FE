<!-- # zeNitH-FE

Aplikasi desktop untuk **zeNitH**, ledger portofolio crypto yang riwayatnya bisa dibuktikan tidak pernah diubah.

Tauri v2 + React + TypeScript. `src-tauri` hanya composition root yang tipis: merakit crate dari `zeNitH-BE` (dipin lewat git tag) dan mendaftarkan command. Tipe TypeScript untuk command di-generate dari signature Rust dengan tauri-specta ke `apps/desktop/src/bindings.ts`.

```
apps/desktop/
  src/            React: shell, komponen UI, folder per fitur
  src-tauri/      composition root + command
```

## Menjalankan

Butuh Rust (versi dipin di `rust-toolchain.toml`), Node 22, dan prasyarat Tauri untuk OS yang dipakai.

```
cd apps/desktop
npm install
npm run tauri dev
```

`bindings.ts` ditulis ulang setiap kali app jalan dalam mode debug dan setiap `cargo test`.

## Arsitektur

```
apps/desktop/src/
  app/              komposisi: router.tsx (createAppRouter, QueryClientProvider, kartu error dan not-found), api.ts
  routes/           route berbasis file: __root (sidebar + header + Outlet), index, summary, events, risk, settings
  features/<f>/     <F>Page.tsx, plus api.ts kalau fitur punya command
  components/ui/    primitive shadcn
  lib/              util murni (cn)
  bindings.ts       IPC hasil generate, jangan diedit
  routeTree.gen.ts  hasil generate plugin router, ikut di-commit
apps/desktop/tests/ Vitest + Testing Library
```

File di `routes/` hanya menghubungkan URL ke halaman fitur; UI-nya ada di `features/`. Path URL berbahasa Inggris (`/summary`, `/events`, `/risk`, `/settings`), label tetap berbahasa Indonesia.

Aturan:

1. Komponen tidak memanggil `commands.*` langsung. Semua IPC lewat `api.ts` (`src/app/api.ts` atau `src/features/<f>/api.ts`), dan ESLint menolak import `bindings` dari tempat lain.
2. Fitur tidak saling import. Import di dalam satu fitur memakai path relatif.
3. Tidak ada aritmetika uang di TypeScript. Desimal datang dari Rust sebagai string dan hanya diformat untuk ditampilkan.
4. Tiap route punya error boundary sendiri, jadi satu halaman yang gagal tidak mengosongkan seluruh app.

Script utama (dari `apps/desktop`):

```
npm run tauri dev      jalankan app
npm run typecheck      tsc --noEmit
npm run lint           ESLint
npm run format         Prettier (tulis); format:check untuk cek saja
npm test               Vitest
npm run build          typecheck + vite build
```

## Pengembangan lintas repo

Crate backend diambil dari repo privat `zeNitH-BE` dengan tag. Untuk memakai salinan lokal yang di-clone berdampingan, buat `.cargo/config.toml` (tidak di-commit) di root repo ini:

```toml
[net]
git-fetch-with-cli = true

[patch."https://github.com/hyperionez/zeNitH-BE"]
ledger-app = { path = "../zeNitH-BE/crates/ledger-app" }
adapter-postgres = { path = "../zeNitH-BE/crates/adapter-postgres" }
analytics = { path = "../zeNitH-BE/crates/analytics" }
```

## CI

GitHub Actions: typecheck, lint, cek format, test, dan build frontend, lalu memastikan `routeTree.gen.ts` yang di-commit tidak basi; `cargo fmt`, `clippy`, dan test untuk `src-tauri`; Gitleaks. Secret `BE_DEPLOY_KEY` (SSH deploy key, read-only di `zeNitH-BE`) dipakai untuk mengambil crate backend. -->
