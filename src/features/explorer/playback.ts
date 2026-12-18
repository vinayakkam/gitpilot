/**
 * The Live tab plays changes back one file at a time: the file being typed out stays on screen
 * until its last new line is written, and files that changed meanwhile wait their turn in the
 * order they changed. A file that changes again while it is playing goes to the back of the queue
 * once it finishes, so its newer lines get their own turn.
 */
export interface Playback {
  /** The file being typed out, and which change of it (its `changedAt` when it started). */
  playing: { path: string; stamp: number } | null;
  /** Files waiting their turn, oldest change first. */
  queue: string[];
}

export const IDLE: Playback = { playing: null, queue: [] };

/** Files that changed (path, when), oldest first, joining the queue; starts one if none plays. */
export function enqueue(pb: Playback, changed: [string, number][]): Playback {
  let { playing } = pb;
  const queue = [...pb.queue];
  for (const [path, at] of changed) {
    if (!playing) {
      playing = { path, stamp: at };
      continue;
    }
    if (playing.path === path || queue.includes(path)) continue;
    queue.push(path);
  }
  return { playing, queue };
}

/** The playing file is finished: the next one in line starts, with its latest change. */
export function advance(pb: Playback, changedAt: Record<string, number>): Playback {
  const queue = [...pb.queue];
  const was = pb.playing;
  // Changed again while it played: those lines get a turn of their own, after the others.
  if (was && (changedAt[was.path] ?? 0) > was.stamp && !queue.includes(was.path)) queue.push(was.path);
  const next = queue.shift();
  return { playing: next ? { path: next, stamp: changedAt[next] ?? 0 } : null, queue };
}

/** How much faster to type when files are waiting, so playback never falls far behind. */
export const speedFor = (waiting: number) => Math.min(6, 1 + waiting);
