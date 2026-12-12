import * as esbuild from "esbuild";

const shared = {
  bundle: true,
  format: "esm",
  target: ["es2020"],
  sourcemap: false,
  legalComments: "none",
};

await esbuild.build({
  ...shared,
  entryPoints: ["scripts/app-entry.js"],
  outfile: "scripts/app-bundle.js",
});

await esbuild.build({
  ...shared,
  entryPoints: ["scripts/core/supabase-browser-entry.js"],
  outfile: "scripts/jc-supabase.js",
});

await esbuild.build({
  ...shared,
  entryPoints: ["scripts/publications-listing.js"],
  outfile: "scripts/publications-listing.bundle.js",
});

await esbuild.build({
  ...shared,
  entryPoints: ["scripts/jls-councils.js"],
  outfile: "scripts/jls-councils.bundle.js",
});

console.log("Juriscraft bundles built");
