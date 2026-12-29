import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import mysql from "mysql2/promise";
export async function temporaryDatabase(t) {
  const dir = mkdtempSync("/tmp/tkm-");
  const socketPath = `${dir}/db.sock`;
  execFileSync(
    "mariadb-install-db",
    ["--no-defaults", `--datadir=${dir}`, "--auth-root-authentication-method=normal", "--skip-test-db"],
    { stdio: "pipe" },
  );
  const sql = spawn(
    "mariadbd",
    [
      "--no-defaults",
      `--datadir=${dir}`,
      "--skip-networking",
      `--socket=${socketPath}`,
      `--pid-file=${dir}/pid`,
    ],
    { stdio: "ignore" },
  );
  const exit = new Promise((resolve) => sql.once("exit", resolve));
  t.after(async () => {
    sql.kill();
    await exit;
    rmSync(dir, { recursive: true, force: true });
  });
  const pool = mysql.createPool({ socketPath, user: "root", connectionLimit: 2 });
  for (let i = 0; i < 100; i++) {
    try {
      await pool.query("CREATE DATABASE tokmatik");
      break;
    } catch {
      await delay(60);
    }
  }
  await pool.end();
  const db = mysql.createPool({ socketPath, user: "root", database: "tokmatik", connectionLimit: 3 });
  t.after(async () => db.end());
  return db;
}
