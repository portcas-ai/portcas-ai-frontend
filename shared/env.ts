import { z } from "zod";

const confidence = z.coerce.number().min(0).max(1);
const optionalPrice = z.preprocess(
  (value) => (value === "" ? undefined : value),
  z.coerce.number().nonnegative().optional(),
);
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
const allowedHosts = z.preprocess(
  (value) =>
    typeof value === "string"
      ? value
          .split(",")
          .map((host) => host.trim().toLowerCase())
          .filter(Boolean)
      : (value ?? []),
  z
    .array(
      z
        .string()
        .max(253)
        .regex(/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/),
    )
    .transform((hosts) => [...new Set(hosts)]),
);

export const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(3000),
  MANUAL_TEST_UI_PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
  STAFF_API_TOKEN: z.string().min(1),
  STAFF_API_TOKENS: staffTokens,
  POSTER_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(20),
  POSTER_RATE_LIMIT_WINDOW_SECONDS: z.coerce.number().int().positive().max(86_400).default(60),
  INSIGHT_SEARCH_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(60),
  INSIGHT_SEARCH_RATE_LIMIT_WINDOW_SECONDS: z.coerce
    .number()
    .int()
    .positive()
    .max(86_400)
    .default(60),
  INSIGHT_SEARCH_TRUSTED_PROXY_IP: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.union([z.ipv4(), z.ipv6()]).optional(),
  ),
  POSTER_MAX_BYTES: z.coerce.number().int().positive().default(10_485_760),
  POSTER_UPLOAD_TIMEOUT_MS: z.coerce.number().int().positive().max(2_147_483_647).default(10_000),
  POSTER_READ_TIMEOUT_MS: z.coerce.number().int().positive().max(2_147_483_647).default(5_000),

  AI_PROVIDER: z.literal("portcas").optional(),
  PORTCAS_AI_BASE_URL: z.url().optional(),
  PORTCAS_LLM_KEY: z.string().min(1).optional(),
  MODEL_NAME: z.string().min(1).optional(),
  PORTCAS_VISION_MODEL: z.string().min(1).optional(),
  PORTCAS_EMBEDDING_MODEL: z.string().min(1).optional(),
  PORTCAS_SEARCH_ENABLED: z.stringbool().default(false),
  PORTCAS_SEARCH_MODEL: z.string().trim().min(1).optional(),
  AI_TIMEOUT_MS: z.coerce.number().int().positive().max(2_147_483_647).default(20_000),
  AI_MAX_OUTPUT_TOKENS: z.coerce.number().int().positive().default(4_096),
  AI_INPUT_USD_PER_MILLION: optionalPrice,
  AI_OUTPUT_USD_PER_MILLION: optionalPrice,
  AI_CACHED_INPUT_USD_PER_MILLION: optionalPrice,
  AI_EMBEDDING_INPUT_USD_PER_MILLION: optionalPrice,

  DATABASE_URL: z.url(),
  REDIS_URL: z.url(),
  S3_ENDPOINT: z.url(),
  S3_PUBLIC_ENDPOINT: z.url().optional(),
  S3_REGION: z.string().min(1),
  S3_BUCKET: z.string().min(1),
  S3_ACCESS_KEY_ID: z.string().min(1),
  S3_SECRET_ACCESS_KEY: z.string().min(1),
  POSTER_SIGNED_URL_TTL_SECONDS: z.coerce.number().int().positive().max(604_800),

  EXTRACTION_CONFIDENCE_THRESHOLD: confidence,
  // Default 0.85, agreed with the PO on 2026-11-06 as a baseline; revisit with real posters.
  MATCH_SIMILARITY_THRESHOLD: confidence.default(0.85),
  // Default 3 (matches the SAD retry budget), agreed with the PO on 2026-11-06.
  EXTRACTION_ATTEMPT_LIMIT: z.coerce.number().int().min(1).max(10).default(3),
  GENERATION_CONFIDENCE_THRESHOLD: confidence,
  TIER_CONFIDENCE_THRESHOLD: z.preprocess(
    (value) => (typeof value === "string" && !value.trim() ? Number.NaN : value),
    confidence.default(0.8),
  ),

  QUEUE_LOCK_DURATION_MS: z.coerce.number().int().positive().default(30_000),
  QUEUE_DISPATCH_TIMEOUT_MS: z.coerce.number().int().positive().max(2_147_483_647).default(5_000),
  QUEUE_RECOVERY_INTERVAL_MS: z.coerce.number().int().positive().max(2_147_483_647).default(5_000),
  WORKER_FAST_CONCURRENCY: z.coerce.number().int().positive().default(5),
  WORKER_SLOW_CONCURRENCY: z.coerce.number().int().positive().default(1),
  // stringbool, not coerce.boolean: "false" must parse as false.
  PIPELINE_WORKER_ENABLED: z.stringbool().default(false),
  RESEARCH_REQUEST_CAP: z.coerce.number().int().positive().default(10),

  SUPPLEMENTARY_TEXT_MAX_CHARACTERS: z.coerce.number().int().positive().default(10_000),
  SUPPLEMENTARY_LINK_MAX_COUNT: z.coerce.number().int().positive().default(5),
  SUPPLEMENTARY_URL_MAX_CHARACTERS: z.coerce.number().int().positive().default(2_048),
  SUPPLEMENTARY_URL_POLICY: z.enum(["public", "allowlist"]).default("public"),
  SUPPLEMENTARY_ALLOWED_HOSTS: allowedHosts,
  SUPPLEMENTARY_FETCH_TIMEOUT_MS: z.coerce.number().int().positive().default(10_000),
  SUPPLEMENTARY_FETCH_MAX_BYTES: z.coerce.number().int().positive().default(1_048_576),
  SUPPLEMENTARY_FETCH_MAX_REDIRECTS: z.coerce.number().int().nonnegative().default(3),
  SUPPLEMENTARY_FETCH_MAX_TEXT_CHARACTERS: z.coerce.number().int().positive().default(50_000),
  SUPPLEMENTARY_FETCH_INTERVAL_MS: z.coerce.number().int().positive().default(1_000),
  SUPPLEMENTARY_CONTEXT_MAX_CHARACTERS: z.coerce.number().int().positive().default(300_000),
  TIER_CONTEXT_MAX_CHUNKS: z.coerce.number().int().positive().max(20).default(3),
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
