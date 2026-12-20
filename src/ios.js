/** Finds the settings that the App Store's deadlines depend on. */

import { lineAt, stripComments } from "./files.js";
import { lineOf, parsePbxproj } from "./pbxproj.js";

const APP = /^com\.apple\.product-type\.application(?:\.on-demand-install-capable)?$/;
const UPLOADS = /testflight|app-?store|altool|upload|\bpilot\b|\bdeliver\b|fastlane/i;
const XCODE = /\bxcode(?:-version|s|_select|-select)?\b["']?[^\w\n]*(?:version["']?\s*[:=]\s*["']?)?(?:-s\s+)?["']?(?:\/?Applications\/)?(?:Xcode[_-]?)?(\d{2})(?![\d])|\bXcode[_-](\d{2})(?!\d)|osx-xcode-(\d{2})/i;

/** Apple's required reason APIs that can be recognised by name alone. */
const RESTRICTED = [
  ["UserDefaults", "UserDefaults", /\b(?:NS)?UserDefaults\b/],
  ["FileTimestamp", "file dates", /\b(?:contentModificationDateKey|creationDateKey|NSFileModificationDate|NSFileCreationDate|getattrlist|fgetattrlist|fstatat)\b/],
  ["SystemBootTime", "the time since the device started", /\b(?:systemUptime|mach_absolute_time)\b/],
  ["DiskSpace", "free disk space", /\b(?:volumeAvailableCapacity\w*|volumeTotalCapacityKey|systemFreeSize|NSFileSystemFreeSize|statvfs|fstatfs)\b/],
  ["ActiveKeyboards", "the active keyboards", /\bactiveInputModes\b/],
];

const dictionary = (value) => (value && typeof value === "object" && !Array.isArray(value) ? value : {});
const clean = (value) => (typeof value === "string" ? value : undefined);

function readXcconfig(text) {
  const settings = {};
  for (const [, key, value] of text.matchAll(/^\s*(\w+)(?:\[[^\]]*\])?\s*=\s*([^\n]*?)\s*(?:\/\/.*)?$/gm)) settings[key] = value;
  return settings;
}

/** Returns each app target's settings, one set per build configuration. */
function readTargets({ files, read }, path) {
  const objects = dictionary(dictionary(parsePbxproj(read(path))).objects);
  const object = (id) => dictionary(typeof id === "string" ? objects[id] : null);
  const folder = path.split("/").slice(0, -2).map((part) => `${part}/`).join("");
  const layers = (listId) =>
    [object(listId).buildConfigurations ?? []].flat().map((id) => {
      const { name, buildSettings, baseConfigurationReference } = object(id);
      const file = clean(object(baseConfigurationReference).path)?.split("/").at(-1);
      const base = file && files.find((item) => item.startsWith(folder) && item.endsWith(`/${file}`));
      return { name, buildSettings: dictionary(buildSettings), shared: base ? readXcconfig(read(base)) : {} };
    });
  const project = Object.values(objects).find((item) => item?.isa === "PBXProject");
  const defaults = layers(project?.buildConfigurationList);
  const targets = [];
  for (const target of Object.values(objects)) {
    if (target?.isa !== "PBXNativeTarget" || !APP.test(target.productType)) continue;
    const configurations = layers(target.buildConfigurationList).map((own) => {
      const parent = defaults.find((item) => item.name === own.name) ?? { buildSettings: {}, shared: {} };
      const get = (key) => {
        for (const settings of [own.buildSettings, own.shared, parent.buildSettings, parent.shared]) {
          const value = clean(settings[key]);
          if (value !== undefined && value !== "$(inherited)") return { value, line: lineOf(settings, key) ?? 1 };
        }
        return null;
      };
      return get;
    });
    const isIos = (get) => {
      const platforms = `${get("SUPPORTED_PLATFORMS")?.value ?? ""} ${get("SDKROOT")?.value ?? ""}`;
      return /iphone/.test(platforms) || !/macosx|watch|appletv|xros/.test(platforms);
    };
    if (configurations.length && configurations.every(isIos)) targets.push({ name: clean(target.name) ?? "app", folder, path, configurations });
  }
  return targets;
}

