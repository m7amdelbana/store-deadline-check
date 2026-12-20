import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const SKIPPED = new Set(["Pods", "Carthage", "DerivedData", "SourcePackages", "node_modules", "build", "vendor", "dist"]);
const HIDDEN = new Set([".github", ".circleci"]);
const COMMENTS = /("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*')|\/\*[\s\S]*?(?:\*\/|$)|\/\/[^\n]*/g;

/** Removes comments but keeps line breaks, so line numbers stay right. */
export const stripComments = (text) => text.replace(COMMENTS, (all, string) => string ?? all.replace(/[^\n]+/g, " "));
export const lineAt = (text, index) => text.slice(0, index).split("\n").length;

/** Lists a project's own files, without dependencies and build output. */
export function openProject(root) {
  const files = [];
  const visit = (folder) => {
    for (const entry of readdirSync(join(root, folder), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const path = folder ? `${folder}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (SKIPPED.has(entry.name) || (entry.name.startsWith(".") && !HIDDEN.has(entry.name))) continue;
        if (!/\.(?:xcframework|framework|bundle)$/.test(entry.name)) visit(path);
      } else if (entry.isFile()) files.push(path);
    }
  };
  visit("");
  const cache = new Map();
  const read = (path) => {
    if (!cache.has(path)) cache.set(path, readFileSync(join(root, path), "utf8"));
    return cache.get(path);
  };
  return { root, files, read, full: (path) => join(root, path) };
}
