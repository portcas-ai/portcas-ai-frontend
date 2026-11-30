import { z } from "zod";

// Only what the Studio server itself reads. The backend owns its own, much larger schema. Keep
// POSTER_MAX_BYTES and SUPPLEMENTARY_* equal to the backend's values so the form limits agree.
const blankAsUndefined = (value: unknown) => (value === "" ? undefined : value);
/** Longest public window STUDIO_PUBLIC_UNTIL may open, counted from server start. */
export const MAX_PUBLIC_DAYS = 31;
const staffTokens = z.preprocess(
  (value) => {
    if (value === undefined || value === "") return {};
    if (typeof value !== "string") return value;
    try {
      return JSON.parse(value) as unknown;
    } catch {
      return null;
    }
  },
  z
    .record(z.uuid(), z.string().min(1))
    .refine(
      (tokens) => new Set(Object.values(tokens)).size === Object.keys(tokens).length,
      "Staff tokens must be distinct",
    ),
);
const hostname = z
  .string()
  .max(253)
  .regex(/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/);
const allowedHosts = z.preprocess(
  (value) =>
    typeof value === "string"
      ? value
          .split(",")
          .map((host) => host.trim().toLowerCase())
          .filter(Boolean)
      : (value ?? []),
  z.array(hostname).transform((hosts) => [...new Set(hosts)]),
);

export const envSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    // local: the API's port on this machine. hosted: the Studio's own listen port (Render sets it).
    PORT: z.coerce.number().int().positive().default(3000),
    MANUAL_TEST_UI_PORT: z.coerce.number().int().min(1).max(65535).default(3001),
    STAFF_API_TOKEN: z.string().min(1),
    STAFF_API_TOKENS: staffTokens,
    POSTER_MAX_BYTES: z.coerce.number().int().positive().default(10_485_760),
    // stringbool, not coerce.boolean: "false" must parse as false.
    PIPELINE_WORKER_ENABLED: z.stringbool().default(false),
    SUPPLEMENTARY_TEXT_MAX_CHARACTERS: z.coerce.number().int().positive().default(10_000),
    SUPPLEMENTARY_LINK_MAX_COUNT: z.coerce.number().int().positive().default(5),
    SUPPLEMENTARY_URL_MAX_CHARACTERS: z.coerce.number().int().positive().default(2_048),
    SUPPLEMENTARY_URL_POLICY: z.enum(["public", "allowlist"]).default("public"),
    SUPPLEMENTARY_ALLOWED_HOSTS: allowedHosts,

    // local (default): loopback-only development companion. hosted: one public host behind Basic Auth.
    STUDIO_MODE: z.enum(["local", "hosted"]).default("local"),
    API_BASE_URL: z.preprocess(blankAsUndefined, z.url().optional()),
    STUDIO_PUBLIC_HOST: z.preprocess(
      (value) => (typeof value === "string" ? value.trim().toLowerCase() || undefined : value),
      hostname.optional(),
    ),
    STUDIO_BASIC_AUTH_USER: z.preprocess(
      blankAsUndefined,
      z
        .string()
        .regex(/^[^:]+$/, "must not contain ':'")
        .default("portcas"),
    ),
    STUDIO_BASIC_AUTH_PASSWORD: z.preprocess(blankAsUndefined, z.string().min(16).optional()),
    // hosted only. password (default): Basic Auth on every request. public: no login until
    // STUDIO_PUBLIC_UNTIL, so anyone who can reach the host acts as the configured staff member.
    // Meant for a demo: afterwards the Studio asks for the password again (or locks if none is set).
    STUDIO_ACCESS: z.enum(["password", "public"]).default("password"),
    // When public access ends: an ISO date (00:00 UTC that day) or date-time with offset.
    STUDIO_PUBLIC_UNTIL: z.preprocess(
      blankAsUndefined,
      z
        .union([z.iso.date(), z.iso.datetime({ offset: true })])
        .transform((value) => new Date(value))
        .optional(),
    ),
  })
  .superRefine((env, ctx) => {
    if (env.STUDIO_MODE !== "hosted") return;
    if (!env.API_BASE_URL) {
      ctx.addIssue({ code: "custom", path: ["API_BASE_URL"], message: "required when hosted" });
    } else {
      const api = new URL(env.API_BASE_URL);
      if (api.protocol !== "https:" || api.pathname !== "/" || api.search || api.username) {
        ctx.addIssue({
          code: "custom",
          path: ["API_BASE_URL"],
          message: "must be an https origin without path, query or credentials when hosted",
        });
      }
    }
    if (!env.STUDIO_PUBLIC_HOST) {
      ctx.addIssue({
        code: "custom",
        path: ["STUDIO_PUBLIC_HOST"],
        message: "required when hosted",
      });
    }
    if (env.STUDIO_ACCESS === "public") {
      if (!env.STUDIO_PUBLIC_UNTIL) {
        ctx.addIssue({
          code: "custom",
          path: ["STUDIO_PUBLIC_UNTIL"],
          message: "required with STUDIO_ACCESS=public, so public access always ends",
        });
      } else if (env.STUDIO_PUBLIC_UNTIL.getTime() > Date.now() + MAX_PUBLIC_DAYS * 86_400_000) {
        ctx.addIssue({
          code: "custom",
          path: ["STUDIO_PUBLIC_UNTIL"],
          message: `must be at most ${MAX_PUBLIC_DAYS} days ahead`,
        });
      }
    }
    if (env.STUDIO_ACCESS === "password" && !env.STUDIO_BASIC_AUTH_PASSWORD) {
      ctx.addIssue({
        code: "custom",
        path: ["STUDIO_BASIC_AUTH_PASSWORD"],
        message: "required when hosted with STUDIO_ACCESS=password (at least 16 characters)",
      });
    }
  });

export type Env = z.infer<typeof envSchema>;

export function parseEnv(source: Record<string, string | undefined>): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    const issues = result.error.issues
      .map((issue) => `  - ${issue.path.join(".")}: ${issue.message}`)
      .join("\n");
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  return result.data;
}

let cached: Env | undefined;

/** Lazily validated environment. Call from entrypoints, never at module top level of libraries. */
export function getEnv(): Env {
  cached ??= parseEnv(process.env);
  return cached;
}
