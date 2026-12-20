import { appendFileSync, statSync } from "node:fs";
import { relative, sep } from "node:path";
import { parseArgs } from "node:util";
import { check, daysBetween } from "./check.js";
import { CHECKED_ON, CHECKS } from "./deadlines.js";
import * as report from "./report.js";

const STALE = 90;
const HELP = `Usage: store-deadline-check [options] [project folder]

See which App Store and Google Play deadlines will block your next release.

  store-deadline-check path/to/app          check an iOS or Android project
  store-deadline-check . --date 2027-04-01  could you release on that day?
  store-deadline-check --list               show every deadline and its source

Options:
  --build <file>          also check the native libraries in an .aab or .apk
  --date <YYYY-MM-DD>     check for this day instead of today
  --xcode <version>       Xcode version that you upload with
  --target-sdk <level>    Android API level, when it can't be read
  --ignore <checks>       skip these checks, separated by commas
  --format <name>         text (default), json, github or calendar
  --fail-within <days>    also fail when a deadline is this close
  --no-fail               always exit with 0
  --list                  show every deadline and exit
  --version               show the version and exit
  --help                  show this help and exit`;

const string = { type: "string" };
const boolean = { type: "boolean" };
const OPTIONS = {
  build: { ...string, multiple: true },
  date: string,
  xcode: string,
  "target-sdk": string,
  ignore: string,
  format: string,
  "fail-within": string,
  "no-fail": boolean,
  list: boolean,
  version: boolean,
  help: { ...boolean, short: "h" },
};

class UsageError extends Error {}

function wholeNumber(name, value) {
  if (value === undefined) return undefined;
  if (!/^\d{1,4}(?:\.\d+)*$/.test(value)) throw new UsageError(`--${name} must be a number`);
  return parseInt(value, 10);
}

function readDate(value) {
  if (value === undefined) return undefined;
  const isDate = /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().startsWith(value);
  if (!isDate) throw new UsageError("--date must be a day such as 2027-04-01");
  return value;
}

const localDay = (now) => [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((part) => String(part).padStart(2, "0")).join("-");

function run(argv, { print, now }) {
  let parsed;
  try {
    parsed = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true });
  } catch (error) {
    throw new UsageError(error.message);
  }
  const { positionals } = parsed;
  const options = { format: "text", "fail-within": "0", ...parsed.values };
  if (options.help) return print(HELP), 0;
  if (options.version) return print(report.VERSION), 0;
  const realToday = localDay(now);
  const today = readDate(options.date) ?? realToday;
  if (options.list) return print(report.list(today)), 0;

  if (!["text", "json", "github", "calendar"].includes(options.format)) throw new UsageError("--format must be text, json, github, calendar");
  const ignored = (options.ignore ?? "").split(",").map((name) => name.trim()).filter(Boolean);
  for (const name of ignored) if (!Object.hasOwn(CHECKS, name)) throw new UsageError(`unknown check '${name}' (run with --list)`);
  if (positionals.length > 1) throw new UsageError("give one project folder");
  const builds = options.build ?? [];
  for (const file of builds) if (!statSync(file, { throwIfNoEntry: false })?.isFile()) throw new UsageError(`'${file}' is not a file`);
  const root = positionals[0] ?? (builds.length ? undefined : ".");
  if (root !== undefined && !statSync(root, { throwIfNoEntry: false })?.isDirectory()) throw new UsageError(`'${root}' is not a folder`);
  const failWithin = wholeNumber("fail-within", options["fail-within"]);
  const settings = { root, today, builds, xcode: wholeNumber("xcode", options.xcode), targetSdk: wholeNumber("target-sdk", options["target-sdk"]) };

  let outcome;
  try {
    outcome = check(settings);
  } catch (error) {
    if (/zip file|^incorrect|^invalid|^unexpected end/.test(error.message)) throw new UsageError(`can't read the build: ${error.message}`);
    throw error;
  }
  if (!outcome.found) throw new UsageError(`no iOS or Android app found in '${root}'`);
  const results = outcome.results.filter((result) => !ignored.includes(result.check));
  const note = daysBetween(CHECKED_ON, realToday) > STALE ? `The dates in this version were last checked on ${report.dateText(CHECKED_ON)}. Update the tool to be sure.` : undefined;

  const base = root === undefined ? "" : relative(".", root).split(sep).join("/");
  if (options.format === "json") print(report.json(results));
  else if (options.format === "calendar") print(report.calendar(results, today));
  else if (options.format === "github") {
    print(report.github(results, base ? `${base}/` : ""));
    if (note) print(`::notice::${note}`);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, report.markdown(results));
  } else print(report.text(results, { color: process.stdout.isTTY && !process.env.NO_COLOR, note }));
  if (options["no-fail"]) return 0;
  return Number(results.some((result) => result.status === "blocked" || (result.status === "upcoming" && result.days <= failWithin)));
}

export function main(argv, { print = console.log, printError = console.error, now = new Date() } = {}) {
  try {
    return run(argv, { print, now });
  } catch (error) {
    if (!(error instanceof UsageError) && !error.syscall) throw error;
    printError(`store-deadline-check: ${error.message}`);
    return 2;
  }
}
