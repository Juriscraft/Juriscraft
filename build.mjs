import * as esbuild from "esbuild";
import { readFile, writeFile } from "node:fs/promises";

await import("./scripts/build-jlsc-office-pages.mjs");
await import("./scripts/enhance-public-pages.mjs");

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

await esbuild.build({
  ...shared,
  entryPoints: ["scripts/jlsc-cabinet-elections.js"],
  outfile: "scripts/jlsc-cabinet-elections.bundle.js",
});

await esbuild.build({
  ...shared,
  entryPoints: ["scripts/jlsc-registration.js"],
  outfile: "scripts/jlsc-registration.bundle.js",
});
const electionsBundle = await readFile("scripts/jlsc-cabinet-elections.bundle.js", "utf8");
await writeFile("scripts/jlsc-cabinet-elections.bundle.js", electionsBundle.replace(/[\t ]+$/gm, ""));

await esbuild.build({
  ...shared,
  minify: true,
  entryPoints: ["scripts/jlsc-office-detail.js"],
  outfile: "scripts/jlsc-office-detail.bundle.js",
});

await esbuild.build({
  ...shared,
  entryPoints: ["scripts/jlsc-constitution-viewer.js"],
  outfile: "scripts/jlsc-constitution-viewer.bundle.js",
});
const officeBundle = await readFile("scripts/jlsc-office-detail.bundle.js", "utf8");
await writeFile("scripts/jlsc-office-detail.bundle.js", officeBundle.replace(/[\t ]+$/gm, ""));

console.log("Juriscraft bundles built");
