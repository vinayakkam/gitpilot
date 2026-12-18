import { act, fireEvent, render, screen } from "@testing-library/react";
import { expectNoAxeViolations } from "@/test/axe";
import { FunGate, exitAt, fetchTimeline, flagPath, isMilestone, ordinal, progressAlong, rollBack, stashAt } from "./FunGate";

vi.mock("@/store/AppStore", () => ({ useStore: () => ({ settings: null }) }));

beforeEach(() => {
  localStorage.clear();
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.open = false;
  };
});

describe("progressAlong", () => {
  it("counts only movement along the path, clamped to 0…1", () => {
    expect(progressAlong([0, 0], [0, 100], 0, 30, 50)).toBe(0.5);
    expect(progressAlong([0, 0], [0, 100], 0, 0, -40)).toBe(0);
    expect(progressAlong([0, 0], [100, -100], 0.2, 50, -50)).toBeCloseTo(0.7);
    expect(progressAlong([0, 0], [100, 0], 0.5, 400, 0)).toBe(1);
  });
});

describe("fetchTimeline", () => {
  it("only a strong throw reaches the kennel, and the dog always comes home", () => {
    expect(fetchTimeline(0.3, 0).far).toBe(false);
    expect(fetchTimeline(0.9, 0).far).toBe(true);
    const strong = fetchTimeline(0.9, 0);
    expect(fetchTimeline(0.9, strong.back).dogX).toBe(122);
    expect(fetchTimeline(0.9, strong.back).ball).toBeNull();
    expect(fetchTimeline(0.3, 0.2).returning).toBe(false);
  });
});

describe("ordinal", () => {
  it("names counts", () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 101].map(ordinal)).toEqual(["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "101st"]);
  });
});

const noop = () => {};

describe("rollBack", () => {
  it("rolls the car from where it was to the bottom", () => {
    expect(rollBack(0.8, 0)).toBe(0.8);
    expect(rollBack(0.8, 0.3)).toBeLessThan(0.8);
    expect(rollBack(0.8, 5)).toBe(0);
  });
});

describe("FunGate", () => {
  it("pulls when the rope reaches the bottom (keyboard), then celebrates the result", async () => {
    vi.useFakeTimers();
    const action = vi.fn(() => Promise.resolve(true));
    const close = vi.fn();
    render(<FunGate kind="pull" info={{ count: 3 }} action={action} onClose={close} onSkip={noop} onCancel={noop} />);
    const rope = screen.getByRole("slider", { name: "Haul in the commits" });
    expect(screen.getByText("3 new")).toBeInTheDocument();
    for (let i = 0; i < 9; i++) fireEvent.keyDown(rope, { key: "ArrowDown" });
    expect(rope).toHaveAttribute("aria-valuenow", "90");
    expect(action).not.toHaveBeenCalled();
    fireEvent.keyDown(rope, { key: "ArrowDown" });
    expect(action).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Holding on… pulling.")).toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(700));
    expect(screen.getByText(/Hauled in 3 commits!/)).toBeInTheDocument();
    expect(close).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(1500));
    expect(close).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it("plays the failure when the operation fails", async () => {
    vi.useFakeTimers();
    const close = vi.fn();
    render(<FunGate kind="pull" action={() => Promise.resolve(false)} onClose={close} onSkip={noop} onCancel={noop} />);
    fireEvent.keyDown(screen.getByRole("slider"), { key: "End" });
    await act(() => vi.advanceTimersByTimeAsync(700));
    expect(screen.getByText(/the pull failed/)).toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(1500));
    expect(close).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(1500));
    expect(close).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it("counts finished scenes", async () => {
    vi.useFakeTimers();
    localStorage.setItem("gitpilot.funCounts", JSON.stringify({ commit: 4 }));
    render(<FunGate kind="commit" info={{ label: "Fix login" }} action={() => true} onClose={noop} onSkip={noop} onCancel={noop} />);
    expect(screen.getByText("Fix login")).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole("slider"), { key: "End" });
    await act(() => vi.advanceTimersByTimeAsync(700));
    expect(screen.getByText(/your 5th commit in fun mode/)).toBeInTheDocument();
    vi.useRealTimers();
  });

  it("can always be skipped or cancelled", () => {
    const action = vi.fn();
    const skip = vi.fn();
    const cancel = vi.fn();
    render(<FunGate kind="push" action={action} onClose={noop} onSkip={skip} onCancel={cancel} />);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(cancel).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Just push" }));
    expect(skip).toHaveBeenCalledTimes(1);
    expect(action).not.toHaveBeenCalled();
  });

  it("has no accessibility violations", async () => {
    render(<FunGate kind="fetch" action={noop} onClose={noop} onSkip={noop} onCancel={noop} />);
    await expectNoAxeViolations();
  });
});

