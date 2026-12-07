// The one thing about talking to the computer that isn't obvious: a lost command or a lost answer
// has to be recoverable, and the only safe way is to resend the identical envelope. The computer
// keeps the answer it already gave and hands that back, so nothing is committed or pushed twice.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Relay } from "./session";
import { importKey, seal, toB64Url } from "./crypto";
import { derive } from "./derive";

const KEY = toB64Url(new Uint8Array(32).fill(7));
const pairing = { key: KEY, device: "", computer: null, addedAt: 0 };

/** The relay, as far as the phone can tell: records what was posted, answers what we tell it to. */
function fakeRelay() {
  const posted: string[] = [];
  let answer: string | null = null;
  const fetchMock = vi.fn(async (url: string | URL, init?: RequestInit) => {
    const href = String(url);
    const ok = (body: unknown) =>
      ({ ok: true, status: 200, json: async () => body }) as unknown as Response;
    if (href.includes("/remote/send")) {
      posted.push(JSON.parse(String(init?.body)).body as string);
      return ok({ ok: true });
    }
    if (href.includes("/remote/poll")) {
      const messages = answer ? [{ n: 1, body: answer }] : [];
      answer = null;
      return ok({ ok: true, last: 1, messages });
    }
    if (href.includes("/remote/register")) return ok({ ok: true });
    return ok({ ok: true });
  });
  return {
    posted,
    fetchMock,
    answerWith(body: string) {
      answer = body;
    },
  };
}

beforeEach(() => {
  // `setImmediate` is left real: WebCrypto's promises are resolved by Node's thread pool, and
  // only a genuine turn of the event loop lets them finish. Without that, sealing an envelope
  // never completes and the clock can be wound forward for ever with nothing happening.
  vi.useFakeTimers({ toFake: ["setTimeout", "setInterval", "clearTimeout", "clearInterval", "Date"] });
});

/** Winds the clock forward, letting real work (sealing, opening) finish as it goes. */
async function advance(ms: number) {
  for (let left = ms; left > 0; left -= 250) {
    for (let i = 0; i < 4; i++) await new Promise((r) => setImmediate(r));
    await vi.advanceTimersByTimeAsync(Math.min(250, left));
  }
  for (let i = 0; i < 4; i++) await new Promise((r) => setImmediate(r));
}
/**
 * Waits for the nth post, in small steps. Sealing an envelope is real crypto, so the
 * post can land several turns in; the clock has to creep forward too, because the
 * client awaits a timer before it sends.
 */
async function untilPosted(posted: unknown[], n: number) {
  for (let waited = 0; waited < 5_000 && posted.length < n; waited += 50) {
    for (let i = 0; i < 4; i++) await new Promise((r) => setImmediate(r));
    await vi.advanceTimersByTimeAsync(50);
  }
  if (posted.length < n) throw new Error(`only ${posted.length} of ${n} posts arrived`);
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("Relay.run", () => {
  it("resends the identical envelope when nothing comes back", async () => {
    const relay = fakeRelay();
    vi.stubGlobal("fetch", relay.fetchMock);
    const client = new Relay("https://relay.example", { ...pairing, device: (await derive(KEY)).device });

    const running = client.run({ cmd: "list" }).catch(() => null);
    // Sealing is real crypto, so wait for the first post before touching the clock.
    await untilPosted(relay.posted, 1);
    // Fifteen seconds of silence: it should try again rather than sit there.
    await advance(16_000);

    expect(relay.posted.length).toBe(2);
    // The same sealed bytes, which is what makes the retry safe.
    expect(relay.posted[1]).toBe(relay.posted[0]);

    await advance(40_000);
    await running;
  });

  it("gives up with something the user can act on", async () => {
    const relay = fakeRelay();
    vi.stubGlobal("fetch", relay.fetchMock);
    const client = new Relay("https://relay.example", { ...pairing, device: (await derive(KEY)).device });

    const running = client.run({ cmd: "list" });
    const caught = running.catch((e: Error) => e.message);
    await untilPosted(relay.posted, 1);
    await advance(50_000);

    expect(await caught).toContain("didn't answer");
  });

  it("returns the computer's answer and stops asking", async () => {
    const relay = fakeRelay();
    vi.stubGlobal("fetch", relay.fetchMock);
    const derived = await derive(KEY);
    const client = new Relay("https://relay.example", { ...pairing, device: derived.device });
    // What the computer seals, under its own identity.
    const envelope = await seal(await importKey(KEY), `${derived.device}~pc`, 1, JSON.stringify({ ok: true, message: "1 repository", kind: null, detail: null, data: null }));
    relay.answerWith(JSON.stringify(envelope));

    const running = client.run({ cmd: "list" });
    await untilPosted(relay.posted, 1);
    await advance(2_000);

    expect((await running).message).toBe("1 repository");
    expect(relay.posted.length).toBe(1);
  });
});
