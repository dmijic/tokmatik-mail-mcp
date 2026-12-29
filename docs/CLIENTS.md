# Client setup

Use your own HTTPS endpoint. Replace the reserved example host and IDs in all steps. Start with a working authorization server and no provider password. Check the client name and domain on every consent page. Never give either client your mailbox password or owner key.

## Codex CLI

Verified with CLI 0.179.0 on a private deployment. Separate sessions returned the expected control word and filenames. The CLI also returned MCP resource bytes matching both small test files. The upper client size limit is unverified.

1. Check `codex --version`, `codex mcp --help`, `codex mcp add --help` and `codex mcp login --help`. Use a version supporting static client IDs, resource indicators and a fixed callback port.
2. Register once using your CODEX_CLIENT_ID and exact resource.

```sh
codex mcp add mail-reader --url https://mail-mcp.example.com/mcp --oauth-client-id mail-cli --oauth-resource https://mail-mcp.example.com/mcp
codex mcp login mail-reader -c mcp_oauth_callback_port=49736 --scopes mail.read
```

3. On initial setup inspect only the decoded redirect_uri field locally in the browser's authorization URL. The path can include a client-specific suffix. An example URI mismatch should return invalid_request. Cancel, configure CODEX_REDIRECT_URI with the exact loopback URI, restart the server and run the login command again. Never share the full URL or callback. If the callback is unstable or incompatible with [validation](CONFIGURATION.md), stop. Avoid wildcard registration.
4. Approve on your own origin. Check `codex mcp list` and `codex mcp get mail-reader`. Start a fresh session. Ask which tools this server exposes and compare with the [contract](FUNCTIONAL_REQUIREMENTS.md). Run the [live check](TESTING.md#live-check) only after configuring the provider.
5. Use `codex mcp logout mail-reader` then `codex mcp remove mail-reader` to disconnect locally. Revoke server grants separately.

[Codex MCP documentation](https://developers.openai.com/codex/mcp/)

## ChatGPT

Verified on a private installation on 29 December 2026. Two fresh conversations found the exact test message and returned the expected control word and filenames. Repeated reads preserved Seen. ChatGPT reported receiving both small TXT and PDF resources, and both metadata digests matched the originals. The chat UI did not independently verify the raw bytes or the maximum supported size.

Request search, read and retrieval together when testing attachments. A later turn may lack the message and part IDs. Confirm the exact subject before reading and select attachments by name. Never paste an OAuth link into chat.

1. Use a workspace that permits custom MCP servers and enable developer access where required. ChatGPT must be able to reach the HTTPS endpoint. A local loopback URL is insufficient.
2. In Plugins choose Add → Add custom MCP server. Enter a recognizable name such as TOKMATIK Mail, a read-only description, and your full MCP_PUBLIC_URL. Select OAuth.
3. In advanced settings use a custom public client with CHATGPT_CLIENT_ID, token authentication method `none`, no secret and scope `mail.read`. After discovery verify the callback equals `https://chatgpt.com/connector_platform_oauth_redirect`. If a different callback is required, stop and review the registration.
4. Review the trust notice yourself. Create the private plugin, approve on your host within five minutes and wait for confirmation. In Settings → Plugins check connection status and available actions. In a new conversation select the plugin and compare the four tools with the [contract](FUNCTIONAL_REQUIREMENTS.md). A visible plugin alone does not demonstrate a working grant.
5. Use the [controlled prompt](TESTING.md#live-check). Reading the names alone does not verify byte transfer. Disconnect from the plugin's settings and revoke its server grants when finished.

[ChatGPT authentication](https://developers.openai.com/plugins/build/auth)

## Other clients

The official TypeScript SDK client is exercised by the synthetic integration suite. There is no dynamic registration or general-purpose callback allowlist. Other interactive clients lack a dedicated registration in this release.
