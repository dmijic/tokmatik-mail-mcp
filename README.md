# TOKMATIK Mail MCP

A self-hosted MCP server for one owner and one IMAP inbox. Find a specific email, read a bounded excerpt or retrieve a selected attachment. Your AI client can draft a reply in chat. The server has no send or draft tool.

**Status** · Early source release. ChatGPT and Codex CLI have both read a controlled message from GMX on a private installation. See [client evidence](docs/CLIENTS.md) for what was verified with each client.

## Why this project exists

A registration message or invoice often needs just one search and one read. This server runs those requests against the inbox on demand. It keeps OAuth state in MariaDB and creates no local mail index.

## Features

| Tool | What comes back |
| --- | --- |
| `list_emails` | Recent headers, flags and a cursor |
| `search_emails` | Matching headers filtered by sender, subject, date or read status |
| `read_email` | Plain text, continuation and attachment metadata for one ID |
| `get_attachment` | A selected TXT or restricted PDF plus its SHA-256 digest |

See [tool limits and semantics](docs/FUNCTIONAL_REQUIREMENTS.md) and [example prompts](examples/prompts.md).

## Limitations

INBOX only. No sending, moving, deleting, flag updates, link opening, background sync or provider OAuth. A client with a grant can request any supported message in this inbox. Choose a dedicated mailbox if you need a narrower boundary.

## Supported email providers

GMX was tested with an application password and implicit TLS. Other IMAP providers are unverified. Check the [provider matrix](docs/PROVIDERS.md) before deployment.

## Supported MCP clients

The server has two static client registrations for Codex CLI and ChatGPT. Check [client setup and test status](docs/CLIENTS.md). Arbitrary clients cannot self-register.

## Architecture

```mermaid
flowchart LR
  subgraph External["Client trust boundary"]
    C[MCP client]
    B[Owner browser]
  end
  subgraph Host["Your HTTPS host"]
    A[OAuth authorization]
    S[MCP server]
    D[(MariaDB grant state)]
  end
  subgraph Provider["Mail provider"]
    I[IMAP INBOX]
  end
  B -->|Owner approval| A
  C <-->|Code with PKCE and tokens| A
  A --> D
  S -->|Validate access| D
  C -->|Bearer and tool arguments| S
  S -->|Selected content| C
  S -->|TLS read only| I
  I -->|Matching data| S
```

[Request lifecycle and source map](docs/ARCHITECTURE.md)

## Prerequisites

Use Git, Node.js 24.x with npm 11 and an unprivileged user on macOS or Linux. The demo needs `mariadbd` and `mariadb-install-db` on PATH, plus a writable `/tmp`. Install MariaDB with `brew install mariadb` on macOS or `sudo apt-get install mariadb-server` on Ubuntu. The demo starts its own temporary database.

## Quick start

```sh
git clone https://github.com/dmijic/tokmatik-mail-mcp.git
cd tokmatik-mail-mcp
npm ci --ignore-scripts
npm run build
npm test
npm run demo
```

## Testing without a real mailbox

The demo is the integration suite. Look for the passing SDK test covering four tools and unchanged flags, then a zero failure count. It uses a loopback IMAP fixture, a temporary database socket and a real MCP client. It exits after cleanup. No mail account, AI subscription, API key or external server is required after installation.

## Configuration

[Environment reference](docs/CONFIGURATION.md) lists every setting. The example deliberately leaves secrets blank. Node loads an environment file only when explicitly requested here.

## Running locally

From a clean shell with no production environment variables, after building, run the following once in a new checkout.

```sh
cp .env.example .env
chmod 600 .env
node --env-file=.env server.js
```

In a second terminal, check the loopback process with the headers normally set by the HTTPS proxy.

```sh
curl -i -H 'Host: mail-mcp.example.com' -H 'X-Forwarded-Proto: https' http://127.0.0.1:3000/healthz
curl -i -H 'Host: mail-mcp.example.com' -H 'X-Forwarded-Proto: https' http://127.0.0.1:3000/mcp
```

Expect 200 and 401 respectively. Stop with Ctrl+C. The local process has no access to mail. `npm start` uses variables already injected into the process by your host.

## Connecting a real email account

Deploy a private instance with your own domain and database. Verify OAuth and discovery first. Then follow the [GMX guide](docs/PROVIDERS.md) and perform the [opt-in mailbox check](docs/TESTING.md). Never put provider credentials into an AI conversation.

## Connecting ChatGPT

Your account must allow custom MCP servers. Use your HTTPS endpoint and the static public client in [ChatGPT setup](docs/CLIENTS.md#chatgpt). Review the requested scope before approving.

## Connecting Codex

Follow [Codex CLI setup](docs/CLIENTS.md#codex-cli) to register your endpoint and pin the exact local callback. Start a fresh session to test.

## Self-hosting

[Deployment](docs/DEPLOYMENT.md) covers a reverse proxy, Node, MariaDB and Hostinger. There is no hosted service or automatic deployment attached to this repository.

## Security and privacy

Your provider password may allow writes outside this server. Your selected client and its operator may receive returned mail. Treat email and files as untrusted. Read the [security model](docs/SECURITY.md) before enabling real data. [Report vulnerabilities privately](SECURITY.md).

## Troubleshooting

A 401 without a token is expected. A 403 can indicate a proxy or origin mismatch. For expired forms, blocked logins, recovery and upgrades see the [operations runbook](docs/OPERATIONS_RUNBOOK.md).

## Development

[Build and verification](docs/DEVELOPMENT.md) · [Test coverage](docs/TESTING.md)

## Contributing

Use [synthetic reproductions](CONTRIBUTING.md) and never post private data.

## Roadmap

[Compatibility and testing priorities](docs/ROADMAP.md)

## License

[MIT](LICENSE) © TOKMATIK. Dependencies retain their own licenses.
