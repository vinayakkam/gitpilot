import type { RepoStatus } from "@/bindings/RepoStatus";
import type { BurnerStep } from "@/bindings/BurnerStep";
import type { Page, Section } from "@/store/AppStore";
import { plural } from "@/lib/format";
import { describe } from "./read";

/** The parts of the app's state a flight looks at, always as they are now. */
export interface Now {
  repoId: number | null;
  page: Page;
  section: Section;
  status: RepoStatus | null;
  statusLoading: boolean;
  busy: string | null;
  /** The newest error notification's id, so a new one means something just went wrong. */
  lastError: number;
  /** Goes up after every operation that worked. */
  revision: number;
  /** AI is on and its privacy notice accepted. */
  ai: boolean;
}

export interface Host {
  now: () => Now;
  go: (section: Section) => void;
  watch: () => void;
  /** Moves the pointer onto an element and says what it is about to do there. */
  point: (el: Element, words: string) => Promise<void>;
  /** The press itself, drawn; the click is the pilot's. */
  press: () => Promise<void>;
  /** Asks before something that lasts. False means no. */
  review: (question: string, detail: string | null, yes: string) => Promise<boolean>;
  /** A dialog only the user should answer is open (or has closed again). */
  yourTurn: (on: boolean) => void;
  /** Resolves at once, or when a pause ends; throws `Stopped` when the flight was stopped. */
  checkpoint: () => Promise<void>;
  /** Milliseconds per typed character, and between looks at the page. */
  typing: number;
  tick: number;
}

export class Stopped extends Error {}
/** A step didn't work; the message says why, in words for the user. */
export class Missed extends Error {}

const sleep = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));
/** A question GitPilot itself asks: its dialogs, fun mode's scenes, the "which remote" menu. */
const asking = () => document.querySelector("dialog[open], [role=menu]") !== null;
const control = (name: string) => () => document.querySelector<HTMLElement>(`[data-burner="${CSS.escape(name)}"]`);
const disabled = (el: Element) => (el as HTMLButtonElement).disabled === true;

/** Looks again every tick until `find` finds something, for about `ms`. Time spent paused doesn't count. */
async function until<T>(host: Host, find: () => T | null | undefined | false, ms: number): Promise<T | null> {
  for (let waited = 0; ; ) {
    await host.checkpoint();
    const from = performance.now();
    const got = find();
    if (got) return got;
    if (waited >= ms) return null;
    await sleep(host.tick);
    waited += performance.now() - from;
  }
}

/** Flies to a control once it is there and enabled, and hands it back. */
async function reach(host: Host, find: () => HTMLElement | null, words: string, missing: string): Promise<HTMLElement> {
  const el = await until(host, () => {
    const e = find();
    return e && !disabled(e) ? e : null;
  }, 4000);
  if (!el) throw new Missed(missing);
  await host.point(el, words);
  await host.checkpoint();
  // The page may have redrawn while the pointer flew.
  const live = el.isConnected ? el : find();
  if (!live || disabled(live)) throw new Missed(missing);
  return live;
}

async function press(host: Host, find: () => HTMLElement | null, words: string, missing: string): Promise<void> {
  const live = await reach(host, find, words, missing);
  await host.press();
  await host.checkpoint();
  live.click();
}

