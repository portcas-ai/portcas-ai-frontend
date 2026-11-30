import { createHash, timingSafeEqual } from "node:crypto";
import type { Env } from "./shared/env.ts";

type UiEnv = Pick<
  Env,
  | "NODE_ENV"
  | "PORT"
  | "STUDIO_MODE"
  | "API_BASE_URL"
  | "STUDIO_PUBLIC_HOST"
  | "STUDIO_BASIC_AUTH_USER"
  | "STUDIO_BASIC_AUTH_PASSWORD"
  | "STUDIO_ACCESS"
  | "STUDIO_PUBLIC_UNTIL"
  | "STAFF_API_TOKEN"
  | "STAFF_API_TOKENS"
  | "POSTER_MAX_BYTES"
  | "SUPPLEMENTARY_TEXT_MAX_CHARACTERS"
  | "SUPPLEMENTARY_LINK_MAX_COUNT"
  | "SUPPLEMENTARY_URL_MAX_CHARACTERS"
  | "SUPPLEMENTARY_ALLOWED_HOSTS"
  | "SUPPLEMENTARY_URL_POLICY"
  | "PIPELINE_WORKER_ENABLED"
>;

type Options = {
  env: UiEnv;
  assets: ReadonlyMap<string, Blob>;
  forward?: (request: Request) => Promise<Response>;
  /** Current time in ms; injectable so tests can cross STUDIO_PUBLIC_UNTIL. */
  now?: () => number;
};

const securityHeaders = {
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' blob: http: https:",
    "connect-src 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "form-action 'self'",
  ].join("; "),
};

function error(status: number, code: string, message: string) {
  return Response.json(
    { status: false, error: { code, message } },
    { status, headers: securityHeaders },
  );
}

const digest = (value: string) => createHash("sha256").update(value).digest();

type Access = {
  hosts: readonly string[];
  /** null: same origin as the request URL (local). Hosted: the public https origin. */
  origin: string | null;
  /** false: local, no login. true: hosted, a login is needed outside the public window. */
  loginRequired: boolean;
  /** Expected `Authorization` header for Basic Auth; null when no password is configured. */
  basicAuth: string | null;
  /** Hosted public access ends at this time (ms since epoch); null when there is none. */
  publicUntil: number | null;
};

function accessFor(env: UiEnv): { apiOrigin: URL; access: Access } {
  if (env.STUDIO_MODE === "hosted") {
    const { API_BASE_URL: api, STUDIO_PUBLIC_HOST: host, STUDIO_BASIC_AUTH_PASSWORD: password } =
      env;
    const publicUntil =
      env.STUDIO_ACCESS === "public" ? (env.STUDIO_PUBLIC_UNTIL?.getTime() ?? null) : null;
    if (!api || !host || (publicUntil === null && !password)) {
      throw new Error("Hosted Studio requires API_BASE_URL, STUDIO_PUBLIC_HOST and a password");
    }
    const credentials = password
      ? Buffer.from(`${env.STUDIO_BASIC_AUTH_USER}:${password}`).toString("base64")
      : null;
    return {
      apiOrigin: new URL(api),
      // TLS ends at the hosting proxy, so the request URL is http while the browser's Origin is https.
      access: {
        hosts: [host],
        origin: `https://${host}`,
        loginRequired: true,
        basicAuth: credentials === null ? null : `Basic ${credentials}`,
        publicUntil,
      },
    };
  }
  if (env.NODE_ENV !== "development") {
    throw new Error("Manual test UI requires NODE_ENV=development");
  }
  const apiOrigin = new URL("http://127.0.0.1");
  apiOrigin.port = String(env.PORT);
  return {
    apiOrigin,
    access: {
      hosts: ["127.0.0.1", "localhost"],
      origin: null,
      loginRequired: false,
      basicAuth: null,
      publicUntil: null,
    },
  };
}

/**
 * Local mode: loopback-only development companion. Hosted mode: one public host, every request
 * behind Basic Auth, except before STUDIO_PUBLIC_UNTIL with STUDIO_ACCESS=public. After that
 * time it asks for the password again, or refuses everyone when none is set. Either way the
 * staff credential never enters browser assets or responses.
 */
