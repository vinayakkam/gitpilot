#!/usr/bin/env node
// Writes the GitHub release text for one version: what to download, then that version's
// CHANGELOG.md section. The release job publishes it, so no release goes out without notes.
//
//   node scripts/release-notes.mjs <version> [out-file]
//
// Fails when CHANGELOG.md has no section for the version: a release with nothing to say is the
// thing this script exists to prevent.
import { readFileSync, writeFileSync } from "node:fs";
import { changelogSection } from "./notes.mjs";

const [version, out = "release-notes.md"] = process.argv.slice(2);
if (!version) {
  console.error("usage: release-notes.mjs <version> [out-file]");
  process.exit(2);
}

const section = changelogSection(readFileSync("CHANGELOG.md", "utf8"), version);
if (!section) {
  console.error(`CHANGELOG.md has no "## ${version}" section. Add one before tagging v${version}.`);
  process.exit(1);
}

const pre = version.includes("-");
const pkgver = version.replace(/-/g, "_");
const lines = [];
if (pre) {
  lines.push(
    "> **Pre-release.** It isn't offered as an in-app update. To try it, download it below, or turn on",
    "> Settings → Updates → pre-releases and GitPilot will offer it as a download.",
    "",
  );
}
lines.push(
  "| | |",
  "|---|---|",
  `| **Windows** | \`GitPilot_${version}_x64-setup.exe\` · \`GitPilot_${version}_x64_en-US.msi\` |`,
  `| **Debian / Ubuntu** | \`GitPilot_${version}_amd64.deb\` |`,
  `| **Any Linux** | \`GitPilot_${version}_amd64.AppImage\` |`,
  `| **Arch / CachyOS** | \`gitpilot-bin-${pkgver}-1-x86_64.pkg.tar.zst\` |`,
  "",
  "Git must already be installed. Updating keeps your repositories, settings and keys.",
  "",
  "---",
  "",
  section,
  "",
);
writeFileSync(out, lines.join("\n"));
console.log(`Wrote ${out} for ${version}`);
