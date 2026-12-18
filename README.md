# Pulsekit

Multi-Platform Creator Analytics and Trend-Based Content Recommendation System using React, Vite, TypeScript, Express, and PostgreSQL (or embedded PGlite).

## Prerequisites

- Node.js 24+
- pnpm 11+ (or Corepack)
- PostgreSQL 15+ (optional; leave `DATABASE_URL` unset to use embedded PGlite under `.data`)

## Setup on a clean machine

1. **Install dependencies**

   ```sh
   pnpm install --frozen-lockfile
   ```

2. **Configure environment**

   ```sh
   cp .env.example .env
   ```

   - **Database**: Create an empty PostgreSQL database and set `DATABASE_URL` in `.env`, or leave it commented out to use embedded PGlite in `DATA_DIR` (`.data`).
   - **Real YouTube / Instagram OAuth (optional)**: Generate a 32-byte hex `TOKEN_KEY`:
     ```sh
     node -p "require('node:crypto').randomBytes(32).toString('hex')"
     ```
     - For **YouTube**: Enable YouTube Data API v3 and YouTube Analytics API in Google Cloud, configure OAuth consent, add redirect URI `http://127.0.0.1:4173/oauth/YouTube/callback`, and set `GOOGLE_ID` and `GOOGLE_SECRET`.
     - For **Instagram**: Configure Instagram API with Instagram Login in Meta Developers, use an `https://` `APP_ORIGIN`, register `<APP_ORIGIN>/oauth/Instagram/callback`, and set `META_ID` and `META_SECRET`.

3. **Run database migrations**

   ```sh
   pnpm migrate
   ```

4. **Seed the demo account (optional)**

   ```sh
   pnpm seed
   ```

5. **Run the application**

   Development (Express API + Vite middleware):

   ```sh
   pnpm dev
   ```

   Production build and server:

   ```sh
   pnpm build
   pnpm start
   ```

   Open `http://127.0.0.1:4173`. Sign up, log in, or click **Try demo account**.

## Loading Your Real Analytics

On any signed-up account, you can load your own analytics in three ways:
1. **OAuth Sync (`Connections`)**: Connect YouTube or Instagram once `.env` credentials are configured, sync posts/analytics into PostgreSQL, import regional YouTube popular videos, or disconnect to remove imported OAuth data.
2. **CSV Import (`Dashboard -> Import CSV`)**: Upload a YouTube Studio Table CSV export or generic Instagram/creator CSV export directly into your account.
3. **Manual Post Entry (`Dashboard -> Add post`)**: Log individual posts and metrics manually (blank metrics are stored as SQL `NULL` and shown as `unavailable`).

## Verification

Run the automated test suite and production build:

```sh
pnpm test
pnpm build
```
