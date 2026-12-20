import assert from "node:assert/strict";
import { test } from "node:test";
import { androidApp, library, only, problems, run, withFiles, zip } from "./helpers.js";

const target = (expression, files) => only("target-api", androidApp({ target: expression, files }))[0].split("; ")[0];

test("a healthy app", () => assert.deepEqual(problems(androidApp()), []));

test("target API over time", () => {
  const on = (level, date) => problems(androidApp({ target: `targetSdk ${level}` }), "--date", date);
  assert.deepEqual(on(35, "2026-08-30"), ["upcoming target-api"]);
  assert.deepEqual(on(35, "2026-08-31"), ["blocked target-api"]);
  assert.deepEqual(on(34, "2026-08-30"), ["blocked target-api", "upcoming app-visibility"]);
  assert.deepEqual(on(34, "2026-12-20"), ["blocked app-visibility", "blocked target-api"]);
  assert.deepEqual(on(36, "2026-12-20"), []);
});

test("the extension is offered only while it's open", () => {
  const text = (date) => withFiles(androidApp({ target: "targetSdk 35" }), (root) => run([root, "--date", date]).output);
  assert.match(text("2026-10-31"), /ask Google for more time, until November 1, 2026/);
  assert.doesNotMatch(text("2026-11-01"), /more time/);
  assert.doesNotMatch(text("2026-08-01"), /more time/);
});

test("every way to write targetSdk", () => {
  for (const expression of ["targetSdk 36", "targetSdk = 36", "targetSdkVersion 36", "targetSdkVersion(36)", "targetSdk 36 // was 34", "targetSdk { version = release(36) }"]) assert.equal(target(expression), "ok: Targets API 36", expression);
  assert.equal(target("targetSdk rootProject.ext.targetSdk", { "build.gradle": "ext.targetSdk = 36" }), "ok: Targets API 36");
  assert.equal(target("targetSdk = libs.versions.target.sdk.get().toInt()", { "gradle/libs.versions.toml": '[versions]\ntarget-sdk = "36"' }), "ok: Targets API 36");
  assert.equal(target("targetSdkVersion Versions.TARGET", { "buildSrc/src/main/kotlin/Versions.kt": "object Versions { const val TARGET: Int = 36 }" }), "ok: Targets API 36");
  assert.equal(target('targetSdkVersion(rootProject.extra["sdk"] as Int)', { "build.gradle.kts": 'extra["sdk"] = 36' }), "ok: Targets API 36");
  assert.equal(target("targetSdkVersion rootProject.ext.targetSdkVersion", { "build.gradle": "buildscript { ext { targetSdkVersion = Integer.parseInt(findProperty('android.targetSdkVersion') ?: '36') } }" }), "ok: Targets API 36");
  assert.equal(target("targetSdk = sdk.toInt()", { "gradle.properties": "sdk=36" }), "ok: Targets API 36");
  assert.equal(target("", { "build-logic/src/App.kt": "android { defaultConfig.targetSdk = 36 }" }), "ok: Targets API 36");
  assert.equal(target("targetSdk flutter.targetSdkVersion"), "review: Can't read targetSdk");
  assert.equal(target("targetSdk sdk", { "a.gradle": "def sdk = 35", "b.gradle": "def sdk = 36" }), "review: Can't read targetSdk");
  assert.deepEqual(only("target-api", androidApp({ target: "targetSdk flutter.targetSdkVersion" }), "--target-sdk", "36"), ["ok: Targets API 36"]);
});

test("odd build files finish quickly", () => {
  const start = Date.now();
  for (const text of ["a".repeat(100_000), "a.".repeat(50_000), "a = ".repeat(25_000), " ".repeat(100_000), "targetSdk ".repeat(10_000)]) only("target-api", androidApp({ files: { "build.gradle": text } }));
  assert.ok(Date.now() - start < 3000);
});

test("only app modules count", () => {
  const files = { "lib/build.gradle": "apply plugin: 'com.android.library'\nandroid { defaultConfig { targetSdk 30 } }", "build.gradle": 'plugins { id("com.android.application") version "8.9" apply false }' };
  assert.deepEqual(only("target-api", androidApp({ files })), ["ok: Targets API 36"]);
});

test("watches, TVs and cars have their own levels", () => {
  const feature = (name, more = "") => problems(androidApp({ target: "targetSdk 34", permissions: `<uses-feature android:name="${name}" ${more}/>` }));
  assert.deepEqual(feature("android.hardware.type.watch"), ["blocked target-api"]);
  assert.deepEqual(feature("android.hardware.type.automotive"), ["blocked target-api"]);
  assert.deepEqual(feature("android.software.leanback"), []);
  assert.deepEqual(feature("android.software.leanback", 'android:required="false"'), ["blocked app-visibility", "blocked target-api"]);
});