function setValue(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  // React listens for the native setter's change, not for `el.value = …`.
  Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

async function type(host: Host, find: () => HTMLElement | null, text: string, words: string, missing: string): Promise<void> {
  const el = await until(host, find, 4000);
  if (!el) throw new Missed(missing);
  await host.point(el, words);
  // Long text is typed in bigger bites, so nothing takes more than a second or two.
  const bite = Math.max(1, Math.ceil(text.length / 60));
  if (text === "") setValue(el as HTMLInputElement, "");
  for (let i = bite; i - bite < text.length; i += bite) {
    await host.checkpoint();
    const live = (el.isConnected ? el : find()) as HTMLInputElement | null;
    if (!live) throw new Missed(missing);
    setValue(live, text.slice(0, i));
    await sleep(host.typing);
  }
}

/**
 * Waits for what a press set off: the operation ends, any question it raised is answered by the
 * user, the status is read again, and then `done` holds. An error notification, or `done` never
 * holding, means the step didn't work -- and the steps after it must not run.
 */
async function settle(host: Host, before: Now, done: (n: Now) => boolean, failed: string): Promise<void> {
  const started = () => host.now().busy !== null || asking() || host.now().revision > before.revision || host.now().lastError > before.lastError || done(host.now());
  await until(host, started, 2000);
  let calm = 0;
  let theirs = false;
  try {
    while (calm < 3) {
      // While a dialog is up it is the user's move, however long they take.
      if (asking() !== theirs) {
        theirs = !theirs;
        host.yourTurn(theirs);
      }
      const n = host.now();
      calm = !theirs && !n.busy && !n.statusLoading ? calm + 1 : 0;
      await host.checkpoint();
      await sleep(host.tick);
    }
  } finally {
    if (theirs) host.yourTurn(false);
  }
  if (host.now().lastError > before.lastError) throw new Missed(`${failed} The notification says why.`);
  if (!(await until(host, () => done(host.now()), 1500))) throw new Missed(failed);
}

/**
 * Asks, and holds the answer to what was asked: if `what` reads differently by the time the user
 * says yes (a file staged meanwhile, the message edited), that yes was for something else. The
 * pointer waits on the button being asked about, and presses it only after a yes.
 */
async function agree(host: Host, button: { find: () => HTMLElement | null; words: string; missing: string }, what: () => string, question: string, detail: string | null, yes: string): Promise<void> {
  await reach(host, button.find, button.words, button.missing);
  const asked = what();
  if (!(await host.review(question, detail, yes))) throw new Stopped();
  await host.checkpoint();
  if (what() !== asked) throw new Missed("Something changed while you were deciding, so nothing was done. Ask again.");
  await press(host, button.find, button.words, button.missing);
}

const files = (n: Now) => n.status?.files ?? [];
const staged = (n: Now) => files(n).filter((f) => f.area === "staged");
const loose = (n: Now) => files(n).filter((f) => f.area === "unstaged" || f.area === "untracked");

async function openSection(host: Host, section: Section, words: string) {
  const n = host.now();
  if (n.page === "repo" && n.section === section) return;
  const nav = control(`nav-${section}`)();
  if (nav && !disabled(nav)) {
    await host.point(nav, words);
    await host.press();
    await host.checkpoint();
    nav.click();
  } else host.go(section); // Hidden in Settings → Appearance: there is no button to press.
  if (!(await until(host, () => host.now().page === "repo" && host.now().section === section, 2000))) throw new Missed("That page didn't open.");
}

/** Changes, with its filter emptied: a filtered list hides the buttons and files being looked for. */
async function openChanges(host: Host) {
  await openSection(host, "changes", "Open Changes");
  const filter = document.querySelector<HTMLInputElement>('input[aria-label="Filter changed files"]');
  if (filter?.value) await type(host, () => filter, "", "Clear the filter", "The file list changed.");
}

/** Selects one changed file's row (and only it) and returns the row. */
async function row(host: Host, path: string, areas: string[], words: string): Promise<{ find: () => HTMLElement | null }> {
  await openChanges(host);
  const find = () => areas.map((a) => document.getElementById(`file-${a}:${path}`)).find(Boolean) ?? null;
  if (!(await until(host, find, 600))) {
    // Folded away, or too long a list to be drawn whole: the filter brings it up.
    const box = () => document.querySelector<HTMLElement>('input[aria-label="Filter changed files"]');
    await type(host, box, path, `Find ${path}`, "There are no changed files.");
  }
  await press(host, find, words, `${path} isn't in the list any more, or its group is folded.`);
  return { find };
}

async function moveFile(host: Host, path: string, from: string[], button: string, words: string, done: (n: Now) => boolean) {
  const before = host.now();
  const here = files(before).filter((f) => f.path === path);
  if (here.some((f) => f.area === "conflicted")) throw new Missed(`${path} has conflicts. Resolve them first; that's a decision for you.`);
  if (!here.some((f) => from.includes(f.area))) {
    if (here.length === 0) throw new Missed(`${path} has no changes now.`);
    return;
  }
  // Selecting it first matters: the row's button acts on the whole selection.
  const r = await row(host, path, from, words);
  await until(host, () => r.find()?.getAttribute("aria-selected") === "true", 1000);
  const alone = document.querySelectorAll('[aria-label="Changed files"] [aria-selected="true"]').length <= 1;
  if (!alone) throw new Missed("Other files are selected too, so nothing was pressed.");
  await press(host, () => r.find()?.querySelector<HTMLElement>(`[data-burner="${button}"]`) ?? null, words, "GitPilot is busy with something else.");
  await settle(host, before, done, `${path} didn't move.`);
}

/** Carries out one step with the app's own controls. Resolves to a note when there was nothing to do. */
export async function fly(step: BurnerStep, host: Host): Promise<string | void> {
  const words = describe(step);
  // Never on top of something that is still going, such as a background fetch.
  if (!(await until(host, () => !host.now().busy, 60_000))) throw new Missed("GitPilot is still busy with something else.");
  const before = host.now();
  const branch = before.status?.branch;

  switch (step.kind) {
    case "open":
      if (step.place !== "settings") return openSection(host, step.place, words);
      await press(host, control("nav-settings"), words, "Settings didn't open.");
      return;

    case "stageAll":
      if (loose(before).length === 0) {
        if (staged(before).length === 0) throw new Missed("There are no changes to stage.");
        return "already staged";
      }
      await openChanges(host);
      await press(host, control("stage-all"), words, "Nothing can be staged right now.");
      return settle(host, before, (n) => loose(n).length === 0, "Not everything was staged.");

    case "unstageAll":
      if (staged(before).length === 0) return "nothing was staged";
      await openChanges(host);
      await press(host, control("unstage-all"), words, "Nothing can be unstaged right now.");
      return settle(host, before, (n) => staged(n).length === 0, "Not everything was unstaged.");

    case "stageFile":
      return moveFile(host, step.path, ["unstaged", "untracked"], "stage", words, (n) => !loose(n).some((f) => f.path === step.path));

    case "unstageFile":
      return moveFile(host, step.path, ["staged"], "unstage", words, (n) => !staged(n).some((f) => f.path === step.path));

    case "showFile":
      await row(host, step.path, ["conflicted", "unstaged", "untracked", "staged"], words);
      return;

    case "message": {
      await openChanges(host);
      const [first = "", ...rest] = step.text.split("\n");
      notAmending();
      await type(host, control("commit-summary"), first, words, "The commit box isn't there.");
      const body = rest.join("\n").trim();
      const more = control("commit-body");
      if (body || (more() as HTMLTextAreaElement | null)?.value) await type(host, more, body, "The description", "The commit box isn't there.");
      return;
    }

    case "suggestMessage": {
      if (!before.ai) throw new Missed("AI is off, so there's nobody to ask. Turn it on in Settings → AI, or say the message yourself.");
      await openChanges(host);
      notAmending();
      if (staged(before).length === 0) throw new Missed("Stage something first: a message is written from the staged changes.");
      await press(host, control("commit-suggest"), words, "AI suggestions aren't available right now.");
      const first = await until(host, () => control("commit-suggestion")() ?? control("commit-suggest-failed")(), 90_000);
      if (!first || first.dataset.burner !== "commit-suggestion") throw new Missed("The AI didn't suggest a message.");
      return press(host, control("commit-suggestion"), "Take the first one", "The suggestion went away.");
    }

    case "commit": {
      await openChanges(host);
      notAmending();
      const message = (control("commit-summary")() as HTMLInputElement | null)?.value.trim();
      if (!message) throw new Missed("There's no commit message yet. Say “commit with message …”.");
      const count = staged(host.now()).length;
      if (count === 0 && before.status?.state !== "merging") throw new Missed("Nothing is staged, so there's nothing to commit. Say “stage everything” first.");
      const body = (control("commit-body")() as HTMLTextAreaElement | null)?.value.trim();
      const what = () =>
        JSON.stringify([
          (control("commit-summary")() as HTMLInputElement | null)?.value.trim(),
          (control("commit-body")() as HTMLTextAreaElement | null)?.value.trim(),
          host.now().status?.branch.head,
          staged(host.now()).map((f) => f.path),
        ]);
      const oid = host.now().status?.branch.oid;
      const at = host.now();
      const button = { find: control("commit"), words, missing: "The Commit button isn't available. The commit box says why." };
      await agree(host, button, what, `Commit ${plural(count, "file")}${branch?.head ? ` to ${branch.head}` : ""}?`, body ? `${message}\n\n${body}` : message, "Commit");
      return settle(host, at, (n) => n.status?.branch.oid !== oid, "The commit wasn't made. The commit box says why.");
    }

    case "fetch":
      await openToolbar(host);
      await press(host, control("fetch"), words, "There's no remote to fetch from.");
      return settle(host, before, (n) => n.revision > before.revision, "The fetch didn't finish.");

    case "pull": {
      await openToolbar(host);
      const from = branch?.upstream ?? before.status?.remoteTwin?.name;
      if (!from) throw new Missed("This branch has no remote branch to pull from.");
      const what = () => String(host.now().status?.branch.head);
      const at = host.now();
      await agree(host, { find: control("pull"), words, missing: "Pull isn't available right now." }, what, `Pull from ${from}?`, `Brings its commits into ${branch?.head ?? "this branch"} and changes your files.`, "Pull");
      return settle(host, at, (n) => n.revision > at.revision && n.status?.state === "normal", "The pull didn't finish.");
    }

    case "push": {
      await openToolbar(host);
      const to = branch?.upstream ?? before.status?.remoteTwin?.name;
      const ahead = (branch?.upstream ? branch.ahead : before.status?.remoteTwin?.ahead) ?? 0;
      if (branch?.upstream && ahead === 0) return "nothing to push";
      const what = () => JSON.stringify([host.now().status?.branch.head, host.now().status?.branch.oid]);
      const at = host.now();
      await agree(
        host,
        { find: control("push"), words, missing: "Push isn't available. Add a remote first, or make a commit." },
        what,
        to ? `Push ${plural(ahead, "commit")} to ${to}?` : `Publish ${branch?.head ?? "this branch"}?`,
        "Everyone with access to the remote can see it afterwards.",
        to ? "Push" : "Publish",
      );
      return settle(host, at, (n) => !!n.status?.branch.upstream && (n.status.branch.ahead ?? 0) === 0, "The push didn't go through.");
    }

    case "newBranch": {
      await openToolbar(host);
      await press(host, control("branch-picker"), words, "The branch menu isn't available.");
      await press(host, control("branch-new"), words, "The branch menu closed.");
      await type(host, control("branch-name"), step.name, step.name, "The new branch box didn't open.");
      await press(host, control("branch-create"), words, "GitPilot won't create a branch with that name here.");
      return settle(host, before, (n) => n.status?.branch.head === step.name, `${step.name} wasn't created.`);
    }

    case "switchBranch": {
      if (branch?.head === step.name) return "already on it";
      await openToolbar(host);
      await press(host, control("branch-picker"), words, "The branch menu isn't available.");
      await press(host, control(`branch:${step.name}`), words, `There's no local branch called ${step.name}.`);
      return settle(host, before, (n) => n.status?.branch.head === step.name, `Still on ${branch?.head ?? "the same commit"}.`);
    }

    case "findCommits":
      await openSection(host, "history", "Open History");
      return type(host, () => document.querySelector<HTMLElement>('input[aria-label="Search commits"]'), step.query, words, "The search box isn't there.");

    case "watch":
    case "replay": {
      await openSection(host, "files", "Open Files");
      host.watch();
      const mode = () => [...document.querySelectorAll<HTMLElement>('[aria-label="What to watch"] [role=radio]')][step.kind === "watch" ? 0 : 1] ?? null;
      return press(host, mode, words, "The Live tab didn't open.");
    }
  }
}

function notAmending() {
  if (control("commit")()?.textContent?.startsWith("Amend")) throw new Missed("“Amend last commit” is ticked. Untick it first, or finish that commit yourself.");
}

/** The toolbar with Fetch, Pull, Push and the branch menu is on every page of a repository. */
async function openToolbar(host: Host) {
  if (host.now().page !== "repo") await openSection(host, "changes", "Open Changes");
}
