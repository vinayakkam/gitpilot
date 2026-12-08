import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Check, Eye, EyeOff, RotateCcw } from "lucide-react";
import type { SidebarSettings } from "@/bindings/SidebarSettings";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { cx } from "@/components/ui/cx";
import { Input, Switch } from "@/components/ui/Field";
import { Segmented } from "@/components/ui/Segmented";
import { SECTIONS, arrangeSections } from "@/components/layout/Sidebar";
import { ACCENT_PRESETS, accentHex, isHex } from "@/lib/accent";
import { Group, PaneHeader, Row, type PaneProps } from "./parts";

export function AppearancePane({ settings, set }: PaneProps) {
  return (
    <>
      <PaneHeader title="Appearance" description="How GitPilot looks. Changes apply immediately." />
      <Group title="Theme">
        <Segmented label="Theme" value={settings.theme} onChange={(theme) => void set({ theme })} options={[{ value: "system", label: "System" }, { value: "light", label: "Light" }, { value: "dark", label: "Dark" }]} />
      </Group>
      <Group title="Accent colour" description="Used for buttons, selection, links and focus rings.">
        <AccentPicker value={settings.accent} onChange={(accent) => void set({ accent })} />
      </Group>
      <Group title="Density" description="Row height in file, commit and branch lists.">
        <Segmented label="Density" value={settings.density} onChange={(density) => void set({ density })} options={[{ value: "comfortable", label: "Comfortable" }, { value: "compact", label: "Compact" }]} />
      </Group>
      <Group
        title="Sidebar"
        description="Which sections appear down the left, and in what order. Hiding one doesn't remove it: its Ctrl+number shortcut and the Go to… palette still reach it."
      >
        <SidebarPicker value={settings.sidebar} onChange={(sidebar) => void set({ sidebar })} />
      </Group>
      <Group title="Diffs">
        <Row label="Default layout">
          <Segmented label="Diff layout" value={settings.diffMode} onChange={(diffMode) => void set({ diffMode })} options={[{ value: "unified", label: "Unified" }, { value: "split", label: "Side by side" }]} />
        </Row>
        <Switch label="Syntax highlighting" description="Colors code in diffs for common languages." checked={settings.syntaxHighlighting} onChange={(syntaxHighlighting) => void set({ syntaxHighlighting })} />
      </Group>
    </>
  );
}

function AccentPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const custom = isHex(value);
  const [hex, setHex] = useState(accentHex(value));
  useEffect(() => setHex(accentHex(value)), [value]);
  const commitHex = (v: string) => {
    const h = v.startsWith("#") ? v : `#${v}`;
    if (isHex(h) && h.toLowerCase() !== value) onChange(h.toLowerCase());
  };

  return (
    <div className="flex flex-col gap-3">
      <div role="radiogroup" aria-label="Accent colour" className="flex flex-wrap gap-2">
        {ACCENT_PRESETS.map((p) => {
          const on = value === p.id;
          return (
            <button
              key={p.id}
              type="button"
              role="radio"
              aria-checked={on}
              aria-label={p.label}
              title={p.label}
              onClick={() => onChange(p.id)}
              className={cx("flex h-8 w-8 items-center justify-center rounded-full border-2 transition-transform hover:scale-110", on ? "border-text" : "border-transparent")}
            >
              <span className="flex h-6 w-6 items-center justify-center rounded-full" style={{ background: p.hex }}>
                {on && <Check size={13} strokeWidth={3} className="text-white" />}
              </span>
            </button>
          );
        })}
      </div>
      <div className="flex items-center gap-2">
        <label className={cx("relative flex h-7 w-7 cursor-pointer items-center justify-center overflow-hidden rounded border-2", custom ? "border-text" : "border-border-strong")} title="Pick a custom colour">
          <span className="absolute inset-0" style={{ background: hex }} />
          <input type="color" aria-label="Custom accent colour" value={hex} onChange={(e) => setHex(e.target.value)} onBlur={(e) => commitHex(e.target.value)} className="absolute inset-0 cursor-pointer opacity-0" />
        </label>
        <div className="w-28">
          <Input aria-label="Accent colour hex value" value={hex} onChange={(e) => setHex(e.target.value.trim())} onBlur={() => commitHex(hex)} onKeyDown={(e) => e.key === "Enter" && commitHex(hex)} className="font-mono text-sm" maxLength={7} spellCheck={false} />
        </div>
        <Button size="sm" disabled={!isHex(hex.startsWith("#") ? hex : `#${hex}`) || hex.toLowerCase() === value} onClick={() => commitHex(hex)}>
          Use custom colour
        </Button>
        <span className="ml-auto text-sm text-muted">{custom ? "Custom" : ACCENT_PRESETS.find((p) => p.id === value)?.label}</span>
      </div>
      <AccentPreview />
    </div>
  );
}

