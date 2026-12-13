import { build } from "esbuild";

const watch = process.argv.includes("--watch");
const common = {
  bundle: true,
  platform: "node",
  target: "node22",
  external: ["electron"],
  sourcemap: watch ? "inline" : false,
  minify: !watch,
  logLevel: "info",
  define: {
    // Public website that hosts the Google sign-in bridge page (/auth).
    __CHATIFY_WEB_URL__: JSON.stringify(process.env.CHATIFY_WEB_URL || "https://chatify-desktop.vercel.app"),
  },
};

await build({ ...common, entryPoints: ["electron/main.ts"], outfile: "dist-electron/main.js", format: "esm" });
// Sandboxed preload scripts must be CommonJS.
await build({ ...common, entryPoints: ["electron/preload.ts"], outfile: "dist-electron/preload.cjs", format: "cjs" });
