import { readAndroid } from "./android.js";
import { CHECKS } from "./deadlines.js";
import { openProject } from "./files.js";
import { readIos } from "./ios.js";
import { checkArchive } from "./native.js";

const DAY = 86_400_000;
const ORDER = ["blocked", "upcoming", "review", "ok"];

export const daysBetween = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / DAY);

/** Collects results and decides from the dates whether each one blocks a release. */
class Report {
  constructor(today) {
    this.today = today;
    this.results = [];
  }

  add(check, status, message, { fix, step, place } = {}) {
    const { date, label, extension, source } = step ?? {};
    const dated = date && { date, ...(label && { label }), days: daysBetween(this.today, date), source };
    const more = extension && date <= this.today && this.today < extension && { extension };
    this.results.push({ store: CHECKS[check].store, check, status, message, ...(fix && { fix }), ...dated, ...more, ...place });
  }

  /** A problem that blocks releases from the step's date on. */
  problem(check, message, fix, place, step = CHECKS[check].steps[0]) {
    this.add(check, step.date <= this.today ? "blocked" : "upcoming", message, { fix, step, place });
  }

  review(check, message, fix, place) {
    this.add(check, "review", message, { fix, step: this.next(check), place });
  }

  /** The next deadline, or the last one when all have passed. */
  next(check) {
    const { steps } = CHECKS[check];
    return steps.find((step) => step.date > this.today) ?? steps.at(-1);
  }

  /** Compares a version with every minimum the store has announced. */
  version(check, value, { form = "min", message, fix, ok, place }) {
    const steps = CHECKS[check].steps.filter((step) => step[form]);
    const failed = steps.filter((step) => value < step[form]);
    if (!failed.length) return this.add(check, "ok", ok, { place });
    const inForce = failed.filter((step) => step.date <= this.today);
    const step = inForce.at(-1) ?? failed[0];
    this.problem(check, message(step[form], inForce.length > 0), fix(step[form]), place, step);
  }
}

function checkAndroid({ apps, billing, native }, report, { targetSdk, builds }) {
  const prefix = (app) => (apps.length > 1 ? `${app.name}: ` : "");
  for (const app of apps) {
    const { path, line } = app.target;
    const target = targetSdk ?? app.target.value;
    const place = { path, line };
    const form = app.manifest.form === "phone" ? "min" : app.manifest.form;
    if (target === null) {
      report.review("target-api", `${prefix(app)}Can't read targetSdk`, "Give it with --target-sdk.", place);
    } else {
      const fix = (min) => `Set targetSdk to ${min}, then test the changes in that Android version.`;
      report.version("target-api", target, { form, place, fix, ok: `${prefix(app)}Targets API ${target}`, message: (min) => `${prefix(app)}Targets API ${target}; updates need API ${min}` });
      report.version("app-visibility", target, {
        form,
        place,
        fix,
        ok: `${prefix(app)}New users can find the published app`,
        message: (min, now) => `${prefix(app)}New users with newer phones ${now ? "can't" : "won't"} find the app, because it targets API ${target} instead of ${min}`,
      });
    }
    const permission = (check, name, message, fix) => {
      const at = app.manifest.permissions.get(name);
      if (at) report.review(check, prefix(app) + message, fix, { path: app.manifest.path, line: at });
    };
    permission("contacts-permission", "READ_CONTACTS", "Reads all contacts", "Use the Android Contact Picker, unless the app can't work without full access.");
    permission("call-log-permission", "READ_CALL_LOG", "Reads the call log", "If it's used to verify accounts, use the SMS Retriever API instead.");
    if (target >= 37) {
      permission("location-permission", "ACCESS_FINE_LOCATION", "Uses precise location", "Use the location button, or explain in Play Console why it isn't enough.");
      permission("local-network-permission", "ACCESS_LOCAL_NETWORK", "Uses the local network", "Declare it in Play Console, or use the device picker.");
    }
    if (app.shrinks === false) report.review("code-shrinking", `${prefix(app)}R8 is off in release builds`, "Set minifyEnabled to true if the app has more than 10 MB of DEX code.", { path: app.path, line: 1 });
    if (app.shrinks) report.add("code-shrinking", "ok", `${prefix(app)}Release builds use R8`);
  }

  for (const { version, path, line } of billing) {
    const place = { path, line };
    const major = parseInt(version, 10);
    if (!major) report.review("play-billing", "Can't read the Play Billing version", "Check that it's still accepted.", place);
    else {
      const fix = (min) => (min === CHECKS["play-billing"].steps.at(-1).min ? "Update to the next major version when it's out." : `Update com.android.billingclient:billing to version ${min} or newer.`);
      report.version("play-billing", major, {
        place,
        fix,
        ok: `Play Billing ${version}`,
        message: (min, now) => (now ? `Play Billing ${version} isn't accepted any more` : `Play Billing ${version} stops being accepted`),
      });
    }
  }

  const targets = apps.map((app) => targetSdk ?? app.target.value ?? 35);
  if (Math.max(...targets) < 35) return;
  for (const { kind, version, path, line } of native) {
    const message = kind === "ndk" ? `NDK ${version} builds libraries without 16 KB page support` : `${path.split("/").at(-1)} doesn't support 16 KB pages`;
    report.problem("page-size", message, kind === "ndk" ? "Use NDK 28 or newer." : "Get a newer build of this library.", { path, line });
  }
  if (!builds.length && !native.length) report.review("page-size", "Your dependencies may contain native libraries", "Check a finished build with --build app.aab.");
}

