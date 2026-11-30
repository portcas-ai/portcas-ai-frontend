import { expect, test } from "bun:test";
import { parseEnv } from "../shared/env.ts";
import { createManualTestUi } from "../app.ts";

const env = parseEnv({
  NODE_ENV: "development",
  STAFF_API_TOKEN: "local-proxy-secret",
  DATABASE_URL: "postgres://unused/unused",
  REDIS_URL: "redis://unused",
  S3_ENDPOINT: "https://storage.invalid",
  S3_REGION: "unused",
  S3_BUCKET: "unused",
  S3_ACCESS_KEY_ID: "unused",
  S3_SECRET_ACCESS_KEY: "unused",
  POSTER_SIGNED_URL_TTL_SECONDS: "60",
  EXTRACTION_CONFIDENCE_THRESHOLD: "0.5",
  GENERATION_CONFIDENCE_THRESHOLD: "0.5",
});
const assets = new Map([["/", new Blob(["<html>local UI</html>"], { type: "text/html" })]]);

test("manual UI refuses production", () => {
  expect(() => createManualTestUi({ env: { ...env, NODE_ENV: "production" }, assets })).toThrow();
});

test("local proxy rejects foreign hosts, origins and requests without the UI header", async () => {
  let forwarded = 0;
  const handle = createManualTestUi({
    env,
    assets,
    forward: async () => {
      forwarded++;
      return Response.json({ status: true });
    },
  });
  for (const request of [
    new Request("http://foreign.invalid:3001/api/posters", { method: "POST" }),
    new Request("http://127.0.0.1:3001/api/posters", {
      method: "POST",
      headers: { Origin: "https://foreign.invalid", "X-Manual-Test": "1" },
    }),
    new Request("http://127.0.0.1:3001/api/health"),
  ])
    expect((await handle(request)).status).toBe(403);
  expect(forwarded).toBe(0);
});

test("public config contains limits and no bearer credentials", async () => {
  const handle = createManualTestUi({
    env: { ...env, STAFF_API_TOKENS: { "00000000-0000-4000-8000-000000000001": "mapped-secret" } },
    assets,
  });
  const response = await handle(
    new Request("http://127.0.0.1:3001/api/config", { headers: { "X-Manual-Test": "1" } }),
  );
  const text = await response.text();
  expect(text).toContain("posterMaxBytes");
  expect(JSON.parse(text)).toMatchObject({ urlPolicy: "public", allowedHosts: [] });
  expect(text).not.toContain(env.STAFF_API_TOKEN);
  expect(text).not.toContain("mapped-secret");
  expect(response.headers.get("Cache-Control")).toBe("no-store");
});

test("proxy injects mapped staff token, preserves multipart, key and retry timing", async () => {
  const body = new FormData();
  body.append("poster", new Blob(["synthetic bytes"], { type: "image/png" }), "synthetic.png");
  let captured: Request | undefined;
  const handle = createManualTestUi({
    env: { ...env, STAFF_API_TOKENS: { "00000000-0000-4000-8000-000000000001": "mapped-secret" } },
    assets,
    forward: async (request) => {
      captured = request;
      const form = await request.formData();
      expect(await (form.get("poster") as File).text()).toBe("synthetic bytes");
      return Response.json(
        { status: false, error: { code: "RATE_LIMITED", message: "wait" } },
        {
          status: 429,
          headers: {
            "Retry-After": "7",
            Authorization: "Bearer mapped-secret",
            "Set-Cookie": "session=mapped-secret; HttpOnly",
            "WWW-Authenticate": "Bearer mapped-secret",
          },
        },
      );
    },
  });
  const response = await handle(
    new Request("http://127.0.0.1:3001/api/posters", {
      method: "POST",
      body,
      headers: {
        Origin: "http://127.0.0.1:3001",
        "X-Manual-Test": "1",
        "Idempotency-Key": "same-key",
        Authorization: "Bearer untrusted",
      },
    }),
  );
  expect(captured?.url).toBe("http://127.0.0.1:3000/v1/posters");
  expect(captured?.headers.get("Authorization")).toBe("Bearer mapped-secret");
  expect(captured?.headers.get("Idempotency-Key")).toBe("same-key");
  expect(captured?.redirect).toBe("error");
  expect(response.status).toBe(429);
  expect(response.headers.get("Retry-After")).toBe("7");
  expect(response.headers.get("Content-Type")).toContain("application/json");
  for (const name of ["Authorization", "Set-Cookie", "WWW-Authenticate"])
    expect(response.headers.get(name)).toBeNull();
  expect(await response.json()).toEqual({
    status: false,
    error: { code: "RATE_LIMITED", message: "wait" },
  });
});

