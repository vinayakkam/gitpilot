// Turns a CHANGELOG section (Markdown) into plain text for latest.json.
// Older GitPilot versions show update notes as plain text, so the manifest must read well
// without any formatting: section titles on their own line, "•" bullets, no ** or `.
// GitPilot 0.3.1+ renders this format (and Markdown) with headings and lists.

/** A line that is only a picture: `<img …>` or `![alt](url)`. */
export const IMAGE_LINE = /^\s*(?:<img\b[^>]*>|!\[[^\]]*\]\([^)]*\))\s*$/i;

/** @param {string} md */
export function plainNotes(md) {
  const out = [];
  // A plain-text heading is a short line with its first bullet right under it, so nothing may
  // come between the two: not the blank line around a picture, not a blank line in the source.
  let afterHeading = false;
  for (const raw of md.replace(/\r\n/g, "\n").split("\n")) {
    const line = raw.trimEnd();
    // Pictures are for the GitHub release page; as text they'd be a line of HTML.
    if (IMAGE_LINE.test(line) || (afterHeading && line.trim() === "")) continue;
    afterHeading = false;
    const heading = /^#{1,6}\s+(.*)$/.exec(line.trim());
    if (heading) {
      if (out.length && out[out.length - 1] !== "") out.push("");
      out.push(clean(heading[1]));
      afterHeading = true;
      continue;
    }
    const bullet = /^(\s*)(?:[-*]|\d+[.)])\s+(.*)$/.exec(line);
    if (bullet) {
      out.push(`${bullet[1].length >= 2 ? "  " : ""}• ${clean(bullet[2])}`);
      continue;
    }
    if (/^\s+\S/.test(line) && out.length && /•/.test(out[out.length - 1])) {
      out[out.length - 1] += ` ${clean(line.trim())}`;
      continue;
    }
    if (line.trim() === "" && out[out.length - 1] === "") continue;
    out.push(clean(line.trim()));
  }
  return out.join("\n").trim();
}

/** @param {string} s */
function clean(s) {
  return s
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/__(.+?)__/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, "$1 ($2)");
}

/**
 * This version's section of CHANGELOG.md, without its heading, or null when there is none.
 * @param {string} log
 * @param {string} version
 */
export function changelogSection(log, version) {
  const esc = version.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const m = log.replace(/\r\n/g, "\n").match(new RegExp(`^## ${esc}(?![\\w.-])[^\\n]*\\n([\\s\\S]*?)(?=^## |$(?![\\s\\S]))`, "m"));
  return m ? m[1].trim() : null;
}
