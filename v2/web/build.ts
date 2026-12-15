import { rm } from "node:fs/promises";

await rm(new URL("../dist", import.meta.url), { recursive: true, force: true });
const result = await Bun.build({
  entrypoints: [new URL("index.html", import.meta.url).pathname],
  outdir: new URL("../dist", import.meta.url).pathname,
  target: "browser",
  publicPath: "/",
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  minify: true,
});
if (!result.success)
  throw new AggregateError(result.logs, "skibov2 browser build failed");