test("proxy only forwards implemented manual test routes and sanitizes network failures", async () => {
  const handle = createManualTestUi({
    env,
    assets,
    forward: async () => {
      throw new Error("private connection detail");
    },
  });
  const headers = { "X-Manual-Test": "1" };
  expect(
    (await handle(new Request("http://127.0.0.1:3001/api/hitl/unknown", { headers }))).status,
  ).toBe(404);
  const response = await handle(new Request("http://127.0.0.1:3001/api/health", { headers }));
  expect(response.status).toBe(502);
  expect(await response.text()).not.toContain("private connection detail");
});

test("polling preserves validated fields and the unfinished extraction-gate status", async () => {
  const runId = "00000000-0000-4000-8000-000000000002";
  const sourceId = "00000000-0000-4000-8000-000000000003";
  const payload = {
    status: true,
    data: {
      runId,
      status: "FAILED",
      currentStage: "evalExtraction",
      failedStage: "evalExtraction",
      failure: { stage: "evalExtraction", code: "NOT_IMPLEMENTED" },
      competition: { title: "Synthetic competition" },
      fieldEvidence: { title: [{ sourceId }] },
      sources: [{ id: sourceId, type: "poster", contentStatus: "available" }],
    },
  };
  const handle = createManualTestUi({
    env: { ...env, PORT: 3100 },
    assets,
    forward: async (request) => {
      expect(request.method).toBe("GET");
      expect(request.url).toBe(`http://127.0.0.1:3100/v1/workflow-runs/${runId}`);
      expect(request.headers.get("Authorization")).toBe(`Bearer ${env.STAFF_API_TOKEN}`);
      return Response.json(payload);
    },
  });
  const response = await handle(
    new Request(`http://127.0.0.1:3001/api/workflow-runs/${runId}`, {
      headers: { "X-Manual-Test": "1" },
    }),
  );
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual(payload);
});

test("proxy forwards a published-insight read and rejects unknown insight methods or ids", async () => {
  const insightId = "00000000-0000-4000-8000-000000000101";
  const forwarded: string[] = [];
  const handle = createManualTestUi({
    env,
    assets,
    forward: async (request) => {
      forwarded.push(`${request.method} ${request.url}`);
      return Response.json({ status: true, data: { id: insightId } });
    },
  });
  const headers = { "X-Manual-Test": "1" };
  const response = await handle(
    new Request(`http://127.0.0.1:3001/api/insights/${insightId}`, { headers }),
  );
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ status: true, data: { id: insightId } });
  for (const path of ["/api/insights/not-a-uuid"]) {
    expect((await handle(new Request(`http://127.0.0.1:3001${path}`, { headers }))).status).toBe(
      404,
    );
  }
  expect(
    (
      await handle(
        new Request(`http://127.0.0.1:3001/api/insights/${insightId}`, {
          method: "POST",
          headers,
        }),
      )
    ).status,
  ).toBe(404);
  expect(forwarded).toEqual([`GET http://127.0.0.1:3000/v1/insights/${insightId}`]);
});

test("dashboard forwards pagination and review, and keeps search public", async () => {
  const runId = "00000000-0000-4000-8000-000000000101";
  const requests: Request[] = [];
  const handle = createManualTestUi({
    env,
    assets,
    forward: async (request) => {
      requests.push(request);
      return Response.json({ status: true, data: [], meta: { nextCursor: "next" } });
    },
  });
  const headers = { "X-Manual-Test": "1", "Content-Type": "application/json" };
  const review = { decision: "REJECTED", routeTo: "extract", notes: "Verify the date" };
  for (const [path, body] of [
    ["/workflow-runs?status=FAILED&cursor=current", undefined],
    ["/hitl/pending?limit=8", undefined],
    [`/hitl/${runId}`, undefined],
    [`/hitl/${runId}/review`, JSON.stringify(review)],
    ["/insights/search?q=Robotics%20OR%20Science", undefined],
  ] as const) {
    const response = await handle(
      new Request(`http://127.0.0.1:3001/api${path}`, {
        method: body === undefined ? "GET" : "POST",
        headers,
        body,
      }),
    );
    expect(response.status).toBe(200);
    const upstream = requests.at(-1);
    expect(upstream?.url).toBe(`http://127.0.0.1:3000/v1${path}`);
    expect(upstream?.headers.get("Authorization")).toBe(
      path.startsWith("/insights") ? null : `Bearer ${env.STAFF_API_TOKEN}`,
    );
    if (body) expect(await upstream?.json()).toEqual(review);
  }
});

