# Operations runbook

## Diagnose without exposing mail

| Symptom | Check |
| --- | --- |
| 200 on health but unavailable tools | Health checks the process only. Check storage status, owner configuration and client login. |
| 401 on /mcp | Expected without a valid bearer. Check WWW-Authenticate, discovery and grant expiry. |
| 403 | Verify exact Host, trusted HTTPS proxy, Origin, scope and fresh authorization. Never disable checks. |
| invalid_request on authorize | Compare registered client ID, exact redirect, resource, state, scope and S256 support. |
| Approval expired or missing cookie | Start again from the client. Use one tab and complete the form within five minutes. Enable first-party cookies. Never resend a stale form. |
| Owner key did not match | Check your password manager for the service OWNER_KEY. One correction is allowed with a fresh nonce and the original deadline. Check the remember option again if desired. No credentials are echoed. |
| Browser verification failed | Start from the client in a single tab. Check HTTPS proxy headers and the exact origin. Never relax the origin check. |
| Client remains disconnected after approval | Check client settings. Check for a token exchange after the redirect using path and status only. Keep full OAuth URLs private. |
| 429 or temporary unavailability | Stop concurrent requests. Wait a minute, then check session and mailbox limits. |
| Mail unavailable | Check implicit TLS, IMAP activation, provider limits and credentials before restarting. Avoid automatic login retries. |
| PDF refused | Check client resource support, size and [PDF restrictions](SECURITY.md). No fallback to a public link. |

## Revocation and incidents

1. Block public access at the proxy or disable OWNER_KEY and IMAP_PASSWORD and restart. Verify unauthenticated access fails and the old bearer cannot read.
2. For a single session a trusted client can POST form-encoded client_id and token to /revoke over HTTPS. For an incident, after verifying the dedicated database and obtaining operator approval, invalidate all grants and remembered browsers with `DELETE FROM oauth_state` in that database while the app is stopped. This signs out both clients. Key rotation alone leaves issued grants intact.
3. Revoke the provider app password immediately, disconnect clients and replace exposed secrets. Assess logs, backups and any data accessed. Never put tokens on the command line. If a credential was published, revoke it before repository cleanup.
4. Review the cause and restore a verified version. Confirm old tokens fail and run a fresh controlled check before reopening.

## Upgrade and rollback

Record the current version, release hash, variable names and schema. Retain the previous verified package and a protected database backup with a short retention period. Review changes, dependency licenses and migrations. Test a clean clone and deploy manually. Repeat [preflight](DEPLOYMENT.md#preflight) and the controlled test. If checks fail, close access and restore the previous compatible build. Do not restore revoked grants from backups. Verify health, denied access without authentication and unaffected neighboring sites.

## Uninstall

Disable access and revoke credentials and grants first. Stop the process and disconnect clients. After separate owner confirmation remove only dedicated resources, database, DNS records and backups according to retention policy. Verify that the endpoint no longer grants access.
