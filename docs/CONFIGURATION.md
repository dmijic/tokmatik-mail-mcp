# Runtime configuration

Use private process variables. Local files must stay outside the web root and Git. The loader in `src/config.ts` rejects malformed settings with a generic startup error. The issuer is the HTTPS origin and the audience is the full MCP URL. Both clients are public OAuth clients with PKCE. There is no client secret setting.

| Variable | Type and requirement | Default | Example or source | Secret |
| --- | --- | --- | --- | --- |
| PORT | TCP port 1–65535, optional | 3000 | Node port assigned by the host | No |
| MCP_PUBLIC_URL | Required canonical URL, lower-case DNS name, default HTTPS port and exact /mcp path | — | https://mail-mcp.example.com/mcp on your host | No |
| UI_LANGUAGE | Optional consent language, en or hr | en | Choose en for English | No |
| OWNER_ID | Required stable installation subject | — | Choose owner-1, change on mailbox replacement | No |
| OWNER_KEY | Random 32–128 character string required for OAuth | empty | Generate independently in a password manager | Yes |
| CODEX_CLIENT_ID | Required public identifier | — | Choose mail-cli and register it in Codex | No |
| CODEX_REDIRECT_URI | Required exact loopback callback on a port from 1024 to 65535 | — | Replace the example with the URI from [Codex](CLIENTS.md#codex-cli) | No |
| CHATGPT_CLIENT_ID | Required distinct public identifier | — | Choose mail-web and enter it in ChatGPT | No |
| DB_NAME | Database name required for OAuth | empty | Create mail_state on local MariaDB | No |
| DB_USER | SQL user required for OAuth | empty | Create mail_app restricted to that database | No |
| DB_PASSWORD | SQL password required for OAuth | empty | Generate in database administration | Yes |
| IMAP_HOST | Required lower-case DNS name without scheme | — | imap.example.com from provider settings | No |
| IMAP_PORT | Optional implicit TLS port | 993 | Provider TLS endpoint | No |
| IMAP_USER | Required login string, 1–320 characters | — | user@example.com from the provider | Personal |
| IMAP_PASSWORD | Application password required for mailbox tools | empty | Generate at the provider | Yes |

Identifiers use 1–40 ASCII letters, digits, underscores or hyphens. The Codex path must be `/callback` or `/callback/` followed by 1–128 URL-safe letters, digits, underscores or hyphens. Never guess its suffix. DNS settings require a fully qualified name. The database is fixed to loopback port 3306.

Missing database settings or owner key disable protected access. Missing provider password disables mail even with a grant. Do not set DEBUG, NODE_DEBUG or disable TLS verification. The server rejects those unsafe settings. Restart after changing variables. Revoke existing grants before switching users or providers.
