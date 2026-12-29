# Deploy a private instance

## Node hosting

1. Choose a dedicated hostname, Node 24, a local MariaDB instance with InnoDB, private runtime variables and outbound IMAP TLS. Check pricing and network policy first. Record previous DNS and hosting state. Use an unused hostname and provision a trusted TLS certificate.
2. Place the process behind an HTTPS reverse proxy. Forward the original Host, Authorization, Accept, Content-Type and MCP-Protocol-Version. Overwrite X-Forwarded-Proto with https only for verified HTTPS traffic. Keep port 3000 or the assigned app port on loopback. Redirect HTTP before proxying. Do not cache responses or record bodies or query strings.
3. Create a dedicated database and user. Local TCP on port 3306 must work. Permit CREATE for initial table creation, then restrict to SELECT, INSERT, UPDATE and DELETE on that database. No public SQL listener is needed.
4. From a reviewed checkout run `npm ci --ignore-scripts`, `npm run build` and `npm start` with [runtime settings](CONFIGURATION.md) injected. Provide secrets only at runtime after building. If a host exposes settings to builds, treat the builder as privileged and review every build step before deployment. Never serve the source directory as static files. Leave IMAP_PASSWORD blank until the preflight succeeds.

## Hostinger Node.js Web App

Check the [current deployment flow](https://www.hostinger.com/support/how-to-deploy-a-nodejs-website-in-hostinger/) and plan limits. Verify the runtime, loopback database, local port, proxy and outbound TCP first. For a manual upload, create a source-only ZIP from a reviewed commit.

```sh
git archive --format=zip -o app.zip HEAD package.json package-lock.json server.js tsconfig.json src
unzip -l app.zip
```

In Websites add a Web App once. Upload the ZIP, select Express, Node 24, npm, build script `build` and entry file `server.js` at archive root. The build must include development dependencies for TypeScript. Set private runtime variables through the hosting panel and apply changes. Check for storage ready and listening. A completed build alone does not verify runtime health. Redeploy future uploads to this same application. Avoid automatic deployments from an upstream public repository.

## Preflight

From the same runtime environment, with no mailbox secret, test DNS and certificate validation against the configured provider. The following one-off command connects only to the configured endpoint and never logs in.

```sh
node --input-type=module <<'JS'
import tls from 'node:tls'
const host = process.env.IMAP_HOST
const socket = tls.connect({host, port: Number(process.env.IMAP_PORT || 993), servername: host, minVersion: 'TLSv1.2', rejectUnauthorized: true})
const timer = setTimeout(() => socket.destroy(new Error()), 10000)
socket.on('error', () => { console.error('IMAP TLS failed'); process.exitCode = 1 })
socket.on('close', () => clearTimeout(timer))
let greeting = ''
socket.on('data', chunk => {
  greeting += chunk.toString('ascii')
  if (greeting.length > 4096) return socket.destroy(new Error())
  if (!greeting.includes('\n')) return
  socket.removeAllListeners('data')
  if (!socket.authorized || !/^\* OK /i.test(greeting)) return socket.destroy(new Error())
  console.log('IMAP TLS and greeting OK')
  socket.end('A1 LOGOUT\r\n')
})
JS
```

Check HTTPS GET on `/healthz` for 200, `/mcp` for 401 with WWW-Authenticate, and `/.well-known/oauth-protected-resource/mcp` plus `/.well-known/oauth-authorization-server` for 200. Compare issuer, audience and scope. A foreign Origin must fail with 403. Verify authenticated discovery using a [client](CLIENTS.md). Inspect logs for leakage using synthetic data. Finally enable the provider and run the [live check](TESTING.md#live-check). See [operations](OPERATIONS_RUNBOOK.md) for upgrades, rollback and removal.