describe("new scenes' geometry", () => {
  it("the exit leaves the highway, the box goes up the ramp onto the shelf", () => {
    expect(exitAt(0)).toEqual([50, 164]);
    expect(exitAt(1)).toEqual([318, 40]);
    expect(stashAt(0)).toEqual([100, 181]);
    expect(stashAt(1)).toEqual([300, 112]);
    expect(stashAt(0.82)[1]).toBeCloseTo(112);
    expect(flagPath(60, 30, 0, 2)).toMatch(/^M0 0 .* Z$/);
  });
  it("milestones are round counts", () => {
    expect([1, 9, 10, 11, 25, 50, 100, 999, 1000, 3000].map(isMilestone)).toEqual([false, false, true, false, true, true, true, false, true, true]);
  });
});

describe.each([
  ["branch", "Take the exit", { label: "feature/login" }, /Off onto feature\/login!/],
  ["tag", "Raise the flag", { label: "v1.2.0" }, /v1.2.0 is flying high!/],
  ["stash", "Pack your changes away", { count: 2 }, /Packed away 2 files/],
] as const)("the %s scene", (kind, title, info, done) => {
  it("runs the action at the end of the drag and says what happened", async () => {
    vi.useFakeTimers();
    const action = vi.fn(() => Promise.resolve(true));
    const close = vi.fn();
    const { container } = render(<FunGate kind={kind} info={info} action={action} onClose={close} onSkip={noop} onCancel={noop} />);
    const handle = screen.getByRole("slider", { name: title });
    for (let i = 0; i < 9; i++) fireEvent.keyDown(handle, { key: "ArrowRight" });
    expect(action).not.toHaveBeenCalled();
    fireEvent.keyDown(handle, { key: "ArrowRight" });
    expect(action).toHaveBeenCalledTimes(1);
    await act(() => vi.advanceTimersByTimeAsync(700));
    expect(screen.getByText(done)).toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(1500));
    expect(close).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
    await expectNoAxeViolations(container);
  });

  it("plays its failure", async () => {
    vi.useFakeTimers();
    render(<FunGate kind={kind} info={info} action={() => Promise.resolve(false)} onClose={noop} onSkip={noop} onCancel={noop} />);
    fireEvent.keyDown(screen.getByRole("slider"), { key: "End" });
    await act(() => vi.advanceTimersByTimeAsync(700));
    expect(screen.getByText(/wasn't created|nothing was stashed/)).toBeInTheDocument();
    vi.useRealTimers();
  });
});

it("a tenth success is a milestone", async () => {
  vi.useFakeTimers();
  localStorage.setItem("gitpilot.funCounts", JSON.stringify({ tag: 9 }));
  render(<FunGate kind="tag" info={{ label: "v2" }} action={() => Promise.resolve(true)} onClose={noop} onSkip={noop} onCancel={noop} />);
  fireEvent.keyDown(screen.getByRole("slider"), { key: "End" });
  await act(() => vi.advanceTimersByTimeAsync(700));
  expect(screen.getByText(/your 10th tag in fun mode: a milestone!/)).toBeInTheDocument();
  vi.useRealTimers();
});
