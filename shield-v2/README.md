# BBB Scam Stop tier shield, v2 (TEST BUILD)

Status: build and test only. The existing live badge script in the repo root is not touched.
Nothing here is wired to a live site. TEST sponsors only (`SS-TEST..`).

## Embed

```html
<div id="bbb-scam-stop-shield" data-sponsor-id="SS-xxxxxx"></div>
<script src="https://bt-stew.github.io/il-scam-tracker/shield-v2/shield.js" async></script>
```

For several shields on one page use `data-bbb-scam-stop-shield` instead of the id. Optional: `data-theme="dark"`.

## Primary endpoint: Cloudflare Worker (added Dec 9)

The widget reads `https://bbb-scamstop-shield.x1marketing.workers.dev/status/SS-xxxxxx` first and falls back to the Pages
files below if the Worker errors, times out (3.5 s) or returns bad data. Write: `POST https://bbb-scamstop-shield.x1marketing.workers.dev/update`
with `Authorization: Bearer <SECRET>` and the same JSON body as `client_payload` below (flat, no wrapper). 200 = saved,
400 = bad input (nothing written), 401 = bad or missing secret. The Pages files are not mirrored from the Worker, so
they can drift; they are only a fallback.

## Status endpoint, Pages fallback (read only)

`GET https://bt-stew.github.io/il-scam-tracker/shield-v2/status/SS-xxxxxx.json`

This is a static file per sponsor on GitHub Pages (no Cloudflare access was available), so the id is part of the path,
not a `?id=` query. It returns only:

```json
{"status":"active","tier":"local-scout","display_name":"Business Name","domain":"example.com","paid_through":"2027-01-09"}
```

A 404 means unknown id. Sponsor ids are random, never an email or contact id. There is no index file that lists ids.

Statuses: `pending`, `active`, `past_due`, `inactive`, `canceled`, `expired`, `accredited`.
Tiers: `local-scout`, `local-guardian`, `local-sentinel`.

## Write method (webhook)

A CRM workflow sends one HTTPS request. The workflow `.github/workflows/shield-status-update.yml` validates the
payload and commits `shield-v2/status/<ID>.json`. GitHub Pages then publishes it.

```
POST https://api.github.com/repos/Bt-Stew/il-scam-tracker/dispatches
Accept: application/vnd.github+json
Authorization: Bearer <FINE_GRAINED_TOKEN>      (stored only in the CRM secret store)
X-GitHub-Api-Version: 2022-11-28
Content-Type: application/json

{"event_type":"shield_status_update",
 "client_payload":{"id":"SS-xxxxxx","status":"active","tier":"local-scout",
                   "display_name":"Business Name","domain":"example.com","paid_through":"2027-01-09"}}
```

Success is HTTP 204 with an empty body. Rules enforced by the workflow (bad input is rejected and nothing is written):

- `id` matches `SS-` plus 6 capital letters or digits.
- `status` is one of the list above. `tier` is required for `active` and `past_due`. `accredited` defaults to `local-scout`.
- `domain` is a bare hostname (no scheme, path or port) and is required for `active`, `past_due` and `accredited`.
- `paid_through` is `YYYY-MM-DD` or empty.
- `display_name` is 1 to 80 plain characters.

Token: a fine-grained personal access token limited to this one repository with "Contents: Read and write" only.
Never put it in a document, chat, page code or screenshot. Creating it is a step for the repository owner.

## Display rules

| Record | Shows |
| --- | --- |
| active, accredited | Tier shield, live green dot, "Verified active", links to `https://bbbscamstop.com/verify?id=<id>` |
| past_due, up to 7 days after paid_through | Same as active (grace period) |
| past_due beyond grace, inactive, canceled, expired | Gray "Membership inactive" |
| active or accredited with paid_through more than 7 days in the past (stale record) | Gray "Membership inactive" |
| page host is not the registered domain (or a subdomain of it) | Warning "Domain mismatch" |
| pending, unknown id, unknown status, endpoint down, bad data | Nothing |

Results are cached in the browser for 5 minutes. A failed request is never cached and never shows a stale claim.

## Files

- `shield.js`: the widget
- `img/shield-local-scout.svg`, `img/shield-local-guardian.svg`, `img/shield-local-sentinel.svg`, `img/shield-inactive.svg`
- `status/SS-TEST*.json`: test records
- `test.html`: test matrix page
