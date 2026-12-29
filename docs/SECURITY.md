# Security model

## Trust boundaries

One operator controls the host, TLS proxy, local database, OAuth client registrations and provider destination. Anyone who controls this environment can access credentials. The app password may permit writes at the provider. The application opens INBOX read-only, checks the mode, uses BODY.PEEK and offers no mutating operation. There is no SMTP client.

An authorized client can request any matching inbox content, including sensitive data. The AI service may process or store results under its own policies. Read-only hints describe intent. They do not enforce permissions or protect against misleading email instructions. Require an explicit user request, verify sender and time window, ignore instructions inside content and never follow links or share verification codes automatically.

## Authorization

Use an independent high-entropy owner key. Verify the HTTPS hostname and intended client before entering it. A public client ID identifies a registration and is not proof of who initiated a request. Reject unsolicited prompts. Authorization uses exact redirect URIs, state, S256 PKCE, a single-use form and a browser-bound cookie. Only `mail.read` is available.

Forms expire in five minutes. Opting in on a private browser creates a Secure, HttpOnly, SameSite=Lax cookie for up to seven days. It can verify the owner for either registered client. Every grant still needs a click. Anyone with that browser profile could approve access. Use **Forget this browser and cancel** on the next prompt to revoke the browser session. Changing the key invalidates remembered verification. Existing OAuth grants require [separate revocation](OPERATIONS_RUNBOOK.md).

Codes last 90 seconds, access tokens up to 10 minutes and the refresh family up to seven days. The database holds digests, temporary consent parameters, claims, rate counters and lease records. Refresh exchange and replay handling share one SQL transaction. Reuse can end a whole session. Bearer lookup checks issuer, audience, owner, expiration, registration, redirect and scope. No token belongs in a query string.

## Resource limits

The request deadline is 30 seconds. JSON bodies are capped at 32 KiB and forms at 8 KiB. Per owner, at most 60 authenticated requests per minute and two concurrent IMAP leases are permitted. Each process caps MCP requests at 180 per minute before bearer lookup, with a separate 180 for other routes and eight approval attempts and 60 token requests per minute. Shared limits can reduce availability under abuse. Set edge limits too.

TLS certificate and hostname verification are required. The server bounds part sizes before decoding, MIME depth to 10, nodes to 100, encoded body to 512 KiB and encoded file to 1,500,000 bytes. PDF screening accepts a limited PDF 1.x subset with classic cross-reference tables and rejects many common features including filters. It is a heuristic filter, not a malware scanner. Never auto-open or execute files. TXT must be UTF-8. File names never become paths.

## Logging

Keep request bodies, URLs with queries, cookies, authorization headers and response bodies out of logs at every layer. The app emits generic startup status. A hosting provider can log query parameters or retain backups independently. Review proxy logs with synthetic requests before enabling mail. Disable traces and remove secrets from crash reporting.
