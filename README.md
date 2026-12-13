# Maharani Finance dashboard

A read-only phone app that shows money in, money out and who owes whom for Maharani Dairy Farm, Shri Lalita Store and Mirai Collection Centre. Figures come live from Supabase through `get_dashboard()`. The app cannot change any data; entries are still made in chat.

## Files
- `public/`: the app itself (plain HTML and JavaScript, no build step). Only this folder is put online.
- `wrangler.jsonc`: tells Cloudflare to serve the `public` folder
- `config.js`: Supabase address and publishable key (safe to be public; only signed-in emails on the viewer list get figures)
- `manifest.webmanifest`, `sw.js`, `icons/`: let Android install it like an app
- `database/dashboard-read-only.sql`: the read-only function and viewer list

## Put it online (Cloudflare, free)
Live at https://maharanifinance.anshul477.workers.dev (Cloudflare Workers, deploys on every push to `main`).

To set it up again:
1. Sign up at dash.cloudflare.com, open **Workers & Pages**, choose **Create**, then **Pages**, then **Connect to Git**.
2. Pick this repository. Framework preset: **None**. Build command: leave empty. Build output directory: `/`.
3. Press **Save and Deploy**. You get an address like `https://maharanifinance.pages.dev`.

## Let sign-in come back to the app (Supabase)
Supabase dashboard, **Authentication**, **URL Configuration**:
- Site URL: your Cloudflare address
- Redirect URLs: add the same address

## Install on Android
Open the address in Chrome, sign in with the emailed link, then tap the ⋮ menu and **Install app** (or **Add to Home screen**).

## Try it without signing in
Put a `sample.json` (the output of `get_dashboard()`) in `public/` and open `/?demo`. Keep real figures out of the repository.
