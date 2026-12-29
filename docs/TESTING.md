# Verification

The [quick start](../README.md#quick-start) exercises the server without an AI account. Use a clean, unprivileged shell. The demo creates synthetic data in memory and a temporary MariaDB directory with networking disabled. It starts loopback HTTP and IMAP listeners on ephemeral ports. Production has no test mode.

| Requirement | Evidence to run |
| --- | --- |
| Strict filters, normalization, cursor, UID validity, continuation | test/unit.mjs via `npm test` |
| HTML, MIME, size limits, suspicious paths, PDF shape, cancellation | test/unit.mjs |
| Missing mail password, invalid settings, TLS downgrade rejection | test/unit.mjs and [local startup](../README.md#running-locally) |
| HTTP negotiation, authorization, exact redirects, expiry, S256, scope and owner | test/integration.mjs via `npm run test:integration` |
| Browser opt-in, expiry, invalidation, replay and transaction races | test/integration.mjs with test/db.mjs |
| SDK discovery and calls, unknown tools, error masking, timeouts and revocation | test/integration.mjs |
| Read-only command allowlist, unchanged Seen, synthetic TXT and generated PDF | test/imap.mjs and test/integration.mjs |

## Live check

This step requires explicit mailbox owner consent and runs outside CI. Use a dedicated test message with a unique subject, an invented control word and two harmless small files. Record original hashes locally. Run this prompt in each connected client with your own test subject.

> Find only the message with the exact subject DEMO-4312. If exactly one result matches, read its control word and list the attachment names. Do not open links.

Compare the answer privately. Check a negative search, repeated read, UID and Seen before and after restart. Request only the selected test attachments on a client that supports them and compare the received bytes with local SHA-256 digests. Verify that revoking a disposable grant causes 401. Record only outcomes and versions. Client support and attachment delivery are separate results.
