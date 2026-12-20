import assert from "node:assert/strict";
import { test } from "node:test";
import { parsePbxproj } from "../src/pbxproj.js";
import { androidApp, iosApp, only, problems, run, withFiles } from "./helpers.js";

test("a healthy app", () => assert.deepEqual(problems(iosApp()), []));

test("minimum iOS version over time", () => {
  const on = (version, date) => problems(iosApp({ project: { IPHONEOS_DEPLOYMENT_TARGET: version } }), "--date", date);
  assert.deepEqual(on("12.4", "2026-09-08"), ["upcoming ios-target"]);
  assert.deepEqual(on("12.4", "2026-09-09"), ["blocked ios-target"]);
  assert.deepEqual(on("14.0", "2026-12-20"), ["upcoming ios-target"]);
  assert.deepEqual(on("14.0", "2027-04-01"), ["blocked ios-target"]);
  assert.deepEqual(on("$(RECOMMENDED_IPHONEOS_DEPLOYMENT_TARGET)", "2027-04-01"), []);
});

test("where the minimum iOS version is set", () => {
  const value = (options) => only("ios-target", iosApp(options));
  assert.deepEqual(value({ settings: { IPHONEOS_DEPLOYMENT_TARGET: "16.0" }, project: { IPHONEOS_DEPLOYMENT_TARGET: "12.0" } }), ["ok: Supports iOS 16.0 and newer"]);
  const files = { "Config/App.xcconfig": "IPHONEOS_DEPLOYMENT_TARGET = 17.0 // newest" };
  assert.deepEqual(value({ base: "baseConfigurationReference = F;", files }), ["ok: Supports iOS 17.0 and newer"]);
  assert.deepEqual(value({ project: {} }), []);
});

test("only iOS apps count", () => {
  const found = (options) => withFiles(iosApp(options), (root) => run([root]).code);
  assert.equal(found({ type: "framework" }), 2);
  assert.equal(found({ settings: { SDKROOT: "macosx" } }), 2);
  assert.equal(found({ settings: { SDKROOT: "auto", SUPPORTED_PLATFORMS: "iphoneos iphonesimulator macosx" } }), 0);
});

test("scenes", () => {
  const plist = "<!-- <key>UIApplicationSceneManifest</key> -->";
  assert.deepEqual(problems(iosApp({ plist })), ["upcoming ios-scenes"]);
  assert.deepEqual(problems(iosApp({ plist }), "--date", "2027-04-01"), ["blocked ios-scenes"]);
  assert.deepEqual(problems(iosApp({ plist, settings: { INFOPLIST_KEY_UIApplicationSceneManifest_Generation: "YES" } })), []);
  assert.deepEqual(problems(iosApp({ plist, swift: "@main\nstruct ShopApp: App {}" })), []);
  assert.deepEqual(problems(iosApp({ plist, swift: "func application(_ a: UIApplication, configurationForConnecting s: X) {}" })), []);
  assert.deepEqual(problems(iosApp({ plist, swift: "// @main struct ShopApp: App {}" })), ["upcoming ios-scenes"]);
  assert.deepEqual(only("ios-scenes", iosApp({ settings: { INFOPLIST_FILE: "Missing.plist" } })), []);
});

test("privacy manifest", () => {
  const swift = "let a = UserDefaults.standard";
  const manifest = (category) => ({ "App/PrivacyInfo.xcprivacy": `<string>NSPrivacyAccessedAPICategory${category}</string>` });
  assert.deepEqual(problems(iosApp({ swift })), ["review privacy-manifest"]);
  assert.deepEqual(problems(iosApp({ swift, files: manifest("DiskSpace") })), ["review privacy-manifest"]);
  assert.deepEqual(problems(iosApp({ swift, files: manifest("UserDefaults") })), []);
  assert.deepEqual(problems(iosApp({ swift: "// UserDefaults" })), []);
  assert.deepEqual(problems(iosApp({ files: { "AppTests/A.swift": swift, "Pods/A.swift": swift } })), []);
});

test("the Xcode version used for uploads", () => {
  const xcode = (files, ...args) => only("ios-sdk", iosApp({ files }), ...args).map((result) => result.split("; ")[0]);
  const old = ["upcoming: Uploads are built with Xcode 26"];
  assert.deepEqual(xcode({}), ["review: Build uploads with Xcode 27 or newer"]);
  assert.deepEqual(xcode({}, "--xcode", "26.4"), old);
  assert.deepEqual(xcode({}, "--xcode", "16"), ["blocked: Uploads are built with Xcode 16"]);
  assert.deepEqual(xcode({ ".xcode-version": "26.1.1\n" }), old);
  assert.deepEqual(xcode({ "bitrise.yml": "    stack: osx-xcode-26.1.x" }), old);
  assert.deepEqual(xcode({ "codemagic.yaml": "      xcode: 26.0" }), old);
  for (const line of ['xcodes(version: "26.1")', 'xcode_select("/Applications/Xcode-26.1.app")', 'xcode_select "/Applications/Xcode_26.app"']) assert.deepEqual(xcode({ "fastlane/Fastfile": line }), old, line);
  const workflow = (line) => xcode({ ".github/workflows/a.yml": `${line}\n- run: bundle exec fastlane beta` });
  for (const line of ["xcode-version: '26.2'", "run: sudo xcode-select -s /Applications/Xcode_26.2.app", "DEVELOPER_DIR: /Applications/Xcode_26.app/Contents/Developer"]) assert.deepEqual(workflow(line), old, line);
  assert.deepEqual(xcode({ ".github/workflows/test.yml": "xcode-version: '16.0'\n- run: xcodebuild test" }), ["review: Build uploads with Xcode 27 or newer"]);
  assert.deepEqual(workflow("xcode-version: latest-stable"), ["review: Build uploads with Xcode 27 or newer"]);
  assert.deepEqual(workflow("# xcode-version: '16.0'"), ["review: Build uploads with Xcode 27 or newer"]);
});

test("Xcode project files", () => {
  assert.deepEqual({ ...parsePbxproj('// a\n{ a = "x \\"y\\""; /* b */ c = (1, "2", ); d = {}; }') }.c, ["1", "2"]);
  for (const text of ["", "{", "{ a = ", "{ a = (", "x".repeat(10), '{ "a', "{ (a) = b; }", "{".repeat(100_000), "(".repeat(100_000)]) assert.doesNotThrow(() => parsePbxproj(text));
  const project = iosApp()["App.xcodeproj/project.pbxproj"];
  for (const [from, to] of [["(PR, )", "PR"], ["(TR /* Release */, )", "{}"], ["name = Release; buildSettings = {", "buildSettings = (); x = {"], ["{ objects = {", "{ objects = x; y = {"], ['name = "My App"', "name = ()"]]) {
    assert.ok(project.includes(from), from);
    assert.doesNotThrow(() => only("ios-target", { ...iosApp(), ...androidApp(), "App.xcodeproj/project.pbxproj": project.replaceAll(from, to) }));
  }
  const start = Date.now();
  parsePbxproj("{ a = /*".repeat(50_000));
  parsePbxproj(`{ ${"a = b;\n".repeat(200_000)} }`);
  assert.ok(Date.now() - start < 2000);
});
