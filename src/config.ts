import { z } from "zod";

const name = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/);
const hostname = z
  .string()
  .max(253)
  .regex(/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/);
const port = z
  .string()
  .regex(/^[1-9]\d{0,4}$/)
  .transform(Number)
  .pipe(z.int().max(65535));
const optional = z.string().max(1024).default("");
const settings = z
  .object({
    PORT: port.default(3000),
    UI_LANGUAGE: z.enum(["en", "hr"]).default("en"),
    MCP_PUBLIC_URL: z.string().refine((value) => {
      try {
        const url = new URL(value);
        return hostname.safeParse(url.hostname).success && value === `https://${url.hostname}/mcp`;
      } catch {
        return false;
      }
    }),
    OWNER_ID: name,
    OWNER_KEY: optional.refine((k) => !k || (k.length >= 32 && k.length <= 128 && k.trim() === k)),
    CODEX_CLIENT_ID: name,
    CHATGPT_CLIENT_ID: name,
    CODEX_REDIRECT_URI: z
      .string()
      .regex(/^http:\/\/127\.0\.0\.1:[1-9]\d{3,4}\/callback(?:\/[\w-]{1,128})?$/)
      .refine((v) => {
        try {
          const n = Number(new URL(v).port);
          return n >= 1024 && n <= 65535;
        } catch {
          return false;
        }
      }),
    DB_NAME: optional,
    DB_USER: optional,
    DB_PASSWORD: optional,
    IMAP_HOST: hostname,
    IMAP_PORT: port.default(993),
    IMAP_USER: z
      .string()
      .min(1)
      .max(320)
      .regex(/^[^\x00-\x1f\x7f]+$/),
    IMAP_PASSWORD: optional,
  })
  .refine((v) => v.CODEX_CLIENT_ID !== v.CHATGPT_CLIENT_ID);
export function readConfig(env: NodeJS.ProcessEnv) {
  const result = settings.safeParse(env);
  if (!result.success || env.DEBUG || env.NODE_DEBUG || env.NODE_TLS_REJECT_UNAUTHORIZED === "0")
    throw new Error("Invalid configuration");
  return Object.freeze(result.data);
}
export const config = readConfig(process.env);