const hostedEnv = parseEnv({
  NODE_ENV: "production",
  STUDIO_MODE: "hosted",
  PORT: "10000",
  STAFF_API_TOKEN: "hosted-proxy-secret",
  API_BASE_URL: "https://api.example.test",
  STUDIO_PUBLIC_HOST: "studio.example.test",
  STUDIO_BASIC_AUTH_USER: "demo",
  STUDIO_BASIC_AUTH_PASSWORD: "synthetic-password-0123",
});
const login = `Basic ${Buffer.from("demo:synthetic-password-0123").toString("base64")}`;

test("hosted mode requires its API origin, public host and a long password", () => {
  const base = { NODE_ENV: "production", STUDIO_MODE: "hosted", STAFF_API_TOKEN: "x" };
  expect(() => parseEnv(base)).toThrow(/API_BASE_URL[\s\S]*STUDIO_PUBLIC_HOST[\s\S]*PASSWORD/);
  for (const API_BASE_URL of ["http://api.example.test", "https://api.example.test/v1"])
    expect(() =>
      parseEnv({
        ...base,
        API_BASE_URL,
        STUDIO_PUBLIC_HOST: "studio.example.test",
        STUDIO_BASIC_AUTH_PASSWORD: "synthetic-password-0123",
      }),
    ).toThrow("API_BASE_URL");
  expect(() =>
    parseEnv({
      ...base,
      API_BASE_URL: "https://api.example.test",
      STUDIO_PUBLIC_HOST: "studio.example.test",
      STUDIO_BASIC_AUTH_PASSWORD: "too-short",
    }),
  ).toThrow("STUDIO_BASIC_AUTH_PASSWORD");
  // Local mode keeps refusing production, as before.
  expect(() =>
    createManualTestUi({ env: { ...hostedEnv, STUDIO_MODE: "local" }, assets }),
  ).toThrow("NODE_ENV=development");
});

test("hosted mode asks for a login on every request, including the page itself", async () => {
  let forwarded = 0;
  const handle = createManualTestUi({
    env: hostedEnv,
    assets,
    forward: async () => {
      forwarded++;
      return Response.json({ status: true });
    },
  });
  for (const authorization of [
    undefined,
    "Basic " + Buffer.from("demo:wrong-password-000000").toString("base64"),
    "Bearer hosted-proxy-secret",
  ]) {
    for (const path of ["/", "/api/health"]) {
      const headers = new Headers({ "X-Manual-Test": "1" });
      if (authorization) headers.set("Authorization", authorization);
      const response = await handle(new Request(`http://studio.example.test${path}`, { headers }));
      expect(response.status).toBe(401);
      expect(response.headers.get("WWW-Authenticate")).toContain("Basic");
      expect(await response.text()).not.toContain("hosted-proxy-secret");
    }
  }
  expect(forwarded).toBe(0);
});

test("hosted mode rejects other hosts and origins even with a valid login", async () => {
  const handle = createManualTestUi({
    env: hostedEnv,
    assets,
    forward: async () => Response.json({ status: true }),
  });
  const headers = { Authorization: login, "X-Manual-Test": "1" };
  expect((await handle(new Request("http://127.0.0.1:10000/", { headers }))).status).toBe(403);
  expect((await handle(new Request("http://foreign.invalid/", { headers }))).status).toBe(403);
  const crossOrigin = new Request("http://studio.example.test/api/posters", {
    method: "POST",
    headers: { ...headers, Origin: "https://foreign.invalid" },
  });
  expect((await handle(crossOrigin)).status).toBe(403);
});

