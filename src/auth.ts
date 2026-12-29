import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import OAuth from "@node-oauth/oauth2-server";
import type { Express, Request, Response } from "express";
import { rateLimit } from "express-rate-limit";
import type { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { z } from "zod";
import { config } from "./config.js";
import { consent, denied, expired } from "./consent.js";
export const issuer = new URL(config.MCP_PUBLIC_URL).origin,
  resource = `${issuer}/mcp`,
  scope = "mail.read",
  owner = config.OWNER_ID;
export const codex = config.CODEX_REDIRECT_URI;
const hash = (v: string) => createHash("sha256").update(v).digest("hex");
const grants = ["authorization_code", "refresh_token"];
export const schema = `CREATE TABLE IF NOT EXISTS oauth_state (
 digest CHAR(64) CHARACTER SET ascii PRIMARY KEY, kind VARCHAR(12) NOT NULL,
 client VARCHAR(40) NOT NULL, expires BIGINT NOT NULL, payload TEXT NOT NULL,
 partner CHAR(64) CHARACTER SET ascii, INDEX(expires), INDEX(partner)) ENGINE=InnoDB`;
export class State {
  constructor(
    readonly pool: Pool,
    readonly connection?: PoolConnection,
  ) {}
  get sql() {
    return this.connection ?? this.pool;
  }
  async allowance() {
    const minute = Math.floor(Date.now() / 60000);
    const digest = hash(`owner-rate-${minute}`);
    await this.sql.execute(
      "INSERT INTO oauth_state VALUES (?,'rate','owner',?,'1',NULL) ON DUPLICATE KEY UPDATE payload=CAST(payload AS UNSIGNED)+1",
      [digest, (minute + 1) * 60000],
    );
    const [rows] = await this.sql.execute<RowDataPacket[]>("SELECT payload FROM oauth_state WHERE digest=?", [
      digest,
    ]);
    return Number(rows[0]?.payload) <= 60;
  }
  async lease() {
    for (const slot of [1, 2]) {
      const digest = hash(`imap-${slot}`),
        value = randomBytes(16).toString("hex");
      await this.sql.execute("DELETE FROM oauth_state WHERE digest=? AND expires<=?", [digest, Date.now()]);
      const [r] = await this.sql.execute<ResultSetHeader>(
        "INSERT IGNORE INTO oauth_state VALUES (?,'lease','owner',?,?,NULL)",
        [digest, Date.now() + 35000, value],
      );
      if (r.affectedRows === 1)
        return async () => {
          await this.sql.execute("DELETE FROM oauth_state WHERE digest=? AND payload=?", [digest, value]);
        };
    }
    return null;
  }
  client(id: string) {
    const uri =
      id === config.CODEX_CLIENT_ID
        ? codex
        : id === config.CHATGPT_CLIENT_ID
          ? "https://chatgpt.com/connector_platform_oauth_redirect"
          : null;
    return uri ? { id, redirectUris: [uri], grants } : null;
  }
  async put(kind: string, key: string, client: string, expires: number, data: object) {
    await this.sql.execute("DELETE FROM oauth_state WHERE expires<=? LIMIT 100", [Date.now()]);
    await this.sql.execute("INSERT INTO oauth_state VALUES(?,?,?,?,?,NULL)", [
      hash(key),
      kind,
      client,
      expires,
      JSON.stringify(data),
    ]);
  }
  async load(kind: string, key: string) {
    const [rows] = await this.sql.execute<RowDataPacket[]>(
      "SELECT * FROM oauth_state WHERE digest=? AND kind=? AND expires>?",
      [hash(key), kind, Date.now()],
    );
    const r = rows[0];
    if (!r) return null;
    const data = JSON.parse(r.payload),
      client = this.client(r.client);
    if (
      !client ||
      data.issuer !== issuer ||
      data.audience !== resource ||
      data.subject !== owner ||
      data.redirect !== client.redirectUris[0]
    )
      return null;
    return {
      client,
      user: { id: owner, family: r.partner, until: Number(r.expires) },
      scope: data.scope as string[],
      expires: new Date(Number(r.expires)),
      data,
    };
  }
  async consume(kind: string, key: string) {
    const [r] = await this.sql.execute<ResultSetHeader>(
      "DELETE FROM oauth_state WHERE kind=? AND digest=? AND expires>?",
      [kind, hash(key), Date.now()],
    );
    return r.affectedRows === 1;
  }
  async revoke(key: string, client: string) {
    await this.sql.execute(
      "DELETE a FROM oauth_state a JOIN oauth_state b ON a.partner=b.partner WHERE b.digest=? AND b.client=? AND b.kind IN ('access','refresh','used')",
      [hash(key), client],
    );
  }
  async rotate(key: string, client: string) {
    const [r] = await this.sql.execute<ResultSetHeader>(
      "UPDATE oauth_state SET kind='used' WHERE kind='refresh' AND digest=? AND client=? AND expires>?",
      [hash(key), client, Date.now()],
    );
    if (r.affectedRows !== 1) return false;
    await this.sql.execute(
      "DELETE a FROM oauth_state a JOIN oauth_state b ON a.partner=b.partner WHERE b.digest=? AND a.kind='access'",
      [hash(key)],
    );
    return true;
  }
  claims(client: OAuth.Client, requested?: string[]) {
    return {
      issuer,
      audience: resource,
      subject: owner,
      scope: requested,
      redirect: this.client(client.id)?.redirectUris[0],
    };
  }
  model(): OAuth.AuthorizationCodeModel & OAuth.RefreshTokenModel {
    return {
      getClient: async (id, secret) => (secret ? false : this.client(id)),
      validateScope: async (_user, _client, s) => (s?.length === 1 && s[0] === scope ? s : false),
      saveAuthorizationCode: async (code, client, user) => {
        await this.put("code", code.authorizationCode, client.id, code.expiresAt.getTime(), {
          ...this.claims(client, code.scope),
          challenge: code.codeChallenge,
        });
        return { ...code, client, user };
      },
      getAuthorizationCode: async (authorizationCode) => {
        const r = await this.load("code", authorizationCode);
        return (
          r && {
            authorizationCode,
            client: r.client,
            user: r.user,
            scope: r.scope,
            expiresAt: r.expires,
            redirectUri: r.data.redirect,
            codeChallenge: r.data.challenge,
            codeChallengeMethod: "S256",
          }
        );
      },
      revokeAuthorizationCode: async (code) => this.consume("code", code.authorizationCode),
      saveToken: async (t, client, user) => {
        if (
          !t.refreshToken ||
          !t.accessTokenExpiresAt ||
          !t.refreshTokenExpiresAt ||
          user.id !== owner ||
          t.scope?.join(" ") !== scope
        )
          throw Error();
        const a = hash(t.accessToken),
          b = hash(t.refreshToken),
          data = JSON.stringify(this.claims(client, t.scope));
        const family = user.family ?? randomBytes(32).toString("hex");
        const until = user.family ? user.until : t.refreshTokenExpiresAt.getTime();
        await this.sql.execute("INSERT INTO oauth_state VALUES (?,?,?,?,?,?),(?,?,?,?,?,?)", [
          a,
          "access",
          client.id,
          Math.min(until, t.accessTokenExpiresAt.getTime()),
          data,
          family,
          b,
          "refresh",
          client.id,
          until,
          data,
          family,
        ]);
        return { ...t, accessToken: t.accessToken, client, user };
      },
      getRefreshToken: async (refreshToken) => {
        const r = await this.load("refresh", refreshToken);
        if (!r) {
          const used = await this.load("used", refreshToken);
          if (used) await this.revoke(refreshToken, used.client.id);
        }
        return (
          r && {
            refreshToken,
            client: r.client,
            user: r.user,
            scope: r.scope,
            refreshTokenExpiresAt: r.expires,
          }
        );
      },
      revokeToken: async (t) => this.rotate(t.refreshToken, t.client.id),
      getAccessToken: async (accessToken) => {
        const r = await this.load("access", accessToken);
        return (
          r && {
            accessToken,
            client: r.client,
            user: r.user,
            scope: r.scope,
            accessTokenExpiresAt: r.expires,
          }
        );
      },
    };
  }
}
// Codex CLI can append its configured resource again after discovery.
const targetResource = z
  .union([z.literal(resource), z.tuple([z.literal(resource), z.literal(resource)])])
  .transform(() => resource);
const authQuery = z.object({
  response_type: z.literal("code"),
  client_id: z.string(),
  redirect_uri: z.string(),
  resource: targetResource,
  scope: z.literal(scope),
  state: z.string().regex(/^[!-~]{1,1024}$/),
  code_challenge: z.string().regex(/^[\w-]{43}$/),
  code_challenge_method: z.literal("S256"),
});
const form = z.strictObject({
  key: z.string().min(32).max(128).optional(),
  remember: z.literal("yes").optional(),
  forget: z.literal("yes").optional(),
  nonce: z.string().regex(/^[a-f0-9]{64}$/),
});
const invalid = (res: Response) => res.status(400).json({ error: "invalid_request" });
export function metadata(app: Express) {
  app.get(
    ["/.well-known/oauth-protected-resource/mcp", "/.well-known/oauth-protected-resource"],
    (_req, res) =>
      res.json({
        resource,
        authorization_servers: [issuer],
        scopes_supported: [scope],
        bearer_methods_supported: ["header"],
      }),
  );
  app.get("/.well-known/oauth-authorization-server", (_req, res) =>
    res.json({
      issuer,
      authorization_endpoint: `${issuer}/authorize`,
      token_endpoint: `${issuer}/token`,
      revocation_endpoint: `${issuer}/revoke`,
      authorization_response_iss_parameter_supported: true,
      response_types_supported: ["code"],
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none"],
      revocation_endpoint_auth_methods_supported: ["none"],
      grant_types_supported: grants,
      scopes_supported: [scope],
      resource_indicators_supported: true,
    }),
  );
}
export function oauth(app: Express, db: State, key: string) {
  const browserCookie = "__Host-owner";
  const cookieOptions = { httpOnly: true, secure: true, sameSite: "lax" as const, path: "/" };
  const lifetime = 7 * 24 * 3600000;
  const sessionKey = (cookie: string) => `${cookie}:${key}`;
  async function verified(req: Request) {
    const value = /(?:^|; )__Host-owner=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie ?? "")?.[1];
    if (!value) return null;
    const digestInput = sessionKey(value);
    return (await db.load("browser", digestInput)) ? digestInput : null;
  }
  const provider = (store: State) =>
    new OAuth({
      model: store.model(),
      requirePKCE: true,
      authorizationCodeLifetime: 90,
      accessTokenLifetime: 600,
      refreshTokenLifetime: 604800,
      alwaysIssueNewRefreshToken: true,
      requireClientAuthentication: { authorization_code: false, refresh_token: false },
    });
  app.get("/authorize", async (req, res) => {
    const parsed = authQuery.safeParse(req.query);
    if (!parsed.success) return invalid(res);
    const q = parsed.data,
      client = db.client(q.client_id);
    if (!client || q.redirect_uri !== client.redirectUris[0]) return invalid(res);
    const nonce = randomBytes(32).toString("hex"),
      cookie = randomBytes(32).toString("hex");
    const session = await verified(req);
    await db.put("form", cookie + nonce, client.id, Date.now() + 300000, {
      ...db.claims(client),
      q,
      remembered: session ? hash(session) : null,
    });
    res.cookie("__Host-consent", cookie, {
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      path: "/",
      maxAge: 300000,
    });
    // A no-referrer HTML form POST sends Origin: null. Keep the origin, never the URL or query.
    res
      .set("Referrer-Policy", "strict-origin")
      .type("html")
      .send(consent(client.id === config.CODEX_CLIENT_ID, nonce, !!session));
  });
  const limits = {
    windowMs: 60000,
    legacyHeaders: false,
    standardHeaders: "draft-7" as const,
    handler: (_req: Request, res: Response) => res.sendStatus(429),
  };
  app.post(
    "/approve",
    rateLimit({ ...limits, limit: 8, keyGenerator: () => "approval" }),
    async (req, res) => {
      const input = form.safeParse(req.body);
      const cookie = /(?:^|; )__Host-consent=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie ?? "")?.[1];
      if (req.headers.origin !== issuer) return res.status(403).type("html").send(denied("browser"));
      if (!input.success || !req.is("application/x-www-form-urlencoded")) return invalid(res);
      if (!cookie) return res.status(400).type("html").send(expired());
      const k = cookie + input.data.nonce;
      const record = await db.load("form", k);
      if (!record || !(await db.consume("form", k))) return res.status(403).type("html").send(expired());
      const q = record.data.q;
      const { remember, forget, key: provided } = input.data;
      let newCookie: string | undefined;
      if (record.data.remembered) {
        const session = await verified(req);
        if (!session || hash(session) !== record.data.remembered || provided || remember)
          return res.status(403).type("html").send(denied("browser"));
        if (forget) {
          await db.consume("browser", session);
          res.clearCookie(browserCookie, cookieOptions);
          return res
            .type("text")
            .send(
              config.UI_LANGUAGE === "hr"
                ? "Preglednik je zaboravljen. Pristup nije odobren."
                : "Browser forgotten. Access was not granted.",
            );
        }
      } else {
        if (forget || !provided) return res.status(403).type("html").send(denied("browser"));
        if (!timingSafeEqual(Buffer.from(hash(provided)), Buffer.from(hash(key)))) {
          if (record.data.retry) return res.status(403).type("html").send(denied("key"));
          // Keep the original deadline and browser binding. The previous nonce was consumed.
          const nonce = randomBytes(32).toString("hex");
          await db.put("form", cookie + nonce, record.client.id, record.expires.getTime(), {
            ...record.data,
            retry: true,
          });
          return res
            .status(403)
            .set("Referrer-Policy", "strict-origin")
            .type("html")
            .send(consent(record.client.id === config.CODEX_CLIENT_ID, nonce, false, true));
        }
        if (remember) newCookie = randomBytes(32).toString("hex");
      }
      const out = new OAuth.Response();
      await provider(db).authorize(new OAuth.Request({ headers: {}, method: "GET", query: q }), out, {
        authenticateHandler: { handle: async () => ({ id: owner }) },
      });
      const loc = out.get("location");
      if (typeof loc !== "string" || !loc.startsWith(`${q.redirect_uri}?`)) return invalid(res);
      const target = new URL(loc);
      target.searchParams.set("iss", issuer);
      if (newCookie) {
        await db.put(
          "browser",
          sessionKey(newCookie),
          record.client.id,
          Date.now() + lifetime,
          db.claims(record.client),
        );
        res.cookie(browserCookie, newCookie, { ...cookieOptions, maxAge: lifetime });
      }
      res.set("Location", target.href).status(303).end();
    },
  );
  app.post(
    "/token",
    rateLimit({ ...limits, limit: 60, keyGenerator: () => "token" }),
    async (req: Request, res: Response) => {
      const b = req.body;
      if (b && targetResource.safeParse(b.resource).success) b.resource = resource;
      if (
        !req.is("application/x-www-form-urlencoded") ||
        !b ||
        req.headers.authorization ||
        Object.values(b).some((v) => typeof v !== "string") ||
        !grants.includes(b.grant_type) ||
        b.resource !== resource ||
        !db.client(b.client_id) ||
        b.client_secret ||
        (b.scope && b.scope !== scope)
      )
        return invalid(res);
      const out = new OAuth.Response();
      const c = await db.pool.getConnection();
      try {
        await c.beginTransaction();
        const key = b.grant_type === "refresh_token" ? b.refresh_token : b.code;
        if (typeof key !== "string") throw Error();
        // Serialize rotation and replay handling on the same connection, across workers.
        await c.execute("SELECT digest FROM oauth_state WHERE digest=? FOR UPDATE", [hash(key)]);
        const tx = new State(db.pool, c);
        try {
          await provider(tx).token(
            new OAuth.Request({ method: "POST", headers: req.headers, query: {}, body: b }),
            out,
          );
        } catch (e) {
          // Keep the replay revocation and consume failed PKCE codes.
          if (!(e instanceof OAuth.OAuthError) || e instanceof OAuth.ServerError) throw e;
          await c.commit();
          return res.status(400).json({ error: "invalid_grant" });
        }
        await c.commit();
        return res.json(out.body);
      } catch {
        await c.rollback();
        return res.status(400).json({ error: "invalid_grant" });
      } finally {
        c.release();
      }
    },
  );
  app.post("/revoke", async (req, res) => {
    if (
      !req.is("application/x-www-form-urlencoded") ||
      !db.client(req.body?.client_id) ||
      typeof req.body?.token !== "string"
    )
      return invalid(res);
    await db.revoke(req.body.token, req.body.client_id);
    res.status(200).end();
  });
}
