import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { draw } from "../docs/make-screenshot.js";
import { CHECKED_ON, CHECKS } from "../src/deadlines.js";
import { dateText } from "../src/report.js";
import { run } from "./helpers.js";

const url = (path) => new URL(`../${path}`, import.meta.url);
const read = (path) => readFileSync(url(path), "utf8");
const readme = read("README.md");

test("the table of checks matches the code", () => {
  const rows = [...readme.matchAll(/^\| `([a-z-]+)` \| (App Store|Google Play) \| (.+) \| (.+) \|$/gm)].map((row) => row.slice(1));
  const expected = Object.entries(CHECKS).map(([check, { store, meaning, steps }]) => {
    const next = steps.find((step) => step.date > CHECKED_ON);
    return [check, store, meaning, next ? (next.label ?? dateText(next.date)) : `In force since ${dateText(steps.at(-1).date)}`];
  });
  assert.deepEqual(rows, expected);
  assert.ok(readme.includes(`Dates as of ${dateText(CHECKED_ON)}.`));
});

test("options and action inputs match", () => {
  const options = [...run(["--help"]).output.matchAll(/^ {2}--([a-z-]+)/gm)].map((match) => match[1]);
  const documented = [...readme.matchAll(/^\| `--([a-z-]+)` \|/gm)].map((match) => match[1]);
  assert.deepEqual(documented, options.filter((name) => !["help", "version"].includes(name)));
  const inputs = [...read("action.yml").split("runs:")[0].matchAll(/^ {2}([a-z-]+):$/gm)].map((match) => match[1]);
  const table = readme.split("| Input |")[1].split("\n\n")[0];
  assert.deepEqual([...table.matchAll(/^\| `([a-z-]+)` \|/gm)].map((match) => match[1]), inputs);
});

test("links inside the page work", () => {
  const headings = [...readme.matchAll(/^#+ (.+)$/gm)].map((match) => match[1].toLowerCase().replace(/[^\w\- ]/g, "").replace(/ /g, "-"));
  for (const [, anchor] of readme.matchAll(/\]\(#([\w-]+)\)/g)) assert.ok(headings.includes(anchor), anchor);
  for (const [, path] of readme.matchAll(/\]\((?!#|https?:)([^)]+)\)/g)) assert.ok(existsSync(url(path)), path);
});

test("the list shows every check", () => {
  const { output } = run(["--list"]);
  for (const check of Object.keys(CHECKS)) assert.match(output, new RegExp(`^${check} `, "m"));
});

test("the screenshot is current", () => assert.equal(read("docs/demo.svg"), draw()));
