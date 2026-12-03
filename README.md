# KUATEST MEGA TAMA Document Generator

A document generator for quotations, invoices, and receipts using Supabase Auth and Postgres.

## Run locally

```bash
npm install
npm run dev
```

## Deploy to Vercel

Import this repository into Vercel and set **Root Directory** to `.`. Use `npm run build`; Vercel publishes `dist` and provides the PDF rendering function in `api/render-pdf.js`.

## Supabase setup

1. Create a Supabase project and run supabase/schema.sql in SQL Editor.
2. Create a company row, then create two users under Authentication > Users. Public sign-up is disabled.
3. Add one profiles row per Auth user with the same company_id; assign admin and director.
4. Copy .env.example to .env.local, set the Supabase project URL and publishable key, and add both values to Vercel Environment Variables before redeploy. Do not expose a secret/service-role key in browser code.
5. Export a JSON backup from the old local app. Sign into the new app as director and use Impor once to migrate old documents and company settings.

RLS policies enforce company isolation. Admins can create and edit, but cannot delete. Directors can delete, import, manage company identity, and access the recap report.

## Data

Documents are stored in Supabase and shared across signed-in devices. Directors can download JSON backups.

## PDF output

Quotation, invoice, and receipt PDFs are rendered through Chromium with A4 pages and 15 mm margins. Local development uses installed Google Chrome; set `PUPPETEER_EXECUTABLE_PATH` to choose another browser. Company logo and identity fields can be changed in the settings.

## Supabase image assets and egress audit

Product photos, the company logo, and the signature stamp are stored in the private `company-assets` Storage bucket. Document JSON stores only Storage references. Before deploying code that uploads assets, run `supabase/migrations/20261203_private_company_assets.sql` in the target project's SQL Editor. Keep `20261203_lightweight_document_sync.sql` applied as well; document lists and Realtime use its image-free summaries and small change broadcasts.

Create an ignored `.env.migration.local` in `vercel-deploy` with `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_MIGRATION_EMAIL`, `SUPABASE_MIGRATION_PASSWORD`, and `SUPABASE_COMPANY_ID`. Use the new Supabase project URL/key and the director account; never commit or share this file. The prepared CSV files belong in the sibling `supabase-import-ready` directory. If the dashboard CSV import did not insert rows, run `node import-legacy-csv.mjs` from this directory after applying the Storage migration. It imports records sequentially, stores data-URL images in Storage first, and upserts the JSON payloads with Storage references. It is safe to rerun and never deletes records. If rows were already imported with base64 images, run `node migrate-legacy-assets.mjs` instead to move those images out of JSONB.

To inspect live Supabase traffic, append `?supabaseAudit=1` to the app URL and filter DevTools Console for `[Supabase audit]`. It logs named query call counts, row counts, estimated JSON bytes, and measured response sizes for Supabase HTTP requests. The audit is off by default.