export function createManualTestUi({ env, assets, forward = fetch, now = Date.now }: Options) {
  const { apiOrigin, access } = accessFor(env);
  const hosted = env.STUDIO_MODE === "hosted";
  const token = Object.values(env.STAFF_API_TOKENS)[0] ?? env.STAFF_API_TOKEN;
  const expectedAuth = access.basicAuth === null ? null : digest(access.basicAuth);

  return async (request: Request): Promise<Response> => {
    const url = new URL(request.url);
    // Reject DNS rebinding and cross-origin calls to the privileged proxy.
    if (!access.hosts.includes(url.hostname)) {
      return error(403, "LOCAL_ONLY", "เปิดหน้าทดสอบจากเครื่องนี้เท่านั้น");
    }
    // Checked per request, so a long-running server still re-locks when the demo window ends.
    const openToPublic = access.publicUntil !== null && now() < access.publicUntil;
    if (
      access.loginRequired &&
      !openToPublic &&
      (expectedAuth === null ||
        !timingSafeEqual(digest(request.headers.get("Authorization") ?? ""), expectedAuth))
    ) {
      const response = error(401, "LOGIN_REQUIRED", "กรุณาเข้าสู่ระบบเพื่อใช้ PorTCAS Studio");
      response.headers.set("WWW-Authenticate", 'Basic realm="PorTCAS Studio", charset="UTF-8"');
      return response;
    }
    const origin = request.headers.get("Origin");
    if (origin !== null && origin !== (access.origin ?? url.origin)) {
      return error(403, "ORIGIN_REJECTED", "คำขอไม่ได้มาจากหน้าทดสอบนี้");
    }

    const asset = assets.get(url.pathname);
    if (request.method === "GET" && asset) {
      return new Response(asset, { headers: securityHeaders });
    }
    if (request.headers.get("X-Manual-Test") !== "1") {
      return error(403, "LOCAL_ONLY", "กรุณาใช้หน้าทดสอบในเครื่อง");
    }
    if (request.method === "GET" && url.pathname === "/api/config") {
      return Response.json(
        {
          posterMaxBytes: env.POSTER_MAX_BYTES,
          textMaxCharacters: env.SUPPLEMENTARY_TEXT_MAX_CHARACTERS,
          linkMaxCount: env.SUPPLEMENTARY_LINK_MAX_COUNT,
          urlMaxCharacters: env.SUPPLEMENTARY_URL_MAX_CHARACTERS,
          allowedHosts: env.SUPPLEMENTARY_ALLOWED_HOSTS,
          urlPolicy: env.SUPPLEMENTARY_URL_POLICY,
          workerEnabled: env.PIPELINE_WORKER_ENABLED,
        },
        { headers: securityHeaders },
      );
    }

    const path = url.pathname;
    const { method } = request;
    const runPath = /^\/api\/workflow-runs\/[0-9a-f-]{36}(?:\/extraction)?$/i;
    const runActionPath = /^\/api\/workflow-runs\/[0-9a-f-]{36}\/(?:restart|generate)$/i;
    const reviewContextPath = /^\/api\/hitl\/[0-9a-f-]{36}$/i;
    const reviewPath = /^\/api\/hitl\/[0-9a-f-]{36}\/review$/i;
    const draftPath = /^\/api\/hitl\/[0-9a-f-]{36}\/draft$/i;
    const insightPath = /^\/api\/insights\/[0-9a-f-]{36}$/i;
    const isPublic =
      method === "GET" && (path === "/api/insights/search" || insightPath.test(path));
    const canRead =
      method === "GET" &&
      (["/api/workflow-runs", "/api/hitl/pending"].includes(path) ||
        runPath.test(path) ||
        reviewContextPath.test(path));
    const canWrite =
      (method === "POST" &&
        (path === "/api/posters" || reviewPath.test(path) || runActionPath.test(path))) ||
      (method === "PATCH" && draftPath.test(path)) ||
      (method === "DELETE" && reviewContextPath.test(path));
    const apiPath =
      method === "GET" && path === "/api/health"
        ? "/health"
        : isPublic || canRead || canWrite
          ? path.replace(/^\/api\//, "/v1/") + url.search
          : null;
    if (apiPath === null) return error(404, "NOT_FOUND", "ไม่พบหน้าหรือคำสั่งนี้");

    const headers = new Headers();
    if (canRead || canWrite) headers.set("Authorization", `Bearer ${token}`);
    for (const name of ["Content-Type", "Idempotency-Key"]) {
      const value = request.headers.get(name);
      if (value !== null) headers.set(name, value);
    }
    try {
      const upstream = await forward(
        new Request(new URL(apiPath, apiOrigin).toString(), {
          method: request.method,
          headers,
          body: method === "POST" || method === "PATCH" ? await request.arrayBuffer() : undefined,
          redirect: "error",
          signal: AbortSignal.any([request.signal, AbortSignal.timeout(60_000)]),
        }),
      );
      const responseHeaders = new Headers(securityHeaders);
      for (const name of ["Content-Type", "Retry-After"]) {
        const value = upstream.headers.get(name);
        if (value !== null) responseHeaders.set(name, value);
      }
      return new Response(upstream.body, {
        status: upstream.status,
        headers: responseHeaders,
      });
    } catch {
      return hosted
        ? error(502, "API_UNAVAILABLE", "เชื่อมต่อ API ไม่ได้ อาจกำลังเริ่มทำงาน ลองใหม่อีกครั้งในอีกสักครู่")
        : error(502, "API_UNAVAILABLE", "เชื่อมต่อ API ไม่ได้ ตรวจว่าเปิด bun run dev แล้ว");
    }
  };
}