test("hosted mode serves the page and proxies to the configured API with the staff token", async () => {
  let captured: Request | undefined;
  const handle = createManualTestUi({
    env: hostedEnv,
    assets,
    forward: async (request) => {
      captured = request;
      return Response.json({ status: true, data: [] });
    },
  });
  const page = await handle(
    new Request("http://studio.example.test/", { headers: { Authorization: login } }),
  );
  expect(page.status).toBe(200);
  expect(await page.text()).toBe("<html>local UI</html>");

  // The browser sends an https Origin; TLS ends at the platform proxy, so the request URL is http.
  const response = await handle(
    new Request("http://studio.example.test/api/workflow-runs?status=FAILED", {
      headers: {
        Authorization: login,
        Origin: "https://studio.example.test",
        "X-Manual-Test": "1",
      },
    }),
  );
  expect(response.status).toBe(200);
  expect(captured?.url).toBe("https://api.example.test/v1/workflow-runs?status=FAILED");
  expect(captured?.headers.get("Authorization")).toBe("Bearer hosted-proxy-secret");
  expect(response.headers.get("Authorization")).toBeNull();
  expect(await response.text()).not.toContain("hosted-proxy-secret");
});

const publicBase = {
  NODE_ENV: "production",
  STUDIO_MODE: "hosted",
  STUDIO_ACCESS: "public",
  STAFF_API_TOKEN: "hosted-proxy-secret",
  API_BASE_URL: "https://api.example.test",
  STUDIO_PUBLIC_HOST: "studio.example.test",
};
const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();

test("public access must end, and at most 31 days ahead", () => {
  expect(() => parseEnv(publicBase)).toThrow("STUDIO_PUBLIC_UNTIL");
  expect(() => parseEnv({ ...publicBase, STUDIO_PUBLIC_UNTIL: inDays(40) })).toThrow(
    "at most 31 days",
  );
  expect(() => parseEnv({ ...publicBase, STUDIO_PUBLIC_UNTIL: "next week" })).toThrow(
    "STUDIO_PUBLIC_UNTIL",
  );
  expect(parseEnv({ ...publicBase, STUDIO_PUBLIC_UNTIL: "2026-12-15" }).STUDIO_PUBLIC_UNTIL).toEqual(
    new Date("2026-12-15T00:00:00Z"),
  );
  // Password access stays the default, and still needs a password.
  const { STUDIO_ACCESS: _access, ...passwordDefault } = publicBase;
  expect(() => parseEnv(passwordDefault)).toThrow("STUDIO_BASIC_AUTH_PASSWORD");
});

test("public window: no login until STUDIO_PUBLIC_UNTIL, host and origin still pinned", async () => {
  const until = Date.parse("2026-12-15T00:00:00Z");
  let clock = until - 1;
  let captured: Request | undefined;
  const handle = createManualTestUi({
    env: { ...parseEnv({ ...publicBase, STUDIO_PUBLIC_UNTIL: inDays(1) }), STUDIO_PUBLIC_UNTIL: new Date(until) },
    assets,
    now: () => clock,
    forward: async (request) => {
      captured = request;
      return Response.json({ status: true, data: [] });
    },
  });
  expect((await handle(new Request("http://studio.example.test/"))).status).toBe(200);
  const response = await handle(
    new Request("http://studio.example.test/api/workflow-runs", {
      headers: { Origin: "https://studio.example.test", "X-Manual-Test": "1" },
    }),
  );
  expect(response.status).toBe(200);
  expect(captured?.headers.get("Authorization")).toBe("Bearer hosted-proxy-secret");
  expect(await response.text()).not.toContain("hosted-proxy-secret");
  expect((await handle(new Request("http://foreign.invalid/"))).status).toBe(403);
  const crossOrigin = new Request("http://studio.example.test/api/posters", {
    method: "POST",
    headers: { Origin: "https://foreign.invalid", "X-Manual-Test": "1" },
  });
  expect((await handle(crossOrigin)).status).toBe(403);

  // Window over and no password configured: everyone is refused, without a restart.
  clock = until;
  const locked = await handle(new Request("http://studio.example.test/"));
  expect(locked.status).toBe(401);
  expect(await locked.text()).not.toContain("local UI");
});

test("after the public window the password applies again", async () => {
  const until = Date.parse("2026-12-15T00:00:00Z");
  const handle = createManualTestUi({
    env: {
      ...parseEnv({
        ...publicBase,
        STUDIO_PUBLIC_UNTIL: inDays(1),
        STUDIO_BASIC_AUTH_USER: "demo",
        STUDIO_BASIC_AUTH_PASSWORD: "synthetic-password-0123",
      }),
      STUDIO_PUBLIC_UNTIL: new Date(until),
    },
    assets,
    now: () => until + 1,
    forward: async () => Response.json({ status: true }),
  });
  expect((await handle(new Request("http://studio.example.test/"))).status).toBe(401);
  const page = await handle(
    new Request("http://studio.example.test/", { headers: { Authorization: login } }),
  );
  expect(page.status).toBe(200);
});
