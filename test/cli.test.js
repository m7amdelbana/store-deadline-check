import assert from "node:assert/strict";
import { test } from "node:test";
import { CHECKED_ON, CHECKS } from "../src/deadlines.js";
import { androidApp, iosApp, run, withFiles } from "./helpers.js";

const files = { ...androidApp({ target: "targetSdk 36", permissions: '<uses-permission android:name="android.permission.READ_CONTACTS"/>' }), ...iosApp({ project: { IPHONEOS_DEPLOYMENT_TARGET: "14.0" } }) };
const check = (...args) => withFiles(files, (root) => run([root, ...args]));

test("exit codes", () => {
  assert.equal(check().code, 0);
  assert.equal(check("--fail-within", "101").code, 0);
  assert.equal(check("--fail-within", "102").code, 1);
  assert.equal(check("--date", "2027-04-01").code, 1);
  assert.equal(check("--date", "2027-04-01", "--no-fail").code, 0);
  assert.equal(check("--date", "2027-04-01", "--ignore", "ios-target").code, 0);
});

test("wrong usage", () => {
  withFiles({ "a.txt": "" }, (root) => {
    for (const args of [[root], ["/nowhere"], [root, root], [root, "--nope"], [root, "--format", "xml"], [root, "--date", "2027-02-30"], [root, "--date", "soon"], [root, "--ignore", "nope"], [root, "--xcode", "new"], [root, "--fail-within", "x"], ["--build", "/nowhere.aab"]]) {
      const { code, errors } = run(args);
      assert.equal(code, 2, args.join(" "));
      assert.match(errors, /^store-deadline-check: /);
    }
  });
});

test("the summary names the next deadline", () => {
  assert.match(check().output, /You can release today\. Next deadline: April 2027, in about 102 days\.$/);
  assert.match(check("--date", "2027-03-31").output, /in about 1 day\.$/);
  assert.match(check("--date", "2027-04-01").output, /1 problem blocks your next release\.$/);
});

test("old dates are pointed out", () => {
  const later = new Date(Date.parse(CHECKED_ON) + 100 * 86_400_000);
  withFiles(files, (root) => {
    assert.match(run([root], later).output, /last checked on/);
    assert.match(run([root, "--format", "github"], later).output, /^::notice::/m);
    assert.doesNotMatch(run([root, "--date", "2027-12-01"]).output, /last checked on/);
  });
});

test("GitHub output", () => {
  const { output } = check("--format", "github", "--date", "2027-03-01");
  assert.match(output, /^::warning file=.*App\.xcodeproj\/project\.pbxproj,line=\d+,title=ios-target::App Store: Supports iOS 14\.0/m);
  assert.doesNotMatch(check("--format", "github").output, /^::/m);
  assert.match(check("--format", "github", "--date", "2027-05-01").output, /^::error .*title=ios-target/m);
});

test("calendar output", () => {
  const { output } = check("--format", "calendar");
  const lines = output.split("\r\n");
  assert.equal(lines[0], "BEGIN:VCALENDAR");
  assert.equal(lines.at(-1), "END:VCALENDAR");
  assert.ok(lines.every((line) => Buffer.byteLength(line) <= 75));
  const unfolded = output.replace(/\r\n /g, "");
  assert.match(unfolded, /DTSTART;VALUE=DATE:20270127\r\nDTEND;VALUE=DATE:20270128\r\nSUMMARY:Google Play: Reads all contacts/);
  assert.match(unfolded, /DTSTART;VALUE=DATE:20270401/);
  const ids = [...unfolded.matchAll(/^UID:(.*)$/gm)].map((match) => match[1]);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.includes("ios-target-20270401-1@store-deadline-check"));
});

test("the deadlines are well formed", () => {
  for (const [name, { store, meaning, steps }] of Object.entries(CHECKS)) {
    assert.ok(["App Store", "Google Play"].includes(store) && meaning && steps.length, name);
    assert.deepEqual(steps.map((step) => step.date), steps.map((step) => step.date).sort(), name);
    for (const { date, extension, source, quote } of steps) {
      for (const day of [date, extension].filter(Boolean)) assert.equal(new Date(day).toISOString().slice(0, 10), day);
      assert.match(source, /^https:\/\/(?:developer\.apple\.com|developer\.android\.com|support\.google\.com)\//);
      assert.ok(quote.length > 20);
    }
  }
});
