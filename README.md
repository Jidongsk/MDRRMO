# MDRRMO Assistance

Disaster assistance request portal for the MDRRMO: residents submit requests,
personnel triage and dispatch response units, agencies respond from their inbox,
and department heads see read-only analytics.

Node.js + Express + EJS, Supabase Postgres for data, Supabase Storage for photos.

## Supabase setup

1. Create a project at [supabase.com](https://supabase.com) (Singapore region for
   low latency from the Philippines).
2. **Database > Connection string > Session pooler.** Copy the URI that looks like
   `postgresql://postgres.<ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres`.
   Use the pooler, not the direct connection: direct Supabase connections are
   IPv6-only and most hosts cannot reach them.
3. **Storage > New bucket**, name it `reports`, tick **Public**. Photos are served
   from this bucket.
4. **Project Settings > API.** Copy the project URL and the `service_role` key.
   The service role key is a server secret; never put it in client-side code.

Tables, indexes and demo accounts are created on the first boot. No SQL to run.

## .env

Copy `.env.example` to `.env` and fill in `DATABASE_URL`, `SUPABASE_URL`,
`SUPABASE_SERVICE_ROLE_KEY`, and a random `SESSION_SECRET`.

## Run

```powershell
npm install
npm run migrate      # only once: copies data/reports.db into Supabase
npm start            # http://localhost:3000
npm test
```

`npm run migrate` is safe to re-run; rows that already exist are skipped. Local
photo files under `public/uploads/` are not copied.

## Deploy on Vercel

Push the repo, then import it at [vercel.com/new](https://vercel.com/new) and pick the
repository. No build settings are needed: `vercel.json` sends every request to
`api/index.js`, which exports the Express app as a serverless function.

Add these Environment Variables in **Project Settings > Environment Variables**:

| Name | Value |
|---|---|
| `SESSION_SECRET` | any long random string |
| `DATABASE_URL` | the Supabase session-pooler URI |
| `SUPABASE_URL` | `https://<ref>.supabase.co` |
| `SUPABASE_SERVICE_ROLE_KEY` | the `service_role` key |
| `SUPABASE_BUCKET` | `reports` |

The tables and demo accounts are created on the first request. The free Hobby plan
is fine for a capstone demo; Supabase free projects pause after 7 days with no
activity and must be resumed from the dashboard.

## Demo accounts

| Role | Username | Password |
|---|---|---|
| Super admin | `admin` | `MDRRMOADMIN123` |
| MDRRMO personnel | `staff` | `staff12345` |
| Department head | `head` | `head123` |
| BFP responder | `bfp` | `BFP1234567` |
| PNP responder | `pnp` | `PNP1234567` |
| MARINE responder | `marine` | `MARINE12345` |

`npm run reset-admin -- head` restores one account to the password above.
