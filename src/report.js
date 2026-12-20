import { readFileSync } from "node:fs";
import { CHECKS } from "./deadlines.js";

export const VERSION = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;
export const SOON = 90;
export const GROUPS = { blocked: "Blocks your next release", upcoming: "Coming up", review: "Check yourself", ok: "Fine" };
export const MARKS = { blocked: "✗", upcoming: "!", review: "?", ok: "✓" };
const COLORS = { blocked: "31", upcoming: "33", review: "36", ok: "32" };
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const count = (number, noun) => `${number} ${noun}${number === 1 ? "" : "s"}`;

export function dateText(date) {
  const [year, month, day] = date.split("-").map(Number);
  return `${MONTHS[month - 1]} ${day}, ${year}`;
}

/** Such as 'in 43 days · February 1, 2027'. */
export function when({ date, label, days }) {
  if (!date) return "";
  const name = label ?? dateText(date);
  if (days <= 0) return `since ${name}`;
  return `${label ? "in about" : "in"} ${count(days, "day")} · ${name}`;
}

export function summary(results) {
  const number = (status) => results.filter((result) => result.status === status).length;
  const next = results.find((result) => result.status === "upcoming");
  const blocked = number("blocked");
  if (!blocked && !next) return "No known deadline blocks your releases.";
  const parts = [blocked ? `${count(blocked, "problem")} ${blocked === 1 ? "blocks" : "block"} your next release.` : "You can release today."];
  if (next) parts.push(`Next deadline: ${next.label ?? dateText(next.date)}, ${next.label ? "in about" : "in"} ${count(next.days, "day")}.`);
  return parts.join(" ");
}

const extensionNote = ({ extension }) => (extension ? ` You can ask Google for more time, until ${dateText(extension)}.` : "");

export function text(results, { color = false, note } = {}) {
  const paint = (code, value) => (color ? `\x1b[${code}m${value}\x1b[0m` : value);
  const lines = [];
  for (const [status, title] of Object.entries(GROUPS)) {
    const group = results.filter((result) => result.status === status);
    if (!group.length) continue;
    lines.push(paint("1", title));
    for (const result of group) {
      const { store, check, message, fix, path, line } = result;
      const time = when(result);
      lines.push(`  ${paint(COLORS[status], MARKS[status])} ${store}: ${message}${time ? paint(COLORS[status], `  ${time}`) : ""}`);
      if (status === "ok") continue;
      if (fix) lines.push(`    → ${fix}${extensionNote(result)}`);
      lines.push(paint("2", `    ${check}${path ? `  ${path}:${line}` : ""}`));
    }
    lines.push("");
  }
  return [...lines, summary(results), ...(note ? [note] : [])].join("\n");
}

export const json = (results) => JSON.stringify({ results }, null, 2);

export function github(results, prefix = "") {
  const escape = (value) => value.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
  const property = (value) => escape(value).replace(/:/g, "%3A").replace(/,/g, "%2C");
  const lines = [];
  for (const result of results) {
    const { status, check, store, message, fix, path, line } = result;
    const level = status === "blocked" ? "error" : status === "upcoming" && result.days <= SOON ? "warning" : null;
    if (!level) continue;
    const place = path ? `file=${property(prefix + path)},line=${line},` : "";
    lines.push(`::${level} ${place}title=${property(check)}::${escape(`${store}: ${message} (${when(result)})\n${fix ?? ""}${extensionNote(result)}`)}`);
  }
  return [...lines, summary(results)].join("\n");
}

export function markdown(results) {
  const cell = (value) => value.replace(/\|/g, "\\|").replace(/</g, "&lt;");
  const rows = results.map((result) => `| ${MARKS[result.status]} | ${result.store} | ${cell(result.message)} | ${when(result)} | ${result.status === "ok" ? "" : cell(`${result.fix ?? ""}${extensionNote(result)}`)} |`);
  return ["### store-deadline-check", "", summary(results), "", "| | Store | Result | When | Fix |", "| --- | --- | --- | --- | --- |", ...rows, ""].join("\n");
}

/** Deadlines that are still ahead, as a calendar file with a reminder 30 days before. */
export function calendar(results, today) {
  const escape = (value) => value.replace(/([\\;,])/g, "\\$1").replace(/\n/g, "\\n");
  const fold = (line) => {
    const parts = [];
    let part = "";
    for (const char of line) {
      if (Buffer.byteLength(part + char) > 74) {
        parts.push(part);
        part = "";
      }
      part += char;
    }
    return [...parts, part].join("\r\n ");
  };
  const compact = (date) => date.replace(/-/g, "");
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//store-deadline-check//EN", "CALSCALE:GREGORIAN"];
  const used = new Map();
  for (const { store, check, message, fix, date, source } of results.filter((result) => result.date > today)) {
    const id = `${check}-${compact(date)}`;
    used.set(id, (used.get(id) ?? 0) + 1);
    const next = new Date(Date.parse(date) + 86_400_000).toISOString().slice(0, 10);
    lines.push(
      "BEGIN:VEVENT",
      `UID:${id}-${used.get(id)}@store-deadline-check`,
      `DTSTAMP:${compact(today)}T000000Z`,
      `DTSTART;VALUE=DATE:${compact(date)}`,
      `DTEND;VALUE=DATE:${compact(next)}`,
      `SUMMARY:${escape(`${store}: ${message}`)}`,
      `DESCRIPTION:${escape(`${fix}\n${source}`)}`,
      "TRANSP:TRANSPARENT",
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      "TRIGGER:-P30D",
      `DESCRIPTION:${escape(message)}`,
      "END:VALARM",
      "END:VEVENT",
    );
  }
  return [...lines, "END:VCALENDAR"].map(fold).join("\r\n");
}

/** Every known deadline from today on, plus the newest one already in force. */
export function list(today) {
  const lines = [];
  for (const [check, { store, meaning, steps }] of Object.entries(CHECKS)) {
    lines.push(`${check}  ${store}: ${meaning}`);
    const current = steps.filter((step) => step.date <= today).at(-1);
    for (const step of steps.filter((item) => item === current || item.date > today)) {
      lines.push(`  ${step.date <= today ? "since" : "from"} ${step.label ?? dateText(step.date)}${step.min ? `, at least ${step.min}` : ""}`, `  ${step.source}`);
    }
    lines.push("");
  }
  return lines.join("\n").trimEnd();
}
