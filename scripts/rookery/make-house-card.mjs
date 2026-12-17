// Draws the share card for Kakrat's own pinned caw (HOUSE_CAW in
// src/lib/rookery/house.ts) with the same code /admin/caws uses for readers'
// caws (src/lib/rookery/card.ts), and saves it to
// public/social/rookery/kakratian-caw.jpg.
//
//   NODE_PATH=$(npm root -g) node scripts/rookery/make-house-card.mjs [--samples DIR]
//
// Needs Playwright (npm i -g playwright) and Chrome. --samples also draws a few
// test cards (long, short, no photo) into DIR, for checking the layout.

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import ts from "typescript";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");
const read = (p) => readFileSync(path.join(root, p));

const cardJs = ts.transpileModule(read("src/lib/rookery/card.ts").toString(), {
  compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
}).outputText;
const house = /export const HOUSE_CAW = (\{[\s\S]*?\}) as const;/.exec(read("src/lib/rookery/house.ts").toString())[1];
const HOUSE = Function(`return (${house});`)();

const b64 = (p) => read(p).toString("base64");
const font = (name, file, extra = "") =>
  `@font-face{font-family:'${name}';src:url(data:font/ttf;base64,${b64(`scripts/certificates/fonts/${file}`)});${extra}}`;
const html = `<!doctype html><style>${font("Fraunces", "Fraunces-Regular.ttf")}${font("Inter", "Inter-Regular.ttf")}${font(
  "Inter",
  "Inter-SemiBold.ttf",
  "font-weight:600;",
)}</style><body></body>`;

const jobs = [{ file: path.join(root, "public/social/rookery/kakratian-caw.jpg"), caw: { name: HOUSE.name, about: HOUSE.about, body: HOUSE.body, photo: "LOGO" } }];
const samplesAt = process.argv.indexOf("--samples");
if (samplesAt > 0) {
  const dir = process.argv[samplesAt + 1];
  mkdirSync(dir, { recursive: true });
  const long = Array.from({ length: 100 }, (_, i) => ["chai", "metro", "deadline", "monsoon", "exam"][i % 5]).join(" ");
  jobs.push(
    { file: path.join(dir, "short-no-photo.jpg"), caw: { name: "Priya Sharma", about: "MSc Microbiology, 1st year, Pune", body: "Every lab has one pipette that everyone swears is calibrated and nobody has checked since 2019." } },
    { file: path.join(dir, "long-photo.jpg"), caw: { name: "Arjun Venkataraman Iyer", about: "PhD scholar, structural biology, NCBS Bengaluru", body: long, photo: "LOGO" } },
  );
}

const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome" });
const page = await browser.newPage();
await page.setContent(html);
await page.addScriptTag({ type: "module", content: `${cardJs}\nwindow.drawCawCard = drawCawCard;` });
await page.waitForFunction(() => typeof window.drawCawCard === "function");
const logo = `data:image/png;base64,${b64("public/logo.png")}`;
for (const job of jobs) {
  const caw = { ...job.caw, photo: job.caw.photo === "LOGO" ? logo : job.caw.photo };
  const dataUrl = await page.evaluate(
    ({ caw, logo }) => window.drawCawCard({ ...caw, logo, fonts: { display: "Fraunces", sans: "Inter" } }),
    { caw, logo },
  );
  writeFileSync(job.file, Buffer.from(dataUrl.split(",")[1], "base64"));
  console.log("wrote", path.relative(root, job.file));
}
await browser.close();
