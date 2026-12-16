'use client';

// Week calendar: one column per day, hours down the side.
// Grey = fixed commitments, grey with a stripe = flexible commitments (the slot the planner chose),
// colors = task sessions, soft green = free time, dashed = a flexible window not placed yet.

import { useEffect, useRef } from 'react';
import { DAY_SHORT, dateLabel, fmtTime, fmtRange } from '../lib/dates';

const PX_PER_MIN = 0.8; // 48px per hour

// Side-by-side lanes for items that overlap (two commitments at once)
function withLanes(items) {
  const sorted = [...items].sort((a, b) => a.start - b.start || b.end - a.end);
  const out = [];
  let cluster = [];
  let clusterEnd = -1;
  const flush = () => {
    const lanes = [];
    for (const it of cluster) {
      let lane = lanes.findIndex((end) => end <= it.start);
      if (lane === -1) lane = lanes.length;
      lanes[lane] = it.end;
      out.push({ ...it, lane });
    }
    for (const o of out.slice(out.length - cluster.length)) o.lanes = lanes.length;
    cluster = [];
  };
  for (const it of sorted) {
    if (cluster.length && it.start >= clusterEnd) flush();
    cluster.push(it);
    clusterEnd = Math.max(clusterEnd, it.end);
  }
  if (cluster.length) flush();
  return out;
}

export default function WeekCalendar({ summary, weekStart, startDay, today, nowMin, selected, onSelectDay, onSelectItem, selectedItem }) {
  const top = Math.floor(summary.wake / 60) * 60;

  // The hours scroll inside the calendar. On load, scroll to an hour before now (this week)
  // or to the first thing planned (other weeks). On a narrow phone the grid also scrolls
  // sideways: bring today's column into view.
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const firstItem = Math.min(...summary.days.flatMap((d) => d.items.map((i) => i.start)), Infinity);
    const target = today >= 0 && nowMin != null ? nowMin - 60 : firstItem - 30;
    if (Number.isFinite(target)) el.scrollTop = Math.max(0, (target - top) * PX_PER_MIN);
    if (today < 0 || el.scrollWidth <= el.clientWidth) return;
    const col = el.querySelectorAll('.cal-col')[today];
    const gutter = el.querySelector('.cal-gutter')?.offsetWidth || 0;
    if (col) el.scrollLeft = Math.max(0, col.offsetLeft - gutter);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [today, weekStart]);

  const bottom = Math.ceil(summary.sleep / 60) * 60;
  const y = (m) => (m - top) * PX_PER_MIN;
  const height = y(bottom);
  const hours = [];
  for (let h = top; h <= bottom; h += 60) hours.push(h);

  return (
    <div className="calendar" role="grid" aria-label="Week calendar" ref={ref}>
      <div className="cal-head">
        <div className="cal-gutter" />
        {summary.days.map((d) => (
          <button
            type="button"
            key={d.index}
            className={`cal-day-head ${selected === d.index ? 'on' : ''} ${d.index === today ? 'is-today' : ''} ${d.index < startDay ? 'past' : ''}`}
            onClick={() => onSelectDay(d.index)}
            aria-pressed={selected === d.index}
          >
            <span className="cal-dow">{DAY_SHORT[d.index]}</span>
            <span className="cal-date">{dateLabel(weekStart, d.index).replace(/^\w+ /, '')}</span>
            <span className={`cal-stress stress-${d.stressLabel.toLowerCase()}`} title={`${d.stressLabel} stress`} />
            {d.deadlines.length > 0 && <span className="cal-due" title={`Due: ${d.deadlines.join(', ')}`} aria-label={`Due: ${d.deadlines.join(', ')}`} />}
          </button>
        ))}
      </div>

      <div className="cal-body" style={{ height }}>
        <div className="cal-gutter">
          {hours.map((h) => (
            <span key={h} className="cal-hour" style={{ top: y(h) }}>
              {h < bottom ? fmtTime(h) : ''}
            </span>
          ))}
        </div>
        {summary.days.map((d) => (
          <div
            key={d.index}
            className={`cal-col ${d.index < startDay ? 'past' : ''} ${selected === d.index ? 'on' : ''}`}
            onClick={() => onSelectDay(d.index)}
          >
            {hours.map((h) => (
              <span key={h} className="cal-line" style={{ top: y(h) }} />
            ))}
            {/* free time */}
            {d.gaps
              .filter(([s, e]) => e - s >= 30)
              .map(([s, e]) => (
                <span key={`f${s}`} className="cal-free" style={{ top: y(s), height: (e - s) * PX_PER_MIN }} />
              ))}
            {/* flexible windows not placed yet */}
            {d.flexPending.map((f) => (
              <span
                key={`p${f.id}`}
                className="cal-window"
                style={{ top: y(f.start), height: Math.max(18, (f.end - f.start) * PX_PER_MIN) }}
                title={`${f.title}: ${f.duration} min anytime ${fmtRange(f.start, f.end)}. Plan your week to pick a time.`}
              >
                <span className="cal-window-label">{f.title} · anytime</span>
              </span>
            ))}
            {withLanes(d.items).map((i) => {
              const h = (i.end - i.start) * PX_PER_MIN;
              const cls = i.kind === 'event' ? `cat-event ${i.flexible ? 'flex' : ''}` : `cat-${i.category}`;
              const isSel = selectedItem && selectedItem.id === i.id && selectedItem.kind === i.kind;
              return (
                <button
                  type="button"
                  key={`${i.kind}-${i.id}-${i.start}`}
                  className={`cal-item ${cls} ${i.pinned ? 'pinned' : ''} ${i.status && i.status !== 'planned' ? `st-${i.status}` : ''} ${isSel ? 'sel' : ''} ${h < 30 ? 'tiny' : ''}`}
                  style={{
                    top: y(i.start),
                    height: Math.max(14, h - 2),
                    left: `calc(${(i.lane / i.lanes) * 100}% + 2px)`,
                    width: `calc(${100 / i.lanes}% - 4px)`,
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectDay(d.index);
                    onSelectItem(i);
                  }}
                  title={`${i.title}, ${fmtRange(i.start, i.end)}`}
                >
                  <span className="cal-item-title">{i.title}</span>
                  {h >= 40 && <span className="cal-item-time">{fmtRange(i.start, i.end)}</span>}
                </button>
              );
            })}
            {nowMin != null && d.index === today && nowMin > top && nowMin < bottom && <span className="cal-now" style={{ top: y(nowMin) }} />}
          </div>
        ))}
      </div>
    </div>
  );
}

export function CalendarLegend() {
  return (
    <div className="cal-legend">
      <span>
        <i className="cat-event" /> Commitment
      </span>
      <span>
        <i className="cat-event flex" /> Flexible
      </span>
      <span>
        <i className="cat-assignment" /> Task
      </span>
      <span>
        <i className="cal-free-swatch" /> Free
      </span>
      <span>
        <i className="cal-due-swatch" /> Deadline
      </span>
    </div>
  );
}
