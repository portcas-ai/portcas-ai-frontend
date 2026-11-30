import type { Env } from "./shared/env.ts";

type UiEnv = Pick<
  Env,
  | "NODE_ENV"
  | "PORT"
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

/** Loopback-only development companion. Credentials never enter browser assets or responses. */
export function createManualTestUi({ env, assets, forward = fetch }: Options) {
  if (env.NODE_ENV !== "development") {
    throw new Error("Manual test UI requires NODE_ENV=development");
  }
  const token = Object.values(env.STAFF_API_TOKENS)[0] ?? env.STAFF_API_TOKEN;
  const apiOrigin = new URL("http://127.0.0.1");
  apiOrigin.port = String(env.PORT);

  return async (request: Request): Promise<Response> => {
    const url = new URL(request.url);
    // Reject DNS rebinding and cross-origin calls to the privileged local proxy.
    if (!["127.0.0.1", "localhost"].includes(url.hostname)) {
      return error(403, "LOCAL_ONLY", "เปิดหน้าทดสอบจากเครื่องนี้เท่านั้น");
    }
    const origin = request.headers.get("Origin");
    if (origin !== null && origin !== url.origin) {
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
      return error(502, "API_UNAVAILABLE", "เชื่อมต่อ API ไม่ได้ ตรวจว่าเปิด bun run dev แล้ว");
    }
  };
}
