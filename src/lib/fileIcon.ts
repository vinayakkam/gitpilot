import {
  Binary,
  Braces,
  Coffee,
  Database,
  FileArchive,
  FileAudio,
  FileCode,
  FileCog,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileType,
  FileVideo,
  File as FileIcon,
  Gem,
  GitBranch,
  Hash,
  KeyRound,
  Lock,
  Package,
  PenTool,
  Rss,
  Scale,
  Settings2,
  Ship,
  Terminal,
  Workflow,
  type LucideIcon,
} from "lucide-react";

/** Which family a file belongs to; it picks the colour, the icon says which file it is. */
export type FileTone = "code" | "markup" | "style" | "data" | "doc" | "image" | "media" | "archive" | "config" | "plain";

export interface FileLook {
  Icon: LucideIcon;
  tone: FileTone;
  /** What a screen reader (and the tooltip) calls this kind of file. */
  label: string;
}

const TONE_CLASS: Record<FileTone, string> = {
  code: "text-file-code",
  markup: "text-file-markup",
  style: "text-file-style",
  data: "text-file-data",
  doc: "text-file-doc",
  image: "text-file-image",
  media: "text-file-media",
  archive: "text-file-archive",
  config: "text-file-config",
  plain: "text-faint",
};

export const toneClass = (tone: FileTone): string => TONE_CLASS[tone];

const look = (Icon: LucideIcon, tone: FileTone, label: string): FileLook => ({ Icon, tone, label });

/** Files recognised by their whole name, which beats the extension (package.json is not just JSON). */
const BY_NAME: Record<string, FileLook> = {
  "package.json": look(Package, "data", "npm manifest"),
  "package-lock.json": look(Lock, "config", "Lockfile"),
  "cargo.toml": look(Package, "data", "Cargo manifest"),
  "cargo.lock": look(Lock, "config", "Lockfile"),
  "pnpm-lock.yaml": look(Lock, "config", "Lockfile"),
  "yarn.lock": look(Lock, "config", "Lockfile"),
  "bun.lockb": look(Lock, "config", "Lockfile"),
  "composer.lock": look(Lock, "config", "Lockfile"),
  "poetry.lock": look(Lock, "config", "Lockfile"),
  dockerfile: look(Ship, "config", "Dockerfile"),
  "docker-compose.yml": look(Ship, "config", "Compose file"),
  "docker-compose.yaml": look(Ship, "config", "Compose file"),
  makefile: look(Workflow, "config", "Makefile"),
  ".gitignore": look(GitBranch, "config", "Git ignore rules"),
  ".gitattributes": look(GitBranch, "config", "Git attributes"),
  ".gitmodules": look(GitBranch, "config", "Git submodules"),
  ".editorconfig": look(Settings2, "config", "Editor config"),
  ".npmrc": look(Settings2, "config", "Config"),
  ".nvmrc": look(Settings2, "config", "Config"),
  license: look(Scale, "doc", "Licence"),
  "license.md": look(Scale, "doc", "Licence"),
  "license.txt": look(Scale, "doc", "Licence"),
  licence: look(Scale, "doc", "Licence"),
  "readme.md": look(FileText, "doc", "Readme"),
  "changelog.md": look(FileText, "doc", "Changelog"),
};