/** A miniature of real UI elements so the effect of a colour is visible before leaving Settings. */
function AccentPreview() {
  return (
    <div aria-hidden className="flex items-center gap-3 rounded border border-border bg-bg p-3">
      <span className="flex h-6 items-center rounded bg-accent px-2.5 text-sm font-medium text-on-accent">Commit</span>
      <span className="flex h-6 items-center rounded bg-selection px-2 text-sm">Selected row</span>
      <span className="rounded bg-accent-soft px-1.5 py-0.5 text-xs font-medium text-accent-text">main</span>
      <span className="text-sm text-accent-text underline underline-offset-2">Link</span>
      <span className="ml-auto h-4 w-4 rounded-full border-2 border-focus" />
    </div>
  );
}


/**
 * Arranging the sidebar.
 *
 * Buttons rather than dragging: the list is short, and up/down arrows work from the keyboard
 * and with a screen reader without any of the machinery that making a drag accessible needs.
 */
function SidebarPicker({ value, onChange }: { value: SidebarSettings; onChange: (v: SidebarSettings) => void }) {
  // Shown in the user's own order, hidden ones included: this is the list you arrange, not the
  // list the sidebar currently draws.
  const rows = arrangeSections({ order: value.order, hidden: [] });
  const hidden = new Set(value.hidden);
  const ids = rows.map((r) => r.id);

  const move = (i: number, d: -1 | 1) => {
    const next = ids.slice();
    const j = i + d;
    if (j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j]!, next[i]!];
    onChange({ ...value, order: next as string[] });
  };

  const toggle = (id: string) => {
    const next = new Set(hidden);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onChange({ ...value, hidden: [...next] });
  };

  const shownCount = rows.length - hidden.size;

  return (
    <div className="flex flex-col gap-2">
      <ul className="rounded border border-border">
        {rows.map((r, i) => {
          const off = hidden.has(r.id);
          return (
            <li
              key={r.id}
              className={cx(
                "flex items-center gap-2 border-b border-border px-2 py-1 last:border-b-0",
                off && "opacity-55",
              )}
            >
              <span className="text-muted">{r.icon}</span>
              <span className={cx("min-w-0 flex-1 truncate text-base", off && "line-through")}>{r.label}</span>
              <span className="shrink-0 text-xs text-faint">{r.group}</span>
              <IconButton
                size="sm"
                label={`Move ${r.label} up`}
                icon={<ArrowUp size={13} />}
                disabled={i === 0}
                onClick={() => move(i, -1)}
              />
              <IconButton
                size="sm"
                label={`Move ${r.label} down`}
                icon={<ArrowDown size={13} />}
                disabled={i === rows.length - 1}
                onClick={() => move(i, 1)}
              />
              <IconButton
                size="sm"
                label={off ? `Show ${r.label}` : `Hide ${r.label}`}
                icon={off ? <EyeOff size={13} /> : <Eye size={13} />}
                // The last one standing stays: a sidebar with nothing in it is not a choice
                // anybody means to make.
                disabled={!off && shownCount <= 1}
                onClick={() => toggle(r.id)}
              />
            </li>
          );
        })}
      </ul>
      <Switch
        label="Group headings"
        description="The “Workspace”, “Collaborate” and “Help” labels between the sections."
        checked={value.showGroups}
        onChange={(showGroups) => onChange({ ...value, showGroups })}
      />
      <Switch
        label="Changed-file count"
        description="The number of changed files beside Changes."
        checked={value.showCounts}
        onChange={(showCounts) => onChange({ ...value, showCounts })}
      />
      <div>
        <Button
          size="sm"
          icon={<RotateCcw size={14} />}
          disabled={value.order.length === 0 && value.hidden.length === 0 && value.showGroups && value.showCounts}
          onClick={() => onChange({ order: [], hidden: [], showGroups: true, showCounts: true })}
        >
          Put the sidebar back as it was
        </Button>
        <p className="mt-1 text-xs text-faint">
          {shownCount} of {SECTIONS.length} sections shown.
        </p>
      </div>
    </div>
  );
}
