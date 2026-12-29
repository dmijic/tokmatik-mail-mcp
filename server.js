async function start() {
  const { config: env } = await import("./dist/config.js");

  const { default: mysql } = await import("mysql2/promise");
  const { application } = await import("./dist/app.js");
  const { State, schema } = await import("./dist/auth.js");
  let state = null;
  if (env.DB_NAME && env.DB_USER && env.DB_PASSWORD) {
    const pool = mysql.createPool({
      host: "127.0.0.1",
      port: 3306,
      user: env.DB_USER,
      database: env.DB_NAME,
      password: env.DB_PASSWORD,
      connectionLimit: 4,
      queueLimit: 8,
      connectTimeout: 4000,
    });
    try {
      try {
        await pool.query("SELECT digest FROM oauth_state LIMIT 0");
      } catch (e) {
        if (e.code !== "ER_NO_SUCH_TABLE") throw e;
        await pool.query(schema);
      }
      console.log("storage ready");
      state = new State(pool);
    } catch {
      await pool.end();
      console.error("storage unavailable");
    }
  }
  const http = application(state, env.OWNER_KEY ?? "").listen(Number(env.PORT), "127.0.0.1", () =>
    console.log("listening", Number(env.PORT)),
  );
  http.requestTimeout = 30000;
  http.headersTimeout = 10000;
  http.keepAliveTimeout = 3000;
}
start().catch(() => {
  console.error("startup failed");
  process.exitCode = 1;
});
