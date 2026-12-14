# **PocketDex** - _Development_

Internal notes for building, deploying, and configuring [PocketDex](https://pocketdex.zain.build/).

## Prerequisites

- Node.js 24 (matches the GitHub Pages workflow)
- npm

## Getting Started

1.  **Install Dependencies**

    ```
    npm install
    ```

2.  **Synchronize Assets + Card Data**

    Card details and images come from Limitless, rarity and pack data from `pokemon-tcg-pocket-database`, and pack images from Bulbagarden Archives. See [docs/ASSET_SOURCES.md](docs/ASSET_SOURCES.md) for the full source list. Use these commands:

    ```
    npm run assets
    npm run assets
    npm run assets-dry
    npm run assets-data
    npm run assets-images
    npm run assets-check
    npm run assets-test
    ```

    Generated: `assets/data/index.json`, `assets/data/sets/{SET_ID}.json`, `assets/data/booster-packs.json`, source details at `assets/data/source-manifest.json`, card images under `assets/cards/`, and set logos/pack images under `assets/sets/`.

    `npm run assets-dry` downloads and checks source data without writing generated files. `npm run assets-check` checks the files already saved in the repository without using the network. For less common options such as selected-set updates, run `node scripts/download-assets.mjs --help`.

3.  **Start Development Server**

    Runs the app at `http://localhost:3000`.

    ```
    npm run dev
    ```

## Deployment

The site is automatically rebuilt and deployed when changes are pushed to [`main`](https://github.com/zmm2025/pocketdex/tree/main).

### GitHub Pages

This repo includes a GitHub Actions workflow that builds the app and deploys the `dist` folder to GitHub Pages on every push to [`main`](https://github.com/zmm2025/pocketdex/tree/main). In GitHub settings, set Pages to deploy from **GitHub Actions**.

### Custom domain

The site is built for **[pocketdex.zain.build](https://pocketdex.zain.build/)**. Use a **CNAME** for `pocketdex` in DNS settings—do **not** use URL Redirect or Domain Forwarding for that host.

| Type      | Host        | Value                                 |
|-----------|-------------|---------------------------------------|
| **CNAME** | `pocketdex` | `zmm2025.github.io.` *(trailing dot)* |

**GitHub**: Repo → **Settings** → **Pages** → **Custom domain** = `pocketdex.zain.build`. Enable **Enforce HTTPS** when offered.

## Cloud sync (Clerk + Supabase Edge Function)

Sign-in and collection sync use [Clerk](https://clerk.com/) for authentication. Collection data is stored in [Supabase](https://supabase.com/) and accessed via an Edge Function that verifies Clerk's JWT (so Supabase never needs to validate Clerk tokens).

1. **Deploy the Edge Function**:

   ```
   npx supabase functions deploy collection
   ```

2. **Set Clerk verification** in Supabase Edge Function secrets (Dashboard → **Project Settings** → **Edge Functions** → **Secrets**):

   - Add `CLERK_ALLOWED_ISSUERS` = a comma-separated list of Clerk **issuer** URLs (no path):
    `https://clerk.pocketdex.zain.build,https://sweet-fowl-52.clerk.accounts.dev`
   - The function derives the JWKS URL from the JWT's `iss` claim, so both dev and prod tokens work with one config (no switching secrets).
   - Find issuer URLs in Clerk Dashboard → **Configure** → **Domains** (Frontend API domain):
     - **Production:** e.g. `https://clerk.<full-domain>`
     - **Development:** e.g. `https://<dev-slug>.clerk.accounts.dev`

After deploying and setting `CLERK_ALLOWED_ISSUERS`, sign in and collection load/save will go through the Edge Function.

## Testing demo mode

Demo mode is available while signed out and stores collection data in `localStorage` under `pocketdex_guest_collection`. To smoke-test it, change a card count while signed out, refresh, and confirm the count and Statistics persist.

With Clerk configured, signing in with demo data should offer three choices:

- **Merge into account:** Keep the higher count for each card, save the result to the account, and clear demo data.
- **Use cloud only:** Discard demo data and load the account collection.
- **Cancel:** Sign out and keep the demo data on the device.
