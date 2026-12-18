import { IDLE, advance, enqueue, speedFor } from "./playback";

test("files play one at a time, in the order they changed", () => {
  let pb = enqueue(IDLE, [["a.py", 1], ["b.js", 2]]);
  expect(pb).toEqual({ playing: { path: "a.py", stamp: 1 }, queue: ["b.js"] });
  // Another change while a.py plays only joins the queue; a.py stays on screen.
  pb = enqueue(pb, [["c.css", 3]]);
  expect(pb.playing?.path).toBe("a.py");
  expect(pb.queue).toEqual(["b.js", "c.css"]);
  // A queued file changing again doesn't queue twice.
  pb = enqueue(pb, [["b.js", 4]]);
  expect(pb.queue).toEqual(["b.js", "c.css"]);
  // a.py finished: b.js starts with its latest change.
  pb = advance(pb, { "a.py": 1, "b.js": 4, "c.css": 3 });
  expect(pb).toEqual({ playing: { path: "b.js", stamp: 4 }, queue: ["c.css"] });
});

test("a file changed again while playing gets another turn after the others", () => {
  let pb = enqueue(IDLE, [["a.py", 1], ["b.js", 2]]);
  pb = enqueue(pb, [["a.py", 5]]);
  pb = advance(pb, { "a.py": 5, "b.js": 2 });
  expect(pb).toEqual({ playing: { path: "b.js", stamp: 2 }, queue: ["a.py"] });
  pb = advance(pb, { "a.py": 5, "b.js": 2 });
  expect(pb).toEqual({ playing: { path: "a.py", stamp: 5 }, queue: [] });
  expect(advance(pb, { "a.py": 5 })).toEqual(IDLE);
});

test("typing speeds up with files waiting, within a limit", () => {
  expect([0, 1, 3, 20].map(speedFor)).toEqual([1, 2, 4, 6]);
});
