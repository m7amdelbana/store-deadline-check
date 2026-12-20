/** Reads Xcode's project.pbxproj format into plain objects. */

const LINES = Symbol("lines");
const SPACE = /(?:\s+|\/\*[\s\S]*?(?:\*\/|$)|\/\/[^\n]*)*/y;
const WORD = /[^\s;,=(){}"]+/y;
const QUOTED = /"((?:[^"\\]|\\[\s\S])*)"/y;

export function parsePbxproj(text) {
  let at = 0;
  let line = 1;
  let counted = 0;
  const take = (pattern) => {
    pattern.lastIndex = at;
    const match = pattern.exec(text);
    if (match) at = pattern.lastIndex;
    return match;
  };
  const expect = (char) => {
    take(SPACE);
    if (text[at] !== char) throw new SyntaxError(`expected ${char}`);
    at += 1;
  };
  const currentLine = () => {
    for (; counted < at; counted += 1) if (text[counted] === "\n") line += 1;
    return line;
  };
  const value = () => {
    take(SPACE);
    if (text[at] === "{") {
      at += 1;
      const object = Object.create(null);
      object[LINES] = {};
      for (;;) {
        take(SPACE);
        if (text[at] === "}") return (at += 1), object;
        const key = value();
        if (typeof key !== "string") throw new SyntaxError("expected a key");
        object[LINES][key] = currentLine();
        expect("=");
        object[key] = value();
        expect(";");
      }
    }
    if (text[at] === "(") {
      at += 1;
      const list = [];
      for (;;) {
        take(SPACE);
        if (text[at] === ")") return (at += 1), list;
        list.push(value());
        take(SPACE);
        if (text[at] === ",") at += 1;
      }
    }
    const quoted = take(QUOTED);
    if (quoted) return quoted[1].replace(/\\(.)/g, "$1");
    const word = take(WORD);
    if (!word) throw new SyntaxError("expected a value");
    return word[0];
  };
  try {
    return value();
  } catch {
    return null;
  }
}

export const lineOf = (object, key) => object?.[LINES]?.[key];
