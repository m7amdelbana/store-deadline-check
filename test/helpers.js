import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { deflateRawSync } from "node:zlib";
import { main } from "../src/cli.js";

export const NOW = new Date(2026, 11, 20, 12);

export function withFiles(files, use) {
  const root = mkdtempSync(join(tmpdir(), "store-deadline-"));
  try {
    for (const [path, content] of Object.entries(files)) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), content);
    }
    return use(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

export function run(args, now = NOW) {
  const output = [];
  const errors = [];
  const code = main(args, { now, print: (line) => output.push(line), printError: (line) => errors.push(line) });
  return { code, output: output.join("\n"), errors: errors.join("\n") };
}

/** Returns "status check" for every result that isn't fine. */
export const problems = (files, ...args) =>
  withFiles(files, (root) => {
    const { output, errors } = run([root, "--format", "json", "--ignore", "ios-sdk,page-size", ...args]);
    if (errors) throw new Error(errors);
    return JSON.parse(output).results.filter(({ status }) => status !== "ok").map(({ status, check }) => `${status} ${check}`).sort();
  });

/** The same, for one check. */
export const only = (check, files, ...args) =>
  withFiles(files, (root) => {
    const { output, errors } = run([root, "--format", "json", ...args]);
    if (errors) throw new Error(errors);
    return JSON.parse(output).results.filter((result) => result.check === check).map(({ status, message }) => `${status}: ${message}`);
  });

export const androidApp = ({ target = "targetSdk = 36", more = "", release = "minifyEnabled true", permissions = "", files = {} } = {}) => ({
  "app/build.gradle": `apply plugin: 'com.android.application'\nandroid {\n${more}\ndefaultConfig {\n${target}\n}\nbuildTypes { debug { minifyEnabled false }\n release { ${release} } }\n}\n`,
  "app/src/main/AndroidManifest.xml": `<manifest xmlns:android="http://schemas.android.com/apk/res/android" xmlns:tools="http://schemas.android.com/tools">${permissions}</manifest>`,
  ...files,
});

const list = (settings) => Object.entries(settings).map(([key, value]) => `${key} = "${value}";`).join("\n");

export const iosApp = ({ settings = {}, project = { IPHONEOS_DEPLOYMENT_TARGET: "15.0" }, plist = "<key>UIApplicationSceneManifest</key><dict/>", swift = "", base = "", type = "application", files = {} } = {}) => ({
  "App.xcodeproj/project.pbxproj": `// !$*UTF8*$!
{ objects = {
  P = { isa = PBXProject; buildConfigurationList = PL; targets = (T, ); };
  PL = { isa = XCConfigurationList; buildConfigurations = (PR, ); };
  PR = { isa = XCBuildConfiguration; name = Release; buildSettings = { ${list(project)} }; };
  T = { isa = PBXNativeTarget; name = "My App"; productType = "com.apple.product-type.${type}"; buildConfigurationList = TL; };
  TL = { isa = XCConfigurationList; buildConfigurations = (TR /* Release */, ); };
  TR = { isa = XCBuildConfiguration; name = Release; ${base} buildSettings = {
${list({ INFOPLIST_FILE: "$(SRCROOT)/app/info.plist", ...settings })} }; };
  F = { isa = PBXFileReference; path = Config/App.xcconfig; };
}; }`,
  "App/Info.plist": `<plist><dict>${plist}</dict></plist>`,
  "App/Main.swift": swift,
  ...files,
});

/** A minimal 64-bit library with one loadable segment. */
export function library(align) {
  const file = Buffer.alloc(64 + 56);
  file.set([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1]);
  file.writeBigUInt64LE(64n, 32);
  file.writeUInt16LE(56, 54);
  file.writeUInt16LE(1, 56);
  file.writeUInt32LE(1, 64);
  file.writeBigUInt64LE(BigInt(align), 64 + 48);
  return file;
}

/** Writes a zip file. Stored entries start at 'offset' when it's given. */
export function zip(entries) {
  const parts = [];
  const directory = [];
  let at = 0;
  for (const { name, data, compress = false, offset } of entries) {
    const body = compress ? deflateRawSync(data) : data;
    const extra = offset ? offset - at - 30 - name.length : 0;
    const local = Buffer.alloc(30 + name.length + extra);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(extra, 28);
    local.write(name, 30);
    const central = Buffer.alloc(46 + name.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(compress ? 8 : 0, 10);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(at, 42);
    central.write(name, 46);
    directory.push(central);
    parts.push(local, body);
    at += local.length + body.length;
  }
  const list = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt32LE(list.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, list, end]);
}
