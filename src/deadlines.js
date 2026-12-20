/**
 * Every date comes from the official page in 'source'. 'quote' is text from that page,
 * and scripts/check-dates.js confirms every week that the page still says it.
 */
export const CHECKED_ON = "2026-12-20";

const APPLE_SUBMIT = "https://developer.apple.com/app-store/submitting/";
const APPLE_REQUIREMENTS = "https://developer.apple.com/news/upcoming-requirements/";
const PLAY_TARGET = "https://support.google.com/googleplay/android-developer/answer/11926878";
const PLAY_BILLING = "https://developer.android.com/google/play/billing/deprecation-faq";
const PLAY_DEADLINES = "https://support.google.com/googleplay/android-developer/table/12921780";
const IN_APRIL = { date: "2027-04-01", label: "April 2027" };

const billing = (min, year) => ({
  date: `${year}-08-31`,
  extension: `${year}-11-01`,
  min,
  source: PLAY_BILLING,
  quote: `${min - 1} August 31, ${year} November 1, ${year}`,
});

export const CHECKS = {
  "ios-sdk": {
    store: "App Store",
    meaning: "Uploads are built with a recent enough Xcode",
    steps: [
      { date: "2026-04-28", min: 26, source: APPLE_REQUIREMENTS, quote: "must be built with Xcode 26 or later" },
      { ...IN_APRIL, min: 27, source: APPLE_SUBMIT, quote: "iOS and iPadOS apps must be built with the iOS & iPadOS 27 SDK or later" },
    ],
  },
  "ios-target": {
    store: "App Store",
    meaning: "The app's minimum iOS version isn't too old",
    steps: [
      { date: "2026-09-09", min: 13, source: APPLE_REQUIREMENTS, quote: "must target iOS 13 or later" },
      { ...IN_APRIL, min: 15, source: APPLE_SUBMIT, quote: "and target iOS 15 or later" },
    ],
  },
  "ios-scenes": {
    store: "App Store",
    meaning: "The app uses scenes, so it opens when built with the iOS 27 SDK",
    steps: [
      {
        ...IN_APRIL,
        source: "https://developer.apple.com/documentation/technotes/tn3187-migrating-to-the-uikit-scene-based-life-cycle",
        quote: "UIScene lifecycle will be required when building with the latest SDK; otherwise, your app won’t launch",
      },
    ],
  },
  "privacy-manifest": {
    store: "App Store",
    meaning: "The privacy manifest covers the restricted APIs in your code",
    steps: [
      {
        date: "2024-05-01",
        source: "https://developer.apple.com/documentation/bundleresources/describing-use-of-required-reason-api",
        quote: "Starting May 1, 2024, apps that don’t describe their use of required reason API in their privacy manifest file aren’t accepted",
      },
    ],
  },
  "target-api": {
    store: "Google Play",
    meaning: "Updates target a recent enough Android version",
    steps: [
      { date: "2025-08-31", min: 35, wear: 34, automotive: 34, tv: 34, source: PLAY_TARGET, quote: "Android 15(API level 35) August 31, 2025 August 31, 2025" },
      {
        date: "2026-08-31",
        extension: "2026-11-01",
        min: 36,
        wear: 35,
        automotive: 35,
        tv: 34,
        xr: 34,
        source: PLAY_TARGET,
        quote: "New apps and app updates must target Android 16 (API level 36) or higher to be submitted to Google Play",
      },
    ],
  },
  "app-visibility": {
    store: "Google Play",
    meaning: "New users can find the published app",
    steps: [
      {
        date: "2026-08-31",
        extension: "2026-11-01",
        min: 35,
        wear: 34,
        automotive: 32,
        tv: 33,
        xr: 34,
        source: PLAY_TARGET,
        quote: "Existing apps must target Android 15 (API level 35) or higher to remain available to new users",
      },
    ],
  },
  "play-billing": {
    store: "Google Play",
    meaning: "The Play Billing Library version is still accepted",
    steps: [billing(6, 2024), billing(7, 2025), billing(8, 2026), billing(9, 2027), billing(10, 2028)],
  },
  "page-size": {
    store: "Google Play",
    meaning: "Native libraries support 16 KB memory pages",
    steps: [
      {
        date: "2027-02-01",
        source: "https://developer.android.com/guide/practices/page-sizes",
        quote: "Starting February 1, 2027, if your app updates don't support 16 KB memory page sizes, you won't be able to release these updates",
      },
    ],
  },
  "contacts-permission": {
    store: "Google Play",
    meaning: "Reading all contacts is essential to the app",
    steps: [{ date: "2027-01-27", source: PLAY_DEADLINES, quote: "Apps that don't need broad access must use the Android Contact Picker" }],
  },
  "call-log-permission": {
    store: "Google Play",
    meaning: "The call log isn't used to verify accounts",
    steps: [{ date: "2027-01-27", source: PLAY_DEADLINES, quote: "will no longer permit account verification via phone call as a use case for the READ_CALL_LOG permission" }],
  },
  "location-permission": {
    store: "Google Play",
    meaning: "Precise location is declared, for apps that target Android 17",
    steps: [{ date: "2027-01-27", source: PLAY_DEADLINES, quote: "We're introducing the location button as the recommended minimum scope for precise location" }],
  },
  "local-network-permission": {
    store: "Google Play",
    meaning: "Local network access is declared, for apps that target Android 17",
    steps: [{ date: "2027-08-25", source: PLAY_DEADLINES, quote: "Apps targeting Android 17 or higher (API 37+) must submit a Play Console declaration to use this permission" }],
  },
  "code-shrinking": {
    store: "Google Play",
    meaning: "Large apps are optimized with R8",
    steps: [{ date: "2027-02-15", source: PLAY_DEADLINES, quote: "Apps with >10 MB of DEX code and games with >50 MB must achieve a minimum of 25% coverage" }],
  },
};
