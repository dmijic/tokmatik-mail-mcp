// Do not inherit credentials or production destinations in the test process.
Object.assign(process.env, {
  MCP_PUBLIC_URL: "https://mail-mcp.example.com/mcp",
  IMAP_HOST: "imap.example.com",
  IMAP_USER: "user@example.com",
  IMAP_PASSWORD: "",
  DB_NAME: "",
  DB_USER: "",
  DB_PASSWORD: "",
  CODEX_CLIENT_ID: "mail-cli",
  CHATGPT_CLIENT_ID: "mail-web",
  OWNER_ID: "owner-1",
  CODEX_REDIRECT_URI: "http://127.0.0.1:49736/callback/example",
  UI_LANGUAGE: "en",
  OWNER_KEY: "",
  PORT: "3000",
  IMAP_PORT: "993",
});