function readDeployment({ configurations, path }) {
  const versions = configurations.map((get) => get("IPHONEOS_DEPLOYMENT_TARGET")).filter((item) => /^\d+(?:\.\d+)*$/.test(item?.value ?? ""));
  const lowest = versions.sort((a, b) => parseFloat(a.value) - parseFloat(b.value))[0];
  return lowest ? { value: lowest.value, path, line: lowest.line } : null;
}

/** Returns true, false, or null when the Info.plist can't be found. */
function usesScenes({ configurations, folder }, { files, read }, code) {
  if (code.scenes) return { value: true };
  let missing = null;
  for (const get of configurations) {
    if (get("INFOPLIST_KEY_UIApplicationSceneManifest_Generation")?.value === "YES") continue;
    const file = get("INFOPLIST_FILE")?.value.replace(/^\$[({](?:SRCROOT|PROJECT_DIR)[)}]\//, "");
    const path = file && files.find((item) => item.toLowerCase() === (folder + file).toLowerCase());
    if (!path) return { value: null };
    if (!/<key>\s*UIApplicationSceneManifest\s*<\/key>/.test(read(path).replace(/<!--[\s\S]*?(?:-->|$)/g, ""))) missing ??= path;
  }
  return missing ? { value: false, path: missing, line: 1 } : { value: true };
}

function readCode({ files, read }) {
  const code = { scenes: false, uses: new Map() };
  for (const path of files.filter((file) => /\.(?:swift|mm?)$/.test(file) && !/(?:^|\/)\w*(?:Tests?|UITests)\//.test(file))) {
    const text = stripComments(read(path));
    code.scenes ||= /\bconfigurationForConnecting(?:SceneSession:)?\b|@main\s+(?:(?:public|final)\s+)*struct\s+\w+\s*:\s*(?:SwiftUI\.)?App\b/.test(text);
    for (const [category, , pattern] of RESTRICTED) {
      const match = !code.uses.has(category) && pattern.exec(text);
      if (match) code.uses.set(category, { path, line: lineAt(text, match.index) });
    }
  }
  return code;
}

function readPrivacy({ files, read }, code) {
  const manifests = files.filter((file) => file.endsWith(".xcprivacy"));
  const declared = manifests.map((file) => read(file).replace(/<!--[\s\S]*?(?:-->|$)/g, "")).join("\n");
  const missing = RESTRICTED.filter(([category]) => code.uses.has(category) && !declared.includes(`NSPrivacyAccessedAPICategory${category}<`));
  return { exists: manifests.length > 0, missing: missing.map(([category, label]) => ({ category, label, ...code.uses.get(category) })) };
}

/** Finds the Xcode version that CI uses for uploads. */
function readXcodeVersion({ files, read }) {
  const found = [];
  for (const path of files) {
    const isWorkflow = /^(?:\.github\/workflows\/.+|\.circleci\/config)\.ya?ml$/.test(path);
    const isVersionFile = /(?:^|\/)\.xcode-version$/.test(path);
    if (!isWorkflow && !isVersionFile && !/(?:^|\/)(?:bitrise\.yml|codemagic\.yaml|Fastfile)$/.test(path)) continue;
    const text = read(path).replace(/(^|\s)#.*$/gm, "$1");
    if (isWorkflow && !UPLOADS.test(text)) continue;
    text.split("\n").forEach((content, index) => {
      const match = isVersionFile ? /^\s*(\d{2})\b/.exec(content) : XCODE.exec(content);
      if (match) found.push({ value: Number(match.slice(1).find(Boolean)), path, line: index + 1 });
    });
  }
  return found.sort((a, b) => a.value - b.value)[0] ?? null;
}

export function readIos(project) {
  const targets = project.files.filter((file) => /\.xcodeproj\/project\.pbxproj$/.test(file)).flatMap((path) => readTargets(project, path));
  if (!targets.length) return null;
  const code = readCode(project);
  return {
    apps: targets.map((target) => ({ name: target.name, deployment: readDeployment(target), scenes: usesScenes(target, project, code) })),
    privacy: readPrivacy(project, code),
    xcode: readXcodeVersion(project),
  };
}
