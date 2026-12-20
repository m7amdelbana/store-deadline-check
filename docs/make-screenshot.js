/** Draws docs/demo.svg from the real output for examples/demo. */

import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { check } from "../src/check.js";
import { GROUPS, MARKS, summary, when } from "../src/report.js";

const file = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url));
const escape = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const COLORS = { blocked: "#ff7b72", upcoming: "#e3b341", review: "#79c0ff", ok: "#7ee787" };
const WIDTH = 1060;
const LINE = 21;

export function draw() {
  const { results } = check({ root: file("examples/demo"), today: "2026-12-20" });
  let y = 62;
  const rows = [`<text x="24" y="${y}" fill="#7ee787">$ store-deadline-check examples/demo</text>`];
  for (const [status, title] of Object.entries(GROUPS)) {
    y += LINE + 12;
    rows.push(`<text x="24" y="${y}" fill="#f0f6fc" font-weight="bold">${title}</text>`);
    for (const result of results.filter((item) => item.status === status)) {
      y += LINE;
      rows.push(
        `<text y="${y}"><tspan x="40" fill="${COLORS[status]}">${MARKS[status]}</tspan><tspan x="60" fill="#8b949e">${result.store}</tspan><tspan x="156" fill="#c9d1d9">${escape(result.message)}</tspan></text>` +
          `<text x="${WIDTH - 24}" y="${y}" text-anchor="end" fill="${COLORS[status]}">${when(result)}</text>`,
      );
    }
  }
  y += LINE + 12;
  rows.push(`<text x="24" y="${y}" fill="#f0f6fc">${escape(summary(results))}</text>`);
  const height = y + 24;
  const dots = ["#ff5f57", "#febc2e", "#28c840"].map((color, i) => `<circle cx="${24 + 20 * i}" cy="22" r="6" fill="${color}"/>`);
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${height}" width="${WIDTH}" height="${height}" ` +
    'font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" font-size="13">' +
    `<title>store-deadline-check output: ${escape(summary(results))}</title>` +
    `<rect width="${WIDTH}" height="${height}" rx="10" fill="#0d1117"/>${dots.join("")}${rows.join("")}</svg>\n`
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) writeFileSync(file("docs/demo.svg"), draw());
