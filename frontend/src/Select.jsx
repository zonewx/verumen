import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { termInput } from './term';

// The site's standard dropdown for picking a value (use it instead of a native <select>).
// The open list copies the look of the dark native Windows dropdown: a grey panel, bold group headings with
// indented options under them, and a blue highlight. Unlike a native <select>, it looks the same in every
// browser and on every OS, and all of its styling is in LOOK below, so it can be tweaked in one place.
//
//   <Select id="kind" value={kind} onChange={setKind} options={[{ value: 'a', label: 'A' }, ...]} />
//   <Select value={v} onChange={setV} groups={[{ label: 'Assets', options: [...] }, ...]} />
//
// onChange receives the new value. The trigger defaults to termInput; pass triggerClassName for a smaller one.
// Keyboard: Up/Down, Home/End, Page Up/Down, Enter/Space to pick, Escape to close, letters jump to an option.

const LOOK = {
  panel: 'bg-[#5a5a5a] border border-[#7c7c7c] shadow-[0_6px_18px_rgba(0,0,0,0.5)] py-0.5',
  group: 'px-2 pt-1 pb-0.5 text-[13px] font-bold text-white cursor-default select-none',
  option: 'h-6 flex items-center pr-4 text-[13px] text-white cursor-default select-none whitespace-nowrap',
  indentGrouped: 'pl-6',
  indentFlat: 'pl-2',
  active: 'bg-[#1a6fd8]',
  disabled: 'text-white/40',
  font: 'font-sans',
  maxHeight: 400,
};

