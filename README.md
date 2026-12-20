# store-deadline-check

[![CI](https://github.com/m7amdelbana/store-deadline-check/actions/workflows/ci.yml/badge.svg)](https://github.com/m7amdelbana/store-deadline-check/actions/workflows/ci.yml)
[![Dates](https://github.com/m7amdelbana/store-deadline-check/actions/workflows/dates.yml/badge.svg)](https://github.com/m7amdelbana/store-deadline-check/actions/workflows/dates.yml)
![Node 18.3+](https://img.shields.io/badge/node-18.3%2B-blue)
[![MIT license](https://img.shields.io/badge/license-MIT-green)](LICENSE)

**Know which App Store and Google Play deadlines will block your next release, before they do.**

Apple and Google raise their requirements several times a year, on pages that are easy to miss. This tool reads your project and shows what blocks you today, what's coming, and how many days you have left.

![Terminal output listing store deadlines for the demo app, sorted by date](docs/demo.svg)

- **Only what affects you:** it compares each deadline with your own project settings
- **Any day you like:** ask whether you could release on a future date
- **In your calendar:** export your app's deadlines with a reminder 30 days before
- **Dates you can trust:** each one links to the official page, and a weekly job confirms that the page still says it
- **Nothing to set up:** no dependencies, only Node 18.3 or later. It works offline and never changes your files

[Quick start](#quick-start) · [What it checks](#what-it-checks) · [GitHub Actions](#github-actions) · [Options](#options) · [Where the dates come from](#where-the-dates-come-from) · [Limits](#limits)

## Quick start

Run it on an iOS project, an Android project, or a folder with both:

```sh
npx github:m7amdelbana/store-deadline-check path/to/app
```

Could you release on a certain day?

```sh
npx github:m7amdelbana/store-deadline-check path/to/app --date 2027-04-01
```

Put your app's deadlines in your calendar:

```sh
npx github:m7amdelbana/store-deadline-check path/to/app --format calendar > deadlines.ics
```

Check the native libraries in a finished Android build, including those from your dependencies:

```sh
npx github:m7amdelbana/store-deadline-check --build app-release.aab
```

## What it checks

Dates as of December 20, 2026. Run with `--list` to see every date with its source.

| Check | Store | What must be true | Next date |
| --- | --- | --- | --- |
| `ios-sdk` | App Store | Uploads are built with a recent enough Xcode | April 2027 |
| `ios-target` | App Store | The app's minimum iOS version isn't too old | April 2027 |
| `ios-scenes` | App Store | The app uses scenes, so it opens when built with the iOS 27 SDK | April 2027 |
| `privacy-manifest` | App Store | The privacy manifest covers the restricted APIs in your code | In force since May 1, 2024 |
| `target-api` | Google Play | Updates target a recent enough Android version | In force since August 31, 2026 |
| `app-visibility` | Google Play | New users can find the published app | In force since August 31, 2026 |
| `play-billing` | Google Play | The Play Billing Library version is still accepted | August 31, 2027 |
| `page-size` | Google Play | Native libraries support 16 KB memory pages | February 1, 2027 |
| `contacts-permission` | Google Play | Reading all contacts is essential to the app | January 27, 2027 |
| `call-log-permission` | Google Play | The call log isn't used to verify accounts | January 27, 2027 |
| `location-permission` | Google Play | Precise location is declared, for apps that target Android 17 | January 27, 2027 |
| `local-network-permission` | Google Play | Local network access is declared, for apps that target Android 17 | August 25, 2027 |
| `code-shrinking` | Google Play | Large apps are optimized with R8 | February 15, 2027 |

Each result is in one of four groups:

| | Group | Meaning |
| --- | --- | --- |
| ✗ | Blocks your next release | The rule is in force and your app doesn't meet it |
| ! | Coming up | Your app doesn't meet a rule that starts later |
| ? | Check yourself | The rule may apply, but the project alone can't tell |
| ✓ | Fine | Your app meets every date that's been announced |

## GitHub Actions

A weekly run warns you even when nobody is working on the app. Add `.github/workflows/store-deadlines.yml`:

```yaml
name: Store deadlines
on:
  schedule:
    - cron: "0 7 * * 1"
  pull_request:
permissions:
  contents: read
jobs:
  deadlines:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: m7amdelbana/store-deadline-check@main
        with:
          fail-within: 30
```

Problems that block you appear as errors, and deadlines within 90 days as warnings. The job summary has the full table.

| Input | Meaning |
| --- | --- |
| `path` | Project folder to check. The default is the whole repo |
| `build` | An `.aab` or `.apk` whose native libraries should be checked too |
| `xcode` | Xcode version that you upload with |
| `target-sdk` | Android API level, when it can't be read from the project |
| `ignore` | Checks to skip, separated by commas |
| `fail-within` | Also fail when a deadline is this many days away |
| `no-fail` | Set to `true` to never fail the job |

On another CI system, run the command directly. It exits with `0` when nothing blocks you, `1` when something does and `2` when an option is wrong.

## Options

| Option | Meaning |
| --- | --- |
| `--build` | Also check the native libraries in an `.aab` or `.apk` |
| `--date` | Check for this day instead of today |
| `--xcode` | Xcode version that you upload with |
| `--target-sdk` | Android API level, when it can't be read |
| `--ignore` | Skip these checks, separated by commas |
| `--format` | `text` (default), `json`, `github` or `calendar` |
| `--fail-within` | Also fail when a deadline is this many days away |
| `--no-fail` | Always exit with `0` |
| `--list` | Show every deadline and its source |

### What it reads

- **Android:** Gradle files in Groovy or Kotlin, version catalogs, `gradle.properties`, `buildSrc` and the app's manifest. Watch, TV, car and XR apps are compared with their own API levels.
- **iOS:** the Xcode project, `.xcconfig` files, `Info.plist`, `PrivacyInfo.xcprivacy` and your source code.
- **Xcode version:** `.xcode-version`, Fastfile, Bitrise, Codemagic and CircleCI files, and GitHub workflows that upload builds.

## Where the dates come from

Every date is in [src/deadlines.js](src/deadlines.js) with a link to the official page and a short quote from it. Every Monday, [a job](.github/workflows/dates.yml) opens those pages and fails if a quote is gone, so a changed date gets noticed.

Only published dates are included. For example, Google hasn't announced when API level 37 will be required, so this tool doesn't guess. When Apple names only a month, such as April 2027, the first day of that month is used and the result says "about".

If your copy is older than 90 days, it tells you to update.

## Limits

- It can't see settings in App Store Connect or Play Console, such as age ratings, data safety forms or time extensions that Google gave you.
- Google's memory limits from February 15, 2027 depend on how the app runs, so they aren't checked.
- Permissions that a dependency adds to your manifest aren't seen.
- If the Play Billing Library comes inside another SDK, its version isn't seen.
- For Flutter apps, give the API level with `--target-sdk`.
- Projects without an `.xcodeproj` in the repo, such as those made by Tuist or Expo, need to be generated first.

It helps you plan releases. The official pages always decide.

## Similar tools

- [Greenlight](https://github.com/RevylAI/greenlight) checks an app against the stores' review rules in general. Use it before you submit.
- [Google's 16 KB guide](https://developer.android.com/guide/practices/page-sizes) has more ways to test native libraries.
- [applink-doctor](https://github.com/m7amdelbana/applink-doctor), [mobile-rtl-lint](https://github.com/m7amdelbana/mobile-rtl-lint) and [web-rtl-lint](https://github.com/m7amdelbana/web-rtl-lint) are my other tools for app developers.

This project does one thing: it tells you what's due, and when.

## Contributing

Missing a deadline, or found a wrong result? [Open an issue](https://github.com/m7amdelbana/store-deadline-check/issues) with a link to the official page or the lines that caused it. For a code change, please add a test:

```sh
npm test
npm run dates      # confirms the dates on the official pages
npm run screenshot # only if the demo output changed
```

## License

[MIT](LICENSE)
