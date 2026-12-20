/** Confirms that the official pages still say what src/deadlines.js claims. Runs every week on GitHub. */

import { CHECKS } from "../src/deadlines.js";

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const squeeze = (text) => text.replace(/[’‘]/g, "'").replace(/\s+/g, " ");

function pageText(html) {
  const text = html
    .replace(/<(script|style|svg)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<\/?(?:p|li|h\d|tr|td|th|div|br)\b[^>]*>/gi, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/&#x([\da-f]+);|&#(\d+);|&(\w+);/gi, (all, hex, number, name) => (name ? (ENTITIES[name] ?? all) : String.fromCodePoint(parseInt(hex ?? number, hex ? 16 : 10))));
  return squeeze(text);
}

/** Apple's documentation pages are drawn by JavaScript, so their data file is read instead. */
function jsonText(value) {
  if (Array.isArray(value)) return value.map(jsonText).join("");
  if (value && typeof value === "object") return value.type === "text" ? value.text : value.type === "codeVoice" ? value.code : Object.values(value).map(jsonText).join("");
  return "";
}

async function load(source) {
  const isAppleDoc = source.startsWith("https://developer.apple.com/documentation/");
  const url = isAppleDoc ? `${source.replace("/documentation/", "/tutorials/data/documentation/")}.json` : source.includes("support.google.com") ? `${source}?hl=en` : source;
  for (let attempt = 1; ; attempt += 1) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(30_000), headers: { "accept-language": "en-US" } });
      if (!response.ok) throw new Error(`status ${response.status}`);
      return isAppleDoc ? squeeze(jsonText((await response.json()).primaryContentSections)) : pageText(await response.text());
    } catch (error) {
      if (attempt === 3) throw new Error(`Can't open ${url}: ${error.message}`);
      await new Promise((resolve) => setTimeout(resolve, 2000 * attempt));
    }
  }
}

const steps = Object.entries(CHECKS).flatMap(([check, { steps }]) => steps.map((step) => ({ check, ...step })));
const pages = new Map([...new Set(steps.map((step) => step.source))].map((source) => [source, load(source).catch((error) => error)]));
for (const { check, date, source, quote } of steps) {
  const page = await pages.get(source);
  const ok = typeof page === "string" && page.includes(squeeze(quote));
  console.log(`${ok ? "✓" : "✗"} ${check} ${date}${ok ? "" : `\n  ${page instanceof Error ? page.message : `"${quote}" is no longer on ${source}`}`}`);
  if (!ok) process.exitCode = 1;
}