function checkBuild(path, report) {
  const libraries = checkArchive(path);
  const name = path.split(/[\\/]/).at(-1);
  const list = (problem) => libraries.filter((item) => item.problem === problem).map((item) => item.name.split("/").at(-1));
  const names = (items) => {
    const unique = [...new Set(items)];
    return unique.length > 4 ? `${unique.slice(0, 3).join(", ")} and ${unique.length - 3} more` : unique.join(", ");
  };
  const broken = list("library");
  const unaligned = list("packaging");
  if (broken.length) report.problem("page-size", `${name} has libraries without 16 KB page support: ${names(broken)}`, "Update the dependencies they come from.");
  if (unaligned.length) report.problem("page-size", `${name} isn't packaged for 16 KB pages: ${names(unaligned)}`, "Use Android Gradle Plugin 8.5.1 or newer.");
  if (!broken.length && !unaligned.length) report.add("page-size", "ok", libraries.length ? `All ${libraries.length} 64-bit libraries in ${name} support 16 KB pages` : `${name} has no 64-bit native libraries`);
}

function checkIos({ apps, privacy, xcode }, report, options) {
  const prefix = (app) => (apps.length > 1 ? `${app.name}: ` : "");
  const version = options.xcode ?? xcode?.value;
  if (version) {
    report.version("ios-sdk", version, {
      place: options.xcode ? undefined : { path: xcode.path, line: xcode.line },
      ok: `Uploads are built with Xcode ${version}`,
      message: (min) => `Uploads are built with Xcode ${version}; the App Store needs Xcode ${min}`,
      fix: (min) => `Build with Xcode ${min} or newer.`,
    });
  } else report.review("ios-sdk", `Build uploads with Xcode ${report.next("ios-sdk").min} or newer`, "Give your Xcode version with --xcode to check it.");
  for (const app of apps) {
    if (app.deployment) {
      const { value, path, line } = app.deployment;
      report.version("ios-target", parseFloat(value), {
        place: { path, line },
        ok: `${prefix(app)}Supports iOS ${value} and newer`,
        message: (min) => `${prefix(app)}Supports iOS ${value}; the App Store needs iOS ${min} or newer`,
        fix: (min) => `Set IPHONEOS_DEPLOYMENT_TARGET to ${min}.0 or newer.`,
      });
    }
    if (app.scenes.value === false) {
      report.problem("ios-scenes", `${prefix(app)}Won't open when built with Xcode 27, because it doesn't use scenes`, "Add a scene delegate and UIApplicationSceneManifest.", { path: app.scenes.path, line: app.scenes.line });
    } else if (app.scenes.value) report.add("ios-scenes", "ok", `${prefix(app)}Uses scenes`);
  }
  for (const { category, label, path, line } of privacy.missing) {
    const fix = `Add NSPrivacyAccessedAPICategory${category} and a reason to ${privacy.exists ? "PrivacyInfo.xcprivacy" : "a new PrivacyInfo.xcprivacy file"}.`;
    report.review("privacy-manifest", `The code uses ${label}, but no privacy manifest says why. Apple can reject the upload`, fix, { path, line });
  }
  if (!privacy.missing.length) report.add("privacy-manifest", "ok", "The privacy manifest covers the restricted APIs in your code");
}

/** Returns every result, most urgent first. */
export function check({ root, today, builds = [], ...options }) {
  const report = new Report(today);
  const project = root ? openProject(root) : null;
  const android = project && readAndroid(project);
  const ios = project && readIos(project);
  if (android) checkAndroid(android, report, { ...options, builds });
  for (const build of builds) checkBuild(build, report);
  if (ios) checkIos(ios, report, options);
  const rank = (result) => ORDER.indexOf(result.status);
  return {
    found: Boolean(android || ios || builds.length),
    results: report.results.sort((a, b) => rank(a) - rank(b) || (a.date ?? "").localeCompare(b.date ?? "")),
  };
}
