'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import AppShell from '../../components/AppShell';
import { ItemRow, Notice, StressPill } from '../../components/ui';
import WeekCalendar, { CalendarLegend } from '../../components/WeekCalendar';
import { loadWeekView, generatePlan } from '../../lib/data';
import { dateLabel, fmtDuration, fmtRange, nowMinutes, todayIndex, weekStartISO } from '../../lib/dates';
import { urgencyOf } from '../../lib/urgency';

export default function WeekPage() {
  return <AppShell title="Plan your week" eyebrow="Week">{(session) => <Week session={session} />}</AppShell>;
}

function Week({ session }) {
  const userId = session.user.id;
  const [offset, setOffset] = useState(0); // 0 = this week, 1 = next week
  const weekStart = weekStartISO(offset);
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [selected, setSelected] = useState(null); // day shown under the calendar (null = today / first day)
  const [selectedItem, setSelectedItem] = useState(null);

  const load = useCallback(async () => {
    try {
      setData(await loadWeekView(userId, weekStart));
    } catch (e) {
      setErr(e.message);
    }
  }, [userId, weekStart]);

  useEffect(() => {
    setData(null);
    setSelected(null);
    setSelectedItem(null);
    load();
  }, [load]);

  const startDay = offset === 0 ? todayIndex() : 0;

  async function runPlanner() {
    setBusy(true);
    setErr('');
    setMsg('');
    try {
      const r = await generatePlan({
        userId,
        weekStart,
        startDay,
        nowMin: offset === 0 ? nowMinutes() : null,
      });
      const ai = r.notes.source && r.notes.source !== 'rules';
      const sessions = r.blocks.filter((b) => b.task_id).length;
      const flex = r.blocks.length - sessions;
      setMsg(
        `Planned ${sessions} session${sessions === 1 ? '' : 's'}${flex ? ` and picked times for ${flex} flexible commitment${flex === 1 ? '' : 's'}` : ''}${ai ? ' and wrote your AI game plans' : ''}.` +
          (r.tightDays.length ? ' Some days dip below your free-time goal so urgent work gets done.' : '') +
          (r.late.length ? ` ${r.late.map((l) => l.title).join(', ')} couldn't fit in ${r.late[0].frame} and went later in the week.` : '')
      );
      if (r.notes.aiError) setErr(`AI game plans unavailable, so simple ones were used instead. Reason: ${r.notes.aiError}`);
      await load();
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  }

  if (!data) {
    return (
      <>
        <WeekToggle offset={offset} setOffset={setOffset} />
        <div className="skeleton" />
      </>
    );
  }

  const { summary, plan, events, tasks, blocks } = data;
  const active = summary.days.filter((d) => d.index >= startDay);
  const freeTotal = active.reduce((s, d) => s + d.freeMin, 0);
  const openTasks = tasks.filter((t) => !t.done);
  const hasPlan = Boolean(plan) || blocks.length > 0;
  const nothingEntered = events.length === 0 && openTasks.length === 0;
  const notes = Array.isArray(plan?.day_notes) ? plan.day_notes : [];
  const allLeftover = Array.isArray(plan?.unscheduled) ? plan.unscheduled : [];
  const unscheduled = allLeftover.filter((u) => !u.later);
  const savedForLater = allLeftover.filter((u) => u.later);
  const highDays = active.filter((d) => d.stressLabel === 'High').length;
  const today = offset === 0 ? todayIndex() : -1;
  const day = summary.days[selected ?? Math.max(0, startDay)];

  return (
    <>
      <WeekToggle offset={offset} setOffset={setOffset} />
      <Notice kind="error" onClose={() => setErr('')}>{err}</Notice>
      <Notice kind="success" onClose={() => setMsg('')}>{msg}</Notice>

      <section className="card hero-card">
        <div className="hero-stats">
          <div>
            <span className="hero-number">{fmtDuration(freeTotal)}</span>
            <span className="hero-label">free time {offset === 0 ? 'left this week' : 'next week'}</span>
          </div>
          <div className="hero-side">
            <span>
              <strong>{blocks.filter((b) => b.day_of_week >= startDay).length}</strong> sessions planned
            </span>
            <span>
              <strong>{openTasks.length}</strong> open tasks
            </span>
            <span>
              <strong>{highDays}</strong> high-stress day{highDays === 1 ? '' : 's'}
            </span>
          </div>
        </div>
        {nothingEntered ? (
          <Link href="/inputs" className="btn btn-primary btn-block">
            Add your commitments and tasks
          </Link>
        ) : (
          <button type="button" className="btn btn-primary btn-block" onClick={runPlanner} disabled={busy}>
            {busy ? 'Building your week…' : hasPlan ? 'Re-plan my week' : 'Plan my week'}
          </button>
        )}
        {plan?.week_note && <p className="week-note">{plan.week_note}</p>}
        {plan?.note_source && plan.note_source !== 'rules' && <p className="ai-tag">Game plans written by AI</p>}
      </section>

      {unscheduled.length > 0 && (
        <section className="card warn-card">
          <h3>Didn&apos;t fit this week</h3>
          <ul>
            {unscheduled.map((u, i) => (
              <li key={i}>
                <strong>{u.title}</strong> ({fmtDuration(u.minutes)}): {u.reason}
              </li>
            ))}
          </ul>
          <p className="muted small">
            Try moving the deadline, shortening the task, or lowering your daily free-time goal in{' '}
            <Link href="/settings">Settings</Link>.
          </p>
        </section>
      )}

      {savedForLater.length > 0 && (
        <section className="card later-card">
          <h3>Saved for later</h3>
          <p className="muted small">
            These are marked &quot;Whenever convenient&quot;, and this week had no spare time left, so your free time stays protected.
          </p>
          <ul>
            {savedForLater.map((u, i) => (
              <li key={i}>
                {u.title} ({fmtDuration(u.minutes)})
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="card cal-card">
        <WeekCalendar
          summary={summary}
          weekStart={weekStart}
          startDay={startDay}
          today={today}
          nowMin={offset === 0 ? nowMinutes() : null}
          selected={day.index}
          onSelectDay={(i) => {
            if (i !== day.index) setSelectedItem(null);
            setSelected(i);
          }}
          selectedItem={selectedItem}
          onSelectItem={setSelectedItem}
        />
        <CalendarLegend />
      </section>

      <section className={`card day-card ${day.index < startDay ? 'past' : ''}`}>
        <div className="day-head">
          <div>
            <h3>
              {day.name}
              {day.index === today && <span className="today-tag">Today</span>}
            </h3>
            <span className="muted small">{dateLabel(weekStart, day.index)}</span>
          </div>
          <div className="day-meta">
            <StressPill label={day.stressLabel} />
            <span className="free-amt">{fmtDuration(day.freeMin)} free</span>
          </div>
        </div>
        {selectedItem && <ItemDetail item={selectedItem} onClose={() => setSelectedItem(null)} />}
        {notes[day.index] && <p className="note">{notes[day.index]}</p>}
        {day.items.length ? (
          <ul className="items compact">
            {day.items.map((i, k) => (
              <ItemRow key={`${i.kind}-${i.id || k}`} item={i} />
            ))}
          </ul>
        ) : (
          <p className="muted small">Nothing scheduled.</p>
        )}
        {day.flexPending.length > 0 && (
          <p className="muted small">
            Not placed yet: {day.flexPending.map((f) => `${f.title} (${fmtDuration(f.duration)} anytime ${fmtRange(f.start, f.end)})`).join(', ')}.
            Tap Plan my week to pick a time.
          </p>
        )}
        {day.deadlines.length > 0 && <p className="due">Due: {day.deadlines.join(', ')}</p>}
      </section>
    </>
  );
}

function ItemDetail({ item, onClose }) {
  const kind = item.kind === 'task' ? 'Task session' : item.flexible ? 'Flexible commitment (time picked by FreeWeek)' : 'Commitment';
  const status = { done: 'Done', partial: 'Partly done', skipped: 'Skipped' }[item.status];
  return (
    <div className="item-detail">
      <div>
        <strong>{item.title}</strong>
        <span className="muted small">
          {fmtRange(item.start, item.end)} · {fmtDuration(item.end - item.start)} · {kind}
          {item.kind === 'task' && item.urgency ? ` · ${urgencyOf(item.urgency).label}` : ''}
          {status ? ` · ${status}` : ''}
        </span>
      </div>
      <button type="button" className="notice-x" onClick={onClose} aria-label="Close details">
        ×
      </button>
    </div>
  );
}

function WeekToggle({ offset, setOffset }) {
  return (
    <div className="segmented big">
      <button type="button" className={offset === 0 ? 'on' : ''} onClick={() => setOffset(0)}>
        This week
      </button>
      <button type="button" className={offset === 1 ? 'on' : ''} onClick={() => setOffset(1)}>
        Next week
      </button>
    </div>
  );
}
