# ABSEARCH Cloud Library — prototype

Branch: `dev/w010-library-integration`. Local protected server integration; no production deployment or real cartridges published.

## What is here

- `../index.html` adds the **Библиотека** tab. It hosts `cloud-library/index.html` in a same-origin iframe. A verified `File` is passed to the existing `load([file])` path, so the existing LABPACK parser/import and search index remain the implementation of record. Manual import is unchanged.
- The mobile library (`?mode=text`) exposes only TEXT and imports it through the existing offline parser. The desktop library exposes all variants. The UI supports name/ID search, film/series/program filters, series season and episode grouping, TEXT/AUDIO/FULL choices, one-use invitation exchange, a 30-day HttpOnly cookie, IndexedDB cache keyed by material ID/type/variant, concurrent downloads, cancellation, retry and SHA-256/size checks.
- `server.mjs` is a protected API prototype. It serves a catalog and verifies object size and SHA-256 on every download. CORS is restricted to `ALLOWED_ORIGIN`; admin operations require a server-side `ADMIN_TOKEN`. The protected server uses a separate local data root, a durable SQLite auth database and bounded streaming downloads. It serves only the two named frontend HTML files, not the storage directory.
- `publish.mjs` validates LABPACK ZIP32 structure, allowed paths, CRCs, manifest schema, media SHA-256, metadata and duplicates before writing to a local staging library. LABPACK 0.1.0 does not contain a catalogue material ID; the association must come from a trusted local production receipt/metadata input. Do not infer identity from a filename.
- `make-demo.mjs` creates synthetic LABPACK fixtures and a sample catalog in `demo-data/`.

## Local protected smoke test (Node 22.13+)

The application is served on the same origin as the API. No additional static server is needed. The protected data directory must be outside the web source tree. It contains `catalog.json`, `objects/`, and `auth.sqlite` (plus its SQLite sidecars); back up this data separately from the code. Never publish it in Git or serve it as static files.

```sh
node make-demo.mjs /tmp/absearch-synthetic
SESSION_SECRET='<distinct-random-secret-at-least-32-chars>' ADMIN_TOKEN='<another-random-secret-at-least-32-chars>' COOKIE_SECURE=0 ALLOWED_ORIGIN='http://localhost:8787' LIBRARY_DATA=/tmp/absearch-synthetic node server.mjs
```

Open `http://localhost:8787/`. In production, keep Node bound to loopback and use the approved HTTPS endpoint on the same origin, with `ALLOWED_ORIGIN` set exactly to that HTTPS origin. Do not expose port 8787 or use DEMO_MODE for real data. Generate secrets locally and store them outside the repository. Create a separate one-use invitation for each approved device, using the existing admin API from an authorized operator context. Invites expire in 7 days; sessions in 30 days. Both survive restart. The server requires the matching Origin header on browser session mutations.

Proposed HOME-PC storage: `D:\LAB\ABSEARCH-Library`. This is a proposed configuration, not evidence that the directory or service exists. The server must read it through LIBRARY_DATA; when moving to an independent host, migrate the catalog, immutable objects, and a consistent SQLite backup plus securely managed secrets. A HOME-PC server is unavailable when HOME-PC is off.

## Publisher

```sh
PUBLISH_RECEIPT_SECRET='local-test-secret-at-least-32-chars' node publish.mjs /path/to/synthetic.labpack /path/to/receipt.json /path/to/staging-library
```

The signed JSON receipt has `material_id`, `type` (`film|series|program`), `variant` (`TEXT|AUDIO|FULL`), `version` (semver), `pack_sha256`, and an HMAC-SHA256 `signature` over the canonical JSON object excluding `signature`. The publisher checks the receipt signature, LABPACK schema, embedded media sizes/hashes, and whole-pack digest before an atomic staging write. The HMAC secret stays only on the trusted HOME-PC producer/publisher. This prototype does not read from HOME-PC or upload to B2; a future Bridge adapter must deliver the signed receipt and completed LABPACK only. No production material should be passed to this prototype publisher.

## Tests

```sh
npm test
```

Tests cover valid and damaged synthetic ZIPs, CRC rejection, staging integrity, deduplication and catalogue type conflicts. The local API was also exercised manually for unauthenticated denial, invite exchange, catalog search, download integrity and session revocation.

## Security and gaps before GO

- Invitations and sessions now use SQLite transactions and HMAC-SHA256 token digests; restart persistence, expiry, one-use redemption and revocation were tested locally. A simple server-wide exchange rate limit is included; independent security review, audit logging, operator identity and production rate limiting remain pending.
- Admin bearer token needs an operator-only control plane and rotation. No admin UI or real identity binding is included; revocation currently uses the `session_id` returned at exchange.
- Local storage is an adapter seam, not Backblaze B2. Before production, add a private B2 bucket, server-side credentials, least-privilege app key, short-lived signed downloads (or authenticated proxy), object lifecycle and recovery. No B2 key or signed URL is put in client code by this prototype.
- There is no real HOME-PC transport job yet. Integrate with LAB-Bridge only after a bounded publishing operation and receipt schema are agreed; do not send media through GitHub.
- Before beta: confirm production HTTPS routing and trusted host, independent browser acceptance, user identity, operational audit logging, secret rotation, SQLite backups/recovery and bounded concurrent downloads under load. This branch is not deployed.
- No real cartridges were published. The test data is synthetic.

## Cost estimate (US list prices, USD)

Assumption: each of 10 editors downloads the whole 1,000-item library once monthly; one stored object per material; decimal GB/TB; no CDN/API compute. Real costs depend on TEXT/AUDIO/FULL mix, pack size, region, taxes and request pattern.

| Average pack | Stored | B2 storage | B2 direct traffic / overage | B2 total | Cloudflare R2 Standard storage* |
|---:|---:|---:|---:|---:|---:|
| 100 MB | 100 GB | about $0.63/mo | 1 TB, first 300 GB free, 700 GB × $0.01 = $7 | about $7.63/mo | about $1.35/mo |
| 500 MB | 500 GB | about $3.41/mo | 5 TB, first 1.5 TB free, 3.5 TB × $0.01 = $35 | about $38.41/mo | about $7.35/mo |
| 1 GB | 1 TB | about $6.88/mo | 10 TB, first 3 TB free, 7 TB × $0.01 = $70 | about $76.88/mo | about $14.85/mo |

Backblaze lists $6.95/TB-month, first 10 GB free and free egress up to 3× average monthly stored data; direct egress above that is $0.01/GB. R2 lists $0.015/GB-month Standard storage, 10 GB-month free and no Internet egress charge. At this scale request charges are likely below storage/traffic and under the listed R2 free request quota; verify against actual request counts. AWS S3 is a valid alternative, but storage and Internet-transfer prices vary by region; use its official calculator after choosing a region.

\*R2 figures subtract the 10 GB-month free allowance. Taxes, currency conversion, API/compute, CDN, backup copies and traffic outside listed terms are excluded. Routing B2 downloads via an eligible CDN changes its egress terms and may add CDN charges.
