import { getEnv } from "./shared/env.ts";
import { createManualTestUi } from "./app.ts";

const env = getEnv();
const hosted = env.STUDIO_MODE === "hosted";
// Local: PORT is the API's port, so the UI needs its own. Hosted: the platform's PORT is ours.
if (!hosted && env.MANUAL_TEST_UI_PORT === env.PORT) {
  throw new Error("MANUAL_TEST_UI_PORT must differ from PORT");
}
const { outputs } = await Bun.build({
  entrypoints: [`${import.meta.dir}/studio.jsx`],
  target: "browser",
  naming: "studio.js",
  minify: true,
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
});
const bundle = outputs[0];
if (!bundle) throw new Error("Could not build the React demo");
const modules = `${import.meta.dir}/node_modules`;
const licenses = await Promise.all(
  ["react", "lucide-react"].map((name) => Bun.file(`${modules}/${name}/LICENSE`).text()),
);
const assets = new Map<string, Blob>([
  ["/", Bun.file(`${import.meta.dir}/index.html`, { type: "text/html; charset=utf-8" })],
  ["/studio.css", Bun.file(`${import.meta.dir}/studio.css`, { type: "text/css; charset=utf-8" })],
  [
    "/studio.js",
    new Blob([`/*!\n${licenses.join("\n")}\n*/\n`, bundle], {
      type: "text/javascript; charset=utf-8",
    }),
  ],
]);
assets.set(
  "/fonts/LICENSE",
  Bun.file(`${modules}/@fontsource/ibm-plex-sans-thai/LICENSE`, {
    type: "text/plain; charset=utf-8",
  }),
);
for (const alphabet of ["thai", "latin"]) {
  for (const weight of [400, 600]) {
    assets.set(
      `/fonts/${alphabet}-${weight}.woff2`,
      Bun.file(
        `${modules}/@fontsource/ibm-plex-sans-thai/files/ibm-plex-sans-thai-${alphabet}-${weight}-normal.woff2`,
        {
          type: "font/woff2",
        },
      ),
    );
  }
}
const server = Bun.serve({
  hostname: hosted ? "0.0.0.0" : "127.0.0.1",
  port: hosted ? env.PORT : env.MANUAL_TEST_UI_PORT,
  maxRequestBodySize:
    env.POSTER_MAX_BYTES +
    4 *
      (env.SUPPLEMENTARY_TEXT_MAX_CHARACTERS +
        env.SUPPLEMENTARY_LINK_MAX_COUNT * env.SUPPLEMENTARY_URL_MAX_CHARACTERS) +
    16_384,
  fetch: createManualTestUi({ env, assets }),
});
console.info(
  hosted ? `Studio (hosted) listening on port ${server.port}` : `Manual test UI: ${server.url}`,
);

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => void server.stop(true));
}