/** Files recognised by extension. */
const BY_EXT: Record<string, FileLook> = {
  // Code
  ts: look(FileCode, "code", "TypeScript"),
  tsx: look(FileCode, "code", "TypeScript (JSX)"),
  mts: look(FileCode, "code", "TypeScript"),
  cts: look(FileCode, "code", "TypeScript"),
  js: look(FileCode, "code", "JavaScript"),
  jsx: look(FileCode, "code", "JavaScript (JSX)"),
  mjs: look(FileCode, "code", "JavaScript"),
  cjs: look(FileCode, "code", "JavaScript"),
  rs: look(FileCode, "code", "Rust"),
  py: look(FileCode, "code", "Python"),
  go: look(FileCode, "code", "Go"),
  rb: look(Gem, "code", "Ruby"),
  java: look(Coffee, "code", "Java"),
  kt: look(FileCode, "code", "Kotlin"),
  swift: look(FileCode, "code", "Swift"),
  c: look(FileCode, "code", "C"),
  h: look(FileCode, "code", "C header"),
  cpp: look(FileCode, "code", "C++"),
  cc: look(FileCode, "code", "C++"),
  hpp: look(FileCode, "code", "C++ header"),
  cs: look(FileCode, "code", "C#"),
  php: look(FileCode, "code", "PHP"),
  lua: look(FileCode, "code", "Lua"),
  dart: look(FileCode, "code", "Dart"),
  ex: look(FileCode, "code", "Elixir"),
  exs: look(FileCode, "code", "Elixir"),
  hs: look(FileCode, "code", "Haskell"),
  scala: look(FileCode, "code", "Scala"),
  zig: look(FileCode, "code", "Zig"),
  // Shells and scripts
  sh: look(Terminal, "code", "Shell script"),
  bash: look(Terminal, "code", "Shell script"),
  zsh: look(Terminal, "code", "Shell script"),
  fish: look(Terminal, "code", "Shell script"),
  ps1: look(Terminal, "code", "PowerShell script"),
  bat: look(Terminal, "code", "Batch file"),
  cmd: look(Terminal, "code", "Batch file"),
  // Markup
  html: look(FileCode, "markup", "HTML"),
  htm: look(FileCode, "markup", "HTML"),
  xml: look(FileCode, "markup", "XML"),
  vue: look(FileCode, "markup", "Vue component"),
  svelte: look(FileCode, "markup", "Svelte component"),
  astro: look(FileCode, "markup", "Astro component"),
  // Styles
  css: look(PenTool, "style", "Stylesheet"),
  scss: look(PenTool, "style", "Stylesheet"),
  sass: look(PenTool, "style", "Stylesheet"),
  less: look(PenTool, "style", "Stylesheet"),
  // Data and config
  json: look(Braces, "data", "JSON"),
  jsonc: look(Braces, "data", "JSON"),
  json5: look(Braces, "data", "JSON"),
  yaml: look(FileCog, "data", "YAML"),
  yml: look(FileCog, "data", "YAML"),
  toml: look(FileCog, "data", "TOML"),
  ini: look(Settings2, "config", "Config"),
  conf: look(Settings2, "config", "Config"),
  cfg: look(Settings2, "config", "Config"),
  env: look(KeyRound, "config", "Environment file"),
  sql: look(Database, "data", "SQL"),
  db: look(Database, "data", "Database"),
  sqlite: look(Database, "data", "Database"),
  csv: look(FileSpreadsheet, "data", "Spreadsheet"),
  tsv: look(FileSpreadsheet, "data", "Spreadsheet"),
  xlsx: look(FileSpreadsheet, "data", "Spreadsheet"),
  // Documents
  md: look(FileText, "doc", "Markdown"),
  mdx: look(FileText, "doc", "Markdown"),
  txt: look(FileText, "doc", "Text"),
  rst: look(FileText, "doc", "Text"),
  pdf: look(FileText, "doc", "PDF"),
  docx: look(FileText, "doc", "Word document"),
  rss: look(Rss, "doc", "Feed"),
  // Pictures
  png: look(FileImage, "image", "Image"),
  jpg: look(FileImage, "image", "Image"),
  jpeg: look(FileImage, "image", "Image"),
  gif: look(FileImage, "image", "Image"),
  webp: look(FileImage, "image", "Image"),
  avif: look(FileImage, "image", "Image"),
  bmp: look(FileImage, "image", "Image"),
  ico: look(FileImage, "image", "Icon"),
  svg: look(FileImage, "image", "Vector image"),
  // Sound and video
  mp3: look(FileAudio, "media", "Audio"),
  wav: look(FileAudio, "media", "Audio"),
  flac: look(FileAudio, "media", "Audio"),
  ogg: look(FileAudio, "media", "Audio"),
  mp4: look(FileVideo, "media", "Video"),
  mov: look(FileVideo, "media", "Video"),
  webm: look(FileVideo, "media", "Video"),
  mkv: look(FileVideo, "media", "Video"),
  // Fonts
  woff: look(FileType, "media", "Font"),
  woff2: look(FileType, "media", "Font"),
  ttf: look(FileType, "media", "Font"),
  otf: look(FileType, "media", "Font"),
  // Archives and binaries
  zip: look(FileArchive, "archive", "Archive"),
  tar: look(FileArchive, "archive", "Archive"),
  gz: look(FileArchive, "archive", "Archive"),
  tgz: look(FileArchive, "archive", "Archive"),
  xz: look(FileArchive, "archive", "Archive"),
  zst: look(FileArchive, "archive", "Archive"),
  bz2: look(FileArchive, "archive", "Archive"),
  "7z": look(FileArchive, "archive", "Archive"),
  rar: look(FileArchive, "archive", "Archive"),
  exe: look(Binary, "archive", "Program"),
  dll: look(Binary, "archive", "Library"),
  so: look(Binary, "archive", "Library"),
  dylib: look(Binary, "archive", "Library"),
  wasm: look(Binary, "archive", "WebAssembly"),
  lock: look(Lock, "config", "Lockfile"),
  patch: look(Hash, "code", "Patch"),
  diff: look(Hash, "code", "Patch"),
};

const PLAIN = look(FileIcon, "plain", "File");

/**
 * The icon and colour for a file, from its name. Whole-name matches win over
 * extensions, so `package.json` is a manifest rather than "some JSON".
 */
export function fileLook(name: string): FileLook {
  const lower = name.toLowerCase();
  const byName = BY_NAME[lower];
  if (byName) return byName;
  // ".env.local" and "Dockerfile.dev" are still an environment file and a Dockerfile.
  for (const [key, value] of Object.entries(BY_NAME)) {
    if (key.includes(".") && lower.startsWith(`${key}.`)) return value;
  }
  if (lower.startsWith(".env")) return look(KeyRound, "config", "Environment file");
  const dot = lower.lastIndexOf(".");
  if (dot <= 0) return PLAIN;
  const ext = lower.slice(dot + 1);
  // ".tar.gz" and friends: the inner extension is the interesting one.
  if (ext === "gz" || ext === "xz" || ext === "zst" || ext === "bz2") {
    return BY_EXT[ext] ?? PLAIN;
  }
  return BY_EXT[ext] ?? PLAIN;
}
