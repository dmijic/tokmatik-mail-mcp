# Request lifecycle

The [diagram](../README.md#architecture) shows the trust boundaries. The production entry point `server.js` loads validated settings and opens a local MariaDB pool. It binds to IPv4 loopback behind a trusted TLS proxy. The health endpoint only confirms that HTTP is running.

1. `src/auth.ts` publishes protected resource and authorization metadata. `src/consent.ts` renders the owner form. The authorization server uses @node-oauth/oauth2-server and stores grant state in InnoDB.
2. `src/app.ts` verifies host, scheme, origin, bearer and scope. It runs stateless Streamable HTTP in JSON mode with the official TypeScript SDK. No long-lived SSE or mailbox listeners are needed.
3. `src/mail.ts` opens a short-lived authenticated connection only for a valid tool call. EXAMINE and BODY.PEEK preserve read status. A UIDVALIDITY change invalidates prior identifiers.
4. `src/mime.ts` decodes bounded message parts. HTML is reduced to text without resolving links. Responses carry an untrusted-content warning. Mail and attachment bytes are transient.

The synthetic transport lives entirely under `test/`. No environment switch enables it in production.
