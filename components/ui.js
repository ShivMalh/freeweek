'use client';

import { useState } from 'react';
import { fmtTime, fmtDuration, fmtRange } from '../lib/dates';
import { urgencyOf } from '../lib/urgency';

export const EVENT_TYPES = [
  { value: 'work', label: 'Work' },
  { value: 'class', label: 'Class' },
  { value: 'outing', label: 'Outing' },
  { value: 'appointment', label: 'Appointment' },
  { value: 'other', label: 'Other' },
];

export const TASK_TYPES = [
  { value: 'assignment', label: 'Assignment' },
  { value: 'errand', label: 'Errand' },
  { value: 'chore', label: 'Chore' },
  { value: 'personal', label: 'Personal' },
  { value: 'other', label: 'Other' },
];

// How the planner lays out the week (see WEEK_STYLES in lib/scheduler.js)
export const WEEK_STYLE_OPTIONS = [
  { value: 'spread', label: 'Spread out', hint: 'A little each day' },
  { value: 'early', label: 'Get ahead', hint: 'Early, then free' },
  { value: 'sunday', label: 'Sunday reset', hint: 'Catch up Sunday' },
];

export function WeekStylePicker({ value, onChange, disabled, dark }) {
  return (
    <div className={`style-picker ${dark ? 'dark' : ''}`} role="radiogroup" aria-label="How to lay out your week">
      {WEEK_STYLE_OPTIONS.map((o) => (
        <button
          type="button"
          role="radio"
          aria-checked={value === o.value}
          key={o.value}
          className={value === o.value ? 'on' : ''}
          onClick={() => onChange(o.value)}
          disabled={disabled}
        >
          <span className="sp-name">{o.label}</span>
          <span className="sp-hint">{o.hint}</span>
        </button>
      ))}
    </div>
  );
}

export const labelOf =(list, value) => list.find((x) => x.value === value)?.label || value;

export function StressPill({ label }) {
  return <span className={`pill stress-${String(label).toLowerCase()}`}>{label} stress</span>;
}

// Horizontal bar of the day from wake to sleep: grey = commitments, color = tasks, green = free
export function DayBar({ day, wake, sleep, nowMin }) {
  const span = Math.max(1, sleep - wake);
  const pct = (m) => `${(Math.max(0, Math.min(span, m - wake)) / span) * 100}%`;
  return (
    <div className="daybar-wrap">
      <div className="daybar" aria-hidden="true">
        {day.items.map((i, k) => (
          <span
            key={`${i.kind}-${i.id || k}-${i.start}`}
            className={`seg ${i.kind === 'event' ? 'cat-event' : `cat-${i.category}`} ${i.status && i.status !== 'planned' ? `st-${i.status}` : ''}`}
            style={{ left: pct(i.start), width: `calc(${pct(i.end)} - ${pct(i.start)})` }}
          />
        ))}
        {nowMin != null && nowMin > wake && nowMin < sleep && <span className="nowline" style={{ left: pct(nowMin) }} />}
      </div>
      <div className="daybar-scale">
        <span>{fmtTime(wake)}</span>
        <span>{fmtTime(sleep)}</span>
      </div>
    </div>
  );
}

export function ItemRow({ item, children }) {
  const isEvent = item.kind === 'event';
  return (
    <li className={`item ${isEvent ? 'is-event' : 'is-task'} ${item.status && item.status !== 'planned' ? `st-${item.status}` : ''}`}>
      <span className="item-time">{fmtTime(item.start)}</span>
      <span className={`dot ${isEvent ? 'cat-event' : `cat-${item.category}`}`} />
      <div className="item-body">
        <span className="item-title">
          {item.title}
          {!isEvent && item.urgency >= 3 && <span className={`tag u-tag u-${item.urgency}`}>{urgencyOf(item.urgency).short}</span>}
        </span>
        <span className="item-meta">
          {fmtRange(item.start, item.end)} ·{' '}
          {isEvent ? `${item.category}${item.flexible ? ' · flexible' : ''}` : `${item.category} · ${fmtDuration(item.end - item.start)}`}
        </span>
        {children}
      </div>
    </li>
  );
}

export function FreeRow({ start, end }) {
  return (
    <li className="item is-free">
      <span className="item-time">{fmtTime(start)}</span>
      <span className="dot cat-free" />
      <div className="item-body">
        <span className="item-title">Free time</span>
        <span className="item-meta">
          {fmtRange(start, end)} · {fmtDuration(end - start)}
        </span>
      </div>
    </li>
  );
}

// Message with an Undo button, for use inside a <Notice>
export function UndoText({ children, onUndo }) {
  const [busy, setBusy] = useState(false);
  return (
    <>
      {children}{' '}
      <button
        type="button"
        className="undo-btn"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          await onUndo();
        }}
      >
        {busy ? 'Undoing…' : 'Undo'}
      </button>
    </>
  );
}

export function Notice({ kind = 'info', children, onClose }) {
  if (!children) return null;
  return (
    <div className={`notice notice-${kind}`} role={kind === 'error' ? 'alert' : 'status'}>
      <span>{children}</span>
      {onClose && (
        <button type="button" className="notice-x" onClick={onClose} aria-label="Dismiss">
          ×
        </button>
      )}
    </div>
  );
}
