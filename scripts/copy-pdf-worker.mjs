// Copies pdf.js's worker into public/vendor so the Rookery form can render the
// first page of a PDF photo. Served from our own origin, so the CSP's
// script-src 'self' covers it. Run automatically by `npm run build`.
import { copyFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const require = createRequire(import.meta.url);
const src = join(dirname(require.resolve("pdfjs-dist/package.json")), "build", "pdf.worker.min.mjs");
mkdirSync("public/vendor", { recursive: true });
copyFileSync(src, "public/vendor/pdf.worker.min.mjs");
console.log("Copied pdf.js worker to public/vendor/pdf.worker.min.mjs");
