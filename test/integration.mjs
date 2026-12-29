import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { application } from "../dist/app.js";
import { codex, issuer, resource, State, schema, scope } from "../dist/auth.js";
import { temporaryDatabase } from "./db.mjs";
import { imap, pdf } from "./imap.mjs";

const random = () => randomBytes(32).toString("hex");
const key = random(),
  client_id = "mail-cli",
  redirect_uri = codex,
  verifier = random();
const query = {
  response_type: "code",
  client_id,
  redirect_uri,
  resource,
  scope,
  state: random(),
  code_challenge: createHash("sha256").update(verifier).digest("base64url"),
  code_challenge_method: "S256",
};
const init = {
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "test", version: "1" } },
};
test("HTTP, MariaDB, MCP SDK and controlled IMAP", async (t) => {
  const pool = await temporaryDatabase(t);
  await pool.query(schema);
  const box = await imap(t);
  let url, http, db;
  async function start(deadline = 30000, ownerKey = key) {
    if (http) {
      http.closeAllConnections();
      http.close();
    }
    db = new State(pool);
    const node = await import("node:http");
    http = node.createServer();
    http.listen(0, "127.0.0.1");
    await once(http, "listening");
    url = `http://127.0.0.1:${http.address().port}`;
    http.on("request", application(db, ownerKey, box.make, new URL(url).host, deadline));
  }
  await start();
  t.after(() => {
    http.closeAllConnections();
    http.close();
  });
  const post = (route, b, headers = {}) =>
    fetch(url + route, { method: "POST", headers, body: new URLSearchParams(b), redirect: "manual" });
  const send = (token, body = init, extra = {}, path = "/mcp", signal) =>
    fetch(url + path, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...extra,
      },
      body: JSON.stringify(body),
      signal,
    });
  const authorize = (over = {}) =>
    fetch(`${url}/authorize?${new URLSearchParams({ ...query, ...over })}`, { redirect: "manual" });
  async function code() {
    const page = await authorize();
    assert.equal(page.status, 200);
    const nonce = /name="nonce" value="(\w+)"/.exec(await page.text())[1];
    const r = await post(
      "/approve",
      { nonce, key },
      { Origin: issuer, Cookie: page.headers.get("set-cookie").split(";")[0] },
    );
    assert.equal(r.status, 303);
    const callback = new URL(r.headers.get("location"));
    assert.equal(callback.searchParams.get("iss"), issuer);
    assert.ok(callback.searchParams.get("state") === query.state);
    return callback.searchParams.get("code");
  }
  const exchange = (c, over = {}) =>
    post("/token", {
      client_id,
      redirect_uri,
      resource,
      code: c,
      code_verifier: verifier,
      grant_type: "authorization_code",
      ...over,
    });
  const issue = async () => {
    const r = await exchange(await code());
    assert.equal(r.status, 200);
    return r.json();
  };
  const refresh = async (token) =>
    post("/token", { client_id, resource, refresh_token: token, grant_type: "refresh_token" });
  await t.test("Discovery, 401, proxy, Origin and URL", async () => {
    const unauth = await send();
    assert.equal(unauth.status, 401);
    assert.match(unauth.headers.get("www-authenticate"), /resource_metadata/);
    assert.equal((await send(null, init, { Origin: "https://example.invalid" })).status, 403);
    assert.equal((await send(null, init, { "X-Forwarded-For": "127.0.0.1" })).status, 401);
    assert.equal((await send(null, init, {}, "/mcp?access_token=x")).status, 400);
    assert.equal(
      (await (await fetch(`${url}/.well-known/oauth-protected-resource/mcp`)).json()).resource,
      resource,
    );
    assert.equal(
      (await (await fetch(`${url}/.well-known/oauth-authorization-server`)).json()).issuer,
      issuer,
    );
    assert.equal(box.connections, 0);
  });
  await t.test("Issuer, audience, owner, expiry and scope", async () => {
    for (const patch of [
      { issuer: "x" },
      { audience: "x" },
      { subject: "x" },
      { expired: true },
      { scope: [] },
    ]) {
      const tok = random();
      await db.put("access", tok, client_id, Date.now() + (patch.expired ? -10 : 30000), {
        ...db.claims({ id: client_id }, [scope]),
        ...patch,
      });
      assert.equal((await send(tok)).status, patch.scope ? 403 : 401);
    }
    assert.equal(box.connections, 0);
  });
  await t.test("S256, state, resource, redirect and code replay", async () => {
    for (const p of [
      { redirect_uri: `${codex}x` },
      { resource: "x" },
      { code_challenge_method: "plain" },
      { state: "" },
    ])
      assert.equal((await authorize(p)).status, 400);
    const c = await code();
    assert.equal((await exchange(c, { code_verifier: random() })).status, 400);
    assert.equal((await exchange(c)).status, 400);
    assert.equal((await exchange(await code(), { redirect_uri: `${codex}x` })).status, 400);
    const good = await code();
    assert.equal((await exchange(good)).status, 200);
    assert.equal((await exchange(good)).status, 400);
  });
  await t.test("Form preserves Origin without parameters and rejects null Origin", async () => {
    const page = await authorize();
    assert.equal(page.headers.get("referrer-policy"), "strict-origin");
    const noOrigin = await post("/approve", {});
    assert.equal(noOrigin.status, 403);
    assert.match(await noOrigin.text(), /Browser verification failed/);
    const rejected = await post("/approve", {}, { Origin: "null" });
    assert.equal(rejected.status, 403);
    assert.match(await rejected.text(), /Browser verification failed/);
    assert.equal((await post("/approve", {}, { Origin: "https://example.invalid" })).status, 403);
    assert.equal((await fetch(`${url}/healthz`)).headers.get("referrer-policy"), "no-referrer");
  });
  await t.test("Expired consent is explained without reusing or echoing credentials", async () => {
    await start();
    const page = await authorize();
    const html = await page.text();
    assert.match(html, /within 5 minutes/);
    const nonce = /name="nonce" value="(\w+)"/.exec(html)[1];
    const Cookie = page.headers.get("set-cookie").split(";")[0];
    await pool.query("UPDATE oauth_state SET expires=0 WHERE kind='form'");
    for (const [cookie, status] of [
      ["", 400],
      [Cookie, 403],
    ]) {
      const result = await post(
        "/approve",
        { nonce, key, remember: "yes" },
        { Origin: issuer, Cookie: cookie },
      );
      assert.equal(result.status, status);
      assert.equal(result.headers.has("location"), false);
      assert.equal(result.headers.has("set-cookie"), false);
      const error = await result.text();
      assert.match(error, /within 5 minutes/);
      assert.ok(!error.includes(key) && !error.includes(nonce) && !error.includes("<form"));
    }
    await start();
  });
  await t.test("One owner correction uses a fresh nonce and keeps the original expiry", async () => {
    for (const correct of [false, true]) {
      await start();
      const page = await authorize();
      const Cookie = page.headers.get("set-cookie").split(";")[0];
      const cookie = Cookie.split("=")[1];
      const nonceOf = (html) => /name="nonce" value="(\w+)"/.exec(html)[1];
      const first = nonceOf(await page.text());
      const expires = (await db.load("form", cookie + first)).expires;
      const submit = (nonce, value) =>
        post("/approve", { nonce, key: value, remember: "yes" }, { Origin: issuer, Cookie });
      const wrong = random();
      const r = await submit(first, wrong);
      assert.equal(r.status, 403);
      assert.equal(r.headers.has("location"), false);
      assert.equal(r.headers.has("set-cookie"), false);
      assert.equal(r.headers.get("referrer-policy"), "strict-origin");
      const body = await r.text();
      assert.match(body, /Owner key did not match/);
      assert.ok(!body.includes(wrong) && !body.includes(key));
      const second = nonceOf(body);
      assert.notEqual(first, second);
      assert.deepEqual((await db.load("form", cookie + second)).expires, expires);
      assert.equal((await submit(first, key)).status, 403);
      const last = await submit(second, correct ? key : wrong);
      assert.equal(last.status, correct ? 303 : 403);
      assert.equal(last.headers.has("location"), correct);
      if (!correct) {
        const end = await last.text();
        assert.match(end, /Key not accepted/);
        assert.doesNotMatch(end, /<form/);
      }
    }
    await start();
  });
  await t.test("Remember only by opt-in, require fresh approval, allow revocation", async () => {
    await start();
    const request = async (session = "") => {
      const page = await fetch(`${url}/authorize?${new URLSearchParams(query)}`, {
        headers: { Cookie: session },
      });
      const html = await page.text();
      const nonce = /name="nonce" value="(\w+)"/.exec(html)[1];
      const Cookie = [page.headers.get("set-cookie").split(";")[0], session].filter(Boolean).join("; ");
      return {
        html,
        approve: (extra = {}, cookie = Cookie) =>
          post("/approve", { nonce, ...extra }, { Origin: issuer, Cookie: cookie }),
      };
    };
    const plain = await request();
    assert.match(plain.html, /name="key"/);
    assert.doesNotMatch(plain.html, /name="remember"[^>]*checked/);
    assert.equal((await plain.approve({ key })).headers.has("set-cookie"), false);
    assert.equal((await (await request()).approve()).status, 403);
    const grant = await (await request()).approve({ key, remember: "yes" });
    assert.equal(grant.status, 303);
    const value = grant.headers.get("set-cookie");
    for (const flag of ["HttpOnly", "Secure", "SameSite=Lax", "Max-Age=604800", "Path=/"])
      assert.ok(value.includes(flag));
    const session = value.split(";")[0];
    const again = await request(session);
    assert.doesNotMatch(again.html, /name="key"/);
    assert.equal((await again.approve()).status, 303);
    assert.equal((await again.approve()).status, 403);
    assert.match((await request(`${session.slice(0, -2)}zz`)).html, /name="key"/);
    await start(30000, random());
    assert.match((await request(session)).html, /name="key"/);
    await start();
    const cancel = await (await request(session)).approve({ forget: "yes" });
    assert.equal(cancel.status, 200);
    assert.equal(cancel.headers.has("location"), false);
    assert.match((await request(session)).html, /name="key"/);
    const second = await (await request()).approve({ key, remember: "yes" });
    const expired = second.headers.get("set-cookie").split(";")[0];
    await pool.query("UPDATE oauth_state SET expires=0 WHERE kind='browser'");
    assert.match((await request(expired)).html, /name="key"/);
    assert.match((await request(session)).html, /name="key"/);
    await start();
  });
  await t.test("ChatGPT only allows its registered callback", async () => {
    const params = {
      client_id: "mail-web",
      redirect_uri: "https://chatgpt.com/connector_platform_oauth_redirect",
    };
    assert.equal((await authorize(params)).status, 200);
    assert.equal((await authorize({ ...params, redirect_uri: codex })).status, 400);
    assert.equal((await authorize({ ...params, redirect_uri: `${params.redirect_uri}/` })).status, 400);
  });
  await t.test("Codex callback and repeated resource", async () => {
    for (const [second, status] of [
      [resource, 200],
      ["https://example.invalid", 400],
    ]) {
      const params = new URLSearchParams(query);
      params.append("resource", second);
      assert.equal((await fetch(`${url}/authorize?${params}`)).status, status);
    }
  });
  await t.test("Rotation, replay and family revocation", async () => {
    const a = await issue();
    const initial = await db.load("refresh", a.refresh_token);
    const r = await refresh(a.refresh_token);
    assert.equal(r.status, 200);
    const b = await r.json();
    assert.ok(a.refresh_token !== b.refresh_token);
    assert.equal(initial.expires.getTime(), (await db.load("refresh", b.refresh_token)).expires.getTime());
    assert.equal((await send(a.access_token)).status, 401);
    assert.equal((await send(b.access_token)).status, 200);
    assert.equal((await refresh(a.refresh_token)).status, 400);
    assert.equal((await send(b.access_token)).status, 401);
  });
  await t.test("Concurrent refresh replay", async () => {
    for (let i = 0; i < 24; i++) {
      if (i % 5 === 0) await start();
      const a = await issue();
      const attempts = await Promise.all([refresh(a.refresh_token), refresh(a.refresh_token)]);
      assert.deepEqual(attempts.map((x) => x.status).sort(), [200, 400]);
      const winner = await attempts.find((x) => x.ok).json();
      assert.equal((await send(winner.access_token)).status, 401);
      assert.equal((await refresh(winner.refresh_token)).status, 400);
    }
  });
  await t.test("Masked internal errors and IMAP concurrency", async () => {
    const [a, b] = await Promise.all([db.lease(), db.lease()]);
    assert.equal(await db.lease(), null);
    await a();
    await b();
    const old = box.make;
    box.make = () => {
      throw Error("internal-fixture-detail");
    };
    await start();
    const tok = (await issue()).access_token;
    const r = await send(tok, {
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "list_emails", arguments: {} },
    });
    const payload = await r.json();
    assert.equal(payload.result.isError, true);
    assert.doesNotMatch(JSON.stringify(payload), /internal-fixture/);
    box.make = old;
  });
  const pair = await issue(),
    token = pair.access_token;
  await start();
  await t.test("Restart, handshake, JSON, protocol and status codes", async () => {
    const r = await send(token);
    assert.equal(r.status, 200);
    assert.match(r.headers.get("content-type"), /application\/json/);
    assert.equal((await r.json()).result.protocolVersion, "2025-11-25");
    assert.equal((await send(token, { jsonrpc: "2.0", method: "notifications/initialized" })).status, 202);
    for (const method of ["GET", "DELETE"])
      assert.equal(
        (await fetch(`${url}/mcp`, { method, headers: { Authorization: `Bearer ${token}` } })).status,
        405,
      );
    for (const [h, status] of [
      [{ "MCP-Protocol-Version": "bad" }, 400],
      [{ Accept: "text/html" }, 406],
      [{ "Content-Type": "text/plain" }, 415],
    ])
      assert.equal((await send(token, { jsonrpc: "2.0", id: 1, method: "tools/list" }, h)).status, status);
    assert.equal((await send(token, { x: "x".repeat(34000) })).status, 413);
  });
  await t.test("SDK, strict schemas, four tools and unchanged flags", async () => {
    const client = new Client({ name: "e2e", version: "1.0" });
    const transport = new StreamableHTTPClientTransport(new URL(`${url}/mcp`), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
    });
    try {
      await client.connect(transport);
      const tools = (await client.listTools()).tools;
      assert.equal(tools.length, 4);
      for (const tool of tools) {
        assert.equal(tool.annotations.readOnlyHint, true);
        assert.equal(tool.annotations.destructiveHint, false);
        assert.equal(tool.inputSchema.additionalProperties, false);
        assert.equal(tool.outputSchema.additionalProperties, false);
      }
      const call = (name, args) => client.callTool({ name, arguments: args });
      for (const [name, args] of [
        ["unknown", {}],
        ["list_emails", { url: "x" }],
      ]) {
        let rejected = false;
        try {
          rejected = !!(await call(name, args)).isError;
        } catch {
          rejected = true;
        }
        assert.ok(rejected);
      }
      assert.equal(box.connections, 0);
      const listing = await call("list_emails", {});
      assert.ok(!listing.isError, JSON.stringify(box.commands));
      const row = listing.structuredContent.messages[0];
      assert.equal(row.subject, "Čaj");
      assert.equal(row.seen, false);
      const id = row.id;
      assert.equal(
        (
          await call("search_emails", {
            sender: "test",
            since: "2026-12-29",
            before: "2026-12-30",
            unread: true,
          })
        ).structuredContent.messages[0].id,
        id,
      );
      assert.deepEqual((await call("search_emails", { subject: "missing" })).structuredContent.messages, []);
      for (let i = 0; i < 2; i++) {
        const r = (await call("read_email", { id })).structuredContent;
        assert.match(r.text, /Čitam/);
        assert.match(r.warning, /Untrusted/);
        assert.equal(r.seen, false);
        assert.equal(r.attachments.length, 2);
      }
      for (const bad of ["43:7", "45:5"]) assert.ok((await call("read_email", { id: bad })).isError);
      const get = (attachmentId, format) =>
        call("get_attachment", { id, attachmentId, format, maxBytes: 1048576 });
      assert.ok((await get(2, "text")).isError);
      assert.match((await get(1, "text")).content[1].text, /Žuti čaj/);
      const file = await get(2, "resource");
      assert.ok(!file.isError);
      assert.ok(Buffer.from(file.content[1].resource.blob, "base64").equals(pdf));
      assert.equal(box.seen, false);
      assert.ok(box.commands.some((c) => /^EXAMINE/.test(c)));
      assert.ok(box.commands.some((c) => /BODY\.PEEK/.test(c)));
      assert.ok(
        box.commands.every((c) =>
          /^(CAPABILITY|LOGIN|LIST|LSUB|EXAMINE|UID SEARCH|UID FETCH|LOGOUT|NAMESPACE|ID |NOOP)/.test(c),
        ),
        JSON.stringify(box.commands),
      );
    } finally {
      await client.close();
    }
  });
  await t.test("HTTP timeout and disconnect abort IMAP", async () => {
    await start(250);
    box.hang = true;
    const call = {
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "list_emails", arguments: {} },
    };
    assert.equal((await send(token, call)).status, 504);
    await assert.rejects(send(token, call, {}, "/mcp", AbortSignal.timeout(90)));
    await delay(120);
    assert.equal(box.closed, box.connections);
    box.hang = false;
  });
  await t.test("Client identity comes from registration and OAuth routes have separate limits", async () => {
    await start();
    const marker = "<b>synthetic</b>";
    assert.equal((await authorize({ client_id: marker })).status, 400);
    const page = await authorize({ state: marker });
    const body = await page.text();
    assert.ok(body.includes(client_id) && !body.includes(marker));
    for (const [path, n] of [
      ["/approve", 8],
      ["/token", 60],
    ]) {
      for (let i = 0; i < n; i++)
        assert.equal((await post(path, {}, { Origin: issuer, "X-Forwarded-For": String(i) })).status, 400);
      const blocked = await post(path, {}, { Origin: issuer });
      assert.equal(blocked.status, 429);
      assert.equal(blocked.headers.get("cache-control"), "no-store");
      assert.ok(blocked.headers.has("retry-after"));
    }
    await start();
  });
  await t.test("MCP outer limit rejects requests before bearer lookup", async () => {
    await start();
    let lookups = 0;
    db.load = async () => {
      lookups++;
      return null;
    };
    for (let i = 0; i < 180; i++) assert.equal((await send(random())).status, 401);
    assert.equal((await send(random())).status, 429);
    assert.equal(lookups, 180);
    assert.equal((await fetch(`${url}/healthz`)).status, 200);
    await start();
  });
  await t.test("Rate limit, revocation and new login", async () => {
    await start();
    await pool.query("DELETE FROM oauth_state WHERE kind='rate'");
    for (let i = 0; i < 60; i++)
      assert.equal(
        (await fetch(`${url}/mcp`, { headers: { authorization: `Bearer ${token}` } })).status,
        405,
      );
    assert.equal((await send(token)).status, 429);
    assert.equal((await post("/revoke", { token, client_id })).status, 200);
    await start();
    await pool.query("DELETE FROM oauth_state WHERE kind='rate'");
    assert.equal((await send(token)).status, 401);
    assert.equal((await refresh(pair.refresh_token)).status, 400);
    assert.equal((await send((await issue()).access_token)).status, 200);
  });
});
