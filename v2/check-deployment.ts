const config = await Bun.file(new URL("wrangler.jsonc", import.meta.url)).json();
if (config.name !== "skibov2") throw new Error("Deployment must target skibov2");
if (!config.d1_databases?.[0]?.database_id) {
  throw new Error("Provision the skibov2 D1 database and record its database_id in v2/wrangler.jsonc before deploying. See v2/README.md.");
}