const Chevron = () => (
  <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" className="shrink-0">
    <path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export default function Select({
  id, value, onChange, options, groups, disabled = false, placeholder = 'Select…',
  className = '', triggerClassName, 'aria-label': ariaLabel,
}) {
  const autoId = useId();
  const baseId = id || autoId;
  const listId = `${baseId}-list`;
  const sections = groups || [{ label: null, options: options || [] }];
  const flat = sections.flatMap(s => s.options);
  const selectedIndex = flat.findIndex(o => o.value === value);
  const selected = flat[selectedIndex];

  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [pos, setPos] = useState(null);
  const triggerRef = useRef(null);
  const listRef = useRef(null);
  const typed = useRef({ text: '', at: 0 });

  const usable = i => i >= 0 && i < flat.length && !flat[i].disabled;
  const step = (from, dir) => { let i = from; do { i += dir; } while (i >= 0 && i < flat.length && !usable(i)); return usable(i) ? i : from; };

  const openList = () => { if (disabled) return; setActive(selectedIndex >= 0 ? selectedIndex : step(-1, 1)); setOpen(true); };
  const close = (refocus = true) => { setOpen(false); if (refocus) triggerRef.current?.focus(); };
  const pick = i => { if (!usable(i)) return; if (flat[i].value !== value) onChange?.(flat[i].value); close(); };

  // Place the list under the trigger (or above it when there's no room below), in a portal so panels with
  // overflow-hidden don't clip it. Follows the trigger on scroll and resize.
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const r = triggerRef.current?.getBoundingClientRect();
      if (!r) return;
      const below = window.innerHeight - r.bottom - 8, above = r.top - 8;
      const up = below < Math.min(LOOK.maxHeight, 200) && above > below;
      setPos({ left: r.left, width: r.width, top: up ? undefined : r.bottom + 2, bottom: up ? window.innerHeight - r.top + 2 : undefined, maxHeight: Math.min(LOOK.maxHeight, up ? above : below) });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => { window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true); };
  }, [open]);

  // Close on a click outside
  useEffect(() => {
    if (!open) return;
    const onDown = e => { if (!triggerRef.current?.contains(e.target) && !listRef.current?.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  // Keep the highlighted option in view
  useEffect(() => {
    if (open && active >= 0) listRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [open, active, pos]);

  const onKey = e => {
    if (disabled) return;
    const k = e.key;
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(k)) { e.preventDefault(); openList(); }
      return;
    }
    if (k === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    else if (k === 'Tab') close(false);
    else if (k === 'ArrowDown') { e.preventDefault(); setActive(i => step(i, 1)); }
    else if (k === 'ArrowUp') { e.preventDefault(); setActive(i => step(i, -1)); }
    else if (k === 'Home') { e.preventDefault(); setActive(step(-1, 1)); }
    else if (k === 'End') { e.preventDefault(); setActive(step(flat.length, -1)); }
    else if (k === 'PageDown') { e.preventDefault(); setActive(i => { let j = i; for (let n = 0; n < 10; n++) j = step(j, 1); return j; }); }
    else if (k === 'PageUp') { e.preventDefault(); setActive(i => { let j = i; for (let n = 0; n < 10; n++) j = step(j, -1); return j; }); }
    else if (k === 'Enter' || k === ' ') { e.preventDefault(); pick(active); }
    else if (k.length === 1 && /\S/.test(k)) {
      // Type-ahead: letters typed within a second build a prefix to jump to
      const now = Date.now();
      typed.current = { text: (now - typed.current.at < 1000 ? typed.current.text : '') + k.toLowerCase(), at: now };
      const t = typed.current.text;
      const start = t.length === 1 ? active + 1 : active;
      const order = [...flat.keys()].map(n => (start + n) % flat.length);
      const hit = order.find(i => usable(i) && String(flat[i].label).toLowerCase().startsWith(t));
      if (hit !== undefined) setActive(hit);
    }
  };

  const offsets = sections.map((_, si) => sections.slice(0, si).reduce((n, x) => n + x.options.length, 0));
  return (
    <>
      <button ref={triggerRef} id={baseId} type="button" disabled={disabled}
        role="combobox" aria-haspopup="listbox" aria-expanded={open} aria-controls={open ? listId : undefined}
        aria-activedescendant={open && active >= 0 ? `${baseId}-opt-${active}` : undefined} aria-label={ariaLabel}
        onClick={() => (open ? close() : openList())} onKeyDown={onKey}
        className={`${triggerClassName ?? termInput} flex items-center justify-between gap-2 text-left disabled:opacity-60 disabled:cursor-not-allowed ${className}`}>
        <span className={`truncate ${selected ? '' : 'text-zinc-500'}`}>{selected ? selected.label : placeholder}</span>
        <span className="text-zinc-400"><Chevron /></span>
      </button>
      {open && pos && createPortal(
        <div ref={listRef} id={listId} role="listbox" aria-labelledby={baseId} tabIndex={-1}
          onMouseDown={e => e.preventDefault()}
          className={`fixed z-[100] overflow-y-auto ${LOOK.panel} ${LOOK.font}`}
          style={{ left: pos.left, minWidth: pos.width, top: pos.top, bottom: pos.bottom, maxHeight: pos.maxHeight }}>
          {sections.map((s, si) => (
            <div key={s.label ?? si} role={s.label ? 'group' : undefined} aria-labelledby={s.label ? `${baseId}-g-${si}` : undefined}>
              {s.label && <div id={`${baseId}-g-${si}`} className={LOOK.group}>{s.label}</div>}
              {s.options.map((o, oi) => {
                const i = offsets[si] + oi;
                return (
                  <div key={String(o.value)} id={`${baseId}-opt-${i}`} data-index={i} role="option" aria-selected={o.value === value} aria-disabled={o.disabled || undefined}
                    onMouseMove={() => usable(i) && active !== i && setActive(i)} onClick={() => pick(i)}
                    className={`${LOOK.option} ${groups ? LOOK.indentGrouped : LOOK.indentFlat} ${i === active ? LOOK.active : ''} ${o.disabled ? LOOK.disabled : ''}`}>
                    {o.label}
                  </div>
                );
              })}
            </div>
          ))}
        </div>,
        document.body,
      )}
    </>
  );
}
