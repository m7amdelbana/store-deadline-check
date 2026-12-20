/** Finds the settings that Google Play's deadlines depend on. */

import { lineAt, stripComments } from "./files.js";
import { checkLibrary } from "./native.js";
import { parseXml, walk } from "./xml.js";

const isGradle = (path) => /\.gradle(?:\.kts)?$/.test(path);
const isCatalog = (path) => path.endsWith(".versions.toml");
const isBuildCode = (path) => /(?:^|\/)(?:buildSrc|build-logic|build-plugin|build-conventions?)\/.*\.(?:kt|java|groovy)$/.test(path);
const fold = (name) => name.replace(/[-_.]/g, "").toLowerCase();
const FORMS = [
  ["wear", /^android\.hardware\.type\.watch$/],
  ["automotive", /^android\.hardware\.type\.automotive$/],
  ["tv", /^android\.(?:software\.leanback|hardware\.type\.television)$/],
  ["xr", /^android\.software\.xr\./],
];

/** Collects every 'name = value' in build files, so versions kept in variables can be read. */
function createResolver({ files, read }) {
  const values = new Map();
  const add = (name, value) => values.set(fold(name), new Set([...(values.get(fold(name)) ?? []), value]));
  for (const path of files.filter((file) => isGradle(file) || isCatalog(file) || isBuildCode(file) || /(?:^|\/)gradle\.properties$/.test(file))) {
    const text = isCatalog(path) || path.endsWith(".properties") ? read(path).replace(/^\s*#.*$/gm, "") : stripComments(read(path));
    for (const [, name, value] of text.matchAll(/(?<![\w.-])([\w.-]+)["']?\]?[ \t]*(?::[ \t]*\w+[ \t]*)?[=:][ \t]*["']?(\d[\w.+-]*|true|false)\b/g)) {
      add(name, value);
      if (name.includes(".")) add(name.split(".").at(-1), value);
    }
    for (const [, name, value] of text.matchAll(/\b(\w+)[ \t]*=[^\n]{0,200}?\?:[ \t]*["']?(\d[\w.]*)/g)) add(name, value);
  }
  return (expression) => {
    const text = expression.trim();
    const literal = /^["']?(\d[\w.+-]*|true|false)["']?(?:\s|[;)}]|$)/.exec(text);
    if (literal) return literal[1];
    const name = /^[[("'$\s{]*([A-Za-z_][\w.-]*(?:\[?["'][\w.-]+["']\])?)/.exec(text.replace(/^(?:rootProject|project)\.(?:property|findProperty|extra)\(?/, ""))?.[1];
    if (!name || name.startsWith("flutter.")) return null;
    const plain = name.replace(/["'[\]]/g, ".").replace(/\.+$/, "").replace(/\.(?:get|toInt|toInteger|toString|asProvider)\b.*$/, "").replace(/^libs\.versions\./, "");
    const found = values.get(fold(plain)) ?? values.get(fold(plain.split(".").filter(Boolean).at(-1)));
    return found?.size === 1 ? [...found][0] : null;
  };
}

/** Returns the text inside 'name { … }', or null. */
function block(text, name) {
  const start = new RegExp(`(?:\\b${name}|["']${name}["']\\)?)\\s*\\{`).exec(text);
  if (!start) return null;
  let depth = 1;
  let at = start.index + start[0].length;
  const from = at;
  for (; at < text.length && depth; at += 1) depth += text[at] === "{" ? 1 : text[at] === "}" ? -1 : 0;
  return text.slice(from, at - 1);
}

function readManifest({ files, read }, folder) {
  const path = `${folder}src/main/AndroidManifest.xml`;
  const result = { path, permissions: new Map(), form: "phone" };
  const root = files.includes(path) && parseXml(read(path));
  if (!root) return result;
  const features = [];
  for (const { name, attrs, line } of walk(root)) {
    if (/^uses-permission/.test(name) && attrs["tools:node"] !== "remove") result.permissions.set(attrs["android:name"]?.replace("android.permission.", ""), line);
    if (name === "uses-feature" && attrs["android:required"] !== "false") features.push(attrs["android:name"] ?? "");
  }
  result.form = FORMS.find(([, pattern]) => features.some((feature) => pattern.test(feature)))?.[0] ?? "phone";
  return result;
}

function readTarget(text, resolve) {
  const found = [];
  for (const match of text.matchAll(/\btargetSdk(?:Version)?\b\s*(?:=|\(|\{\s*version\s*=\s*release\s*\(|[ \t])\s*([^\n]+)/g)) {
    const value = resolve(match[1]);
    found.push({ value: value && /^\d+$/.test(value) ? Number(value) : null, line: lineAt(text, match.index) });
  }
  const known = found.filter(({ value }) => value !== null).sort((a, b) => a.value - b.value);
  return known[0] ?? (found[0] ? { value: null, line: found[0].line } : null);
}

function readApp(project, path, resolve) {
  const { files, read } = project;
  const text = stripComments(read(path));
  const folder = path.split("/").slice(0, -1).map((part) => `${part}/`).join("");
  const target = readTarget(text, resolve);
  const shared = target ? null : files.filter((file) => isGradle(file) || isBuildCode(file)).map((file) => ({ file, ...readTarget(stripComments(read(file)), resolve) })).find(({ value }) => value);
  const release = block(block(text, "buildTypes") ?? "", "release");
  const minify = /\b(?:isM|m)inifyEnabled\b\s*(?:=|\(|\s)\s*([^\n]+)/.exec(release ?? "");
  const isFlutter = /\bflutter\b/.test(text);
  return {
    path,
    name: folder.replace(/\/$/, "") || "app",
    target: { value: target?.value ?? shared?.value ?? null, path: shared ? shared.file : path, line: target?.line ?? shared?.line ?? 1 },
    shrinks: minify ? { true: true, false: false }[resolve(minify[1])] ?? null : isFlutter || !/\bandroid\s*\{/.test(text) ? null : false,
    manifest: readManifest(project, folder),
  };
}

function readBilling({ files, read }, resolve) {
  const found = [];
  for (const path of files.filter((file) => isGradle(file) || isCatalog(file))) {
    const text = isCatalog(path) ? read(path).replace(/^\s*#.*$/gm, "") : stripComments(read(path));
    const add = (index, version) => found.push({ version: resolve(version), path, line: lineAt(text, index) });
    for (const match of text.matchAll(/com\.android\.billingclient:billing(?:-ktx)?:([^"'\s]+)/g)) add(match.index, match[1]);
    for (const match of text.matchAll(/^.*com\.android\.billingclient(?::billing(?:-ktx)?)?["'].*?\bversion(?:\.ref)?\s*[=:]\s*["']([^"']+)["']/gm)) add(match.index, /version\.ref/.test(match[0]) ? `libs.versions.${match[1]}` : match[1]);
  }
  return found;
}

const FLEXIBLE = /max-page-size=16384|SUPPORT_FLEXIBLE_PAGE_SIZES/;

/** Finds native code that won't work with 16 KB pages. */
function readNative({ files, read, full }, resolve) {
  const problems = [];
  for (const path of files.filter((file) => /(?:^|\/)(?:arm64-v8a|x86_64)\/[^/]+\.so$/.test(file))) {
    if (checkLibrary(full(path)) === false) problems.push({ kind: "library", path, line: 1 });
  }
  const isFlexible = files.some((file) => /(?:CMakeLists\.txt|\.mk|\.cmake|\.gradle|\.gradle\.kts)$/.test(file) && FLEXIBLE.test(read(file)));
  for (const path of files.filter(isGradle)) {
    const text = stripComments(read(path));
    const ndk = /\bndkVersion\b\s*(?:=|\(|\s)\s*([^\n]+)/.exec(text);
    if (isFlexible || !ndk || !/\bexternalNativeBuild\b/.test(text)) continue;
    const version = resolve(ndk[1]);
    if (version && parseInt(version, 10) < 28) problems.push({ kind: "ndk", version: parseInt(version, 10), path, line: lineAt(text, ndk.index) });
  }
  return problems;
}

export function readAndroid(project) {
  const { files, read } = project;
  const gradle = files.filter(isGradle);
  const isApp = (path) =>
    /com\.android\.application["')](?!.*\bapply\s*\(?\s*false)|\blibs\.plugins\.[\w.]*android[\w.]*application\b(?!.*\bapply\s*\(?\s*false)|\bapplicationId\b/.test(stripComments(read(path)));
  const paths = gradle.filter(isApp);
  if (!paths.length) return null;
  const resolve = createResolver(project);
  return { apps: paths.map((path) => readApp(project, path, resolve)), billing: readBilling(project, resolve), native: readNative(project, resolve) };
}