test("Play Billing", () => {
  const billing = (files) => only("play-billing", androidApp({ files }));
  const gradle = (version, more = "") => billing({ "lib/build.gradle": `${more}\ndependencies { implementation "com.android.billingclient:billing-ktx:${version}" }` });
  assert.deepEqual(gradle("7.1.1"), ["blocked: Play Billing 7.1.1 isn't accepted any more"]);
  assert.deepEqual(gradle("8.0.0"), ["upcoming: Play Billing 8.0.0 stops being accepted"]);
  assert.deepEqual(gradle("$billing_version", "def billing_version = '7.0.0'"), ["blocked: Play Billing 7.0.0 isn't accepted any more"]);
  assert.deepEqual(gradle("${versions.unknown}"), ["review: Can't read the Play Billing version"]);
  assert.deepEqual(gradle("10.0.0"), ["ok: Play Billing 10.0.0"]);
  const catalog = (line) => billing({ "gradle/libs.versions.toml": `[versions]\nbilling = "7.0.0"\n[libraries]\n${line}` });
  for (const line of ['a = { module = "com.android.billingclient:billing", version.ref = "billing" }', 'a = { group = "com.android.billingclient", name = "billing-ktx", version.ref = "billing" }', 'a = { module = "com.android.billingclient:billing", version = "7.0.0" }', 'a = "com.android.billingclient:billing:7.0.0"']) {
    assert.deepEqual(catalog(line), ["blocked: Play Billing 7.0.0 isn't accepted any more"], line);
  }
  assert.deepEqual(catalog('# a = "com.android.billingclient:billing:7.0.0"'), []);
});

test("permissions that need a decision", () => {
  const uses = (name, level = 36, more = "") => problems(androidApp({ target: `targetSdk ${level}`, permissions: `<uses-permission android:name="android.permission.${name}" ${more}/>` }));
  assert.deepEqual(uses("READ_CONTACTS"), ["review contacts-permission"]);
  assert.deepEqual(uses("READ_CONTACTS", 36, 'tools:node="remove"'), []);
  assert.deepEqual(uses("READ_CALL_LOG"), ["review call-log-permission"]);
  assert.deepEqual(uses("ACCESS_FINE_LOCATION"), []);
  assert.deepEqual(uses("ACCESS_FINE_LOCATION", 37), ["review location-permission"]);
  assert.deepEqual(uses("ACCESS_LOCAL_NETWORK", 37), ["review local-network-permission"]);
});

test("R8", () => {
  const release = (text, more) => only("code-shrinking", androidApp({ release: text, more })).map((result) => result.split(":")[0]);
  assert.deepEqual(release("minifyEnabled false"), ["review"]);
  assert.deepEqual(release(""), ["review"]);
  assert.deepEqual(release("isMinifyEnabled = true"), ["ok"]);
  assert.deepEqual(release("minifyEnabled shrink", "def shrink = false"), ["review"]);
  assert.deepEqual(release("minifyEnabled unknownValue"), []);
});

test("native code in the project", () => {
  const native = (files, more = "") => only("page-size", androidApp({ files, more }));
  const own = 'externalNativeBuild { cmake { path "a" } }\nndkVersion';
  assert.deepEqual(native({}), ["review: Your dependencies may contain native libraries"]);
  assert.deepEqual(native({ "app/src/main/jniLibs/arm64-v8a/a.so": library(4096) }), ["upcoming: a.so doesn't support 16 KB pages"]);
  assert.deepEqual(native({ "app/src/main/jniLibs/arm64-v8a/a.so": library(16384) }), ["review: Your dependencies may contain native libraries"]);
  assert.deepEqual(native({}, `${own} "27.0.1"`), ["upcoming: NDK 27 builds libraries without 16 KB page support"]);
  assert.deepEqual(native({ "app/CMakeLists.txt": "-Wl,-z,max-page-size=16384" }, `${own} "27.0.1"`), ["review: Your dependencies may contain native libraries"]);
  assert.deepEqual(native({}, `${own} "28.0.1"`), ["review: Your dependencies may contain native libraries"]);
  assert.deepEqual(only("page-size", androidApp({ target: "targetSdk 34" })), []);
});

test("finished builds", () => {
  const build = (entries, ...args) =>
    withFiles({ "app.apk": zip(entries) }, (root) => {
      const { output, errors, code } = run(["--build", `${root}/app.apk`, "--format", "json", ...args]);
      return errors || `${JSON.parse(output).results[0].status} ${JSON.parse(output).results[0].message} ${code}`;
    });
  const entry = (align, more) => ({ name: "lib/arm64-v8a/a.so", data: library(align), ...more });
  assert.equal(build([entry(16384, { compress: true })]), "ok All 1 64-bit libraries in app.apk support 16 KB pages 0");
  assert.match(build([entry(4096, { compress: true })]), /^upcoming app\.apk has libraries without 16 KB page support: a\.so 0$/);
  assert.match(build([entry(4096, { name: "base/lib/x86_64/b.so" })], "--date", "2027-02-01"), /^blocked .*: b\.so 1$/);
  assert.match(build([entry(16384, { offset: 16384 })]), /^ok/);
  assert.match(build([entry(16384, { offset: 4096 })]), /^upcoming app\.apk isn't packaged for 16 KB pages: a\.so/);
  assert.match(build([entry(4096, { name: "lib/armeabi-v7a/a.so" })]), /^ok app\.apk has no 64-bit native libraries/);
  withFiles({ "a.apk": "not a zip", "b.apk": zip([entry(4096, { compress: true })]).subarray(0, 90) }, (root) => {
    for (const name of ["a.apk", "b.apk"]) assert.match(run(["--build", `${root}/${name}`]).errors, /can't read the build/);
  });
});
