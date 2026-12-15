'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import AppShell from '../../components/AppShell';
import { DayBar, FreeRow, ItemRow, Notice, StressPill } from '../../components/ui';
import { loadWeekView, checkIn, undoCheckIn, skipUnchecked, generatePlan } from '../../lib/data';
import { DAY_NAMES, dateLabel, fmtDuration, nowMinutes, toMin, todayIndex, weekStartISO } from '../../lib/dates';

function greeting() {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

export default function TodayPage() {
  return (
    <AppShell title={DAY_NAMES[todayIndex()]} eyebrow={`${greeting()} · ${dateLabel(weekStartISO(0), todayIndex())}`}>
      {(session) => <Today session={session} />}
    </AppShell>
  );
}

function Today({ session }) {
  const userId = session.user.id;
  const weekStart = weekStartISO(0);
  const tIdx = todayIndex();
  const [day, setDay] = useState(tIdx);
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await loadWeekView(userId, weekStart));
    } catch (e) {
      setErr(e.message);
    }
  }, [userId, weekStart]);

  useEffect(() => {
    load();
  }, [load]);

  async function finishDay() {
    if (!window.confirm('Finish today? Anything not checked off counts as not done and moves to later this week.')) return;
    setBusy(true);
    setErr('');
    try {
      await skipUnchecked(weekStart, tIdx);
      const r = await generatePlan({ userId, weekStart, startDay: tIdx + 1 });
      setMsg(
        `Week rebalanced: ${r.blocks.length} session${r.blocks.length === 1 ? '' : 's'} planned for the rest of the week.` +
          (r.unscheduled.length ? ` ${r.unscheduled.length} task${r.unscheduled.length > 1 ? 's' : ''} didn't fit, so check the Week tab.` : '')
      );
      await load();
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  }

  if (!data) return <div className="skeleton" />;

  const { summary, plan, blocks, tasks, profile } = data;
  const d = summary.days[day];
  const taskById = Object.fromEntries(tasks.map((t) => [t.id, t]));
  const blockById = Object.fromEntries(blocks.map((b) => [b.id, b]));
  const hasPlan = Boolean(plan) || blocks.length > 0;
  const note = Array.isArray(plan?.day_notes) ? plan.day_notes[day] : '';
  const sessions = d.items.filter((i) => i.kind === 'task');
  const doneCount = sessions.filter((i) => i.status === 'done').length;
  const canCheckIn = day <= tIdx;
  const isToday = day === tIdx;

  // Timeline rows: commitments, task sessions, and free stretches of 30+ minutes
  const rows = [
    ...d.items.map((i) => ({ type: 'item', start: i.start, item: i })),
    ...d.gaps.filter(([s, e]) => e - s >= 30).map(([s, e]) => ({ type: 'free', start: s, end: e })),
  ].sort((a, b) => a.start - b.start);

  return (
    <>
      {profile.prefs.display_name && isToday && <p className="hello">Hi {profile.prefs.display_name}, here&apos;s your day.</p>}
      <Notice kind="error" onClose={() => setErr('')}>{err}</Notice>
      <Notice kind="success" onClose={() => setMsg('')}>{msg}</Notice>

      <div className="day-switch">
        <button type="button" className="icon-btn" disabled={day === 0} onClick={() => setDay(day - 1)} aria-label="Previous day">
          ‹
        </button>
        <div>
          <strong>{isToday ? 'Today' : DAY_NAMES[day]}</strong>
          <span className="muted small"> {dateLabel(weekStart, day)}</span>
        </div>
        <button type="button" className="icon-btn" disabled={day === 6} onClick={() => setDay(day + 1)} aria-label="Next day">
          ›
        </button>
      </div>

      <section className="card today-summary">
        <div className="today-stats">
          <div>
            <span className="hero-number">{fmtDuration(d.freeMin)}</span>
            <span className="hero-label">free time</span>
          </div>
          <div>
            <span className="hero-number">
              {doneCount}/{sessions.length}
            </span>
            <span className="hero-label">sessions done</span>
          </div>
          <StressPill label={d.stressLabel} />
        </div>
        <DayBar day={d} wake={summary.wake} sleep={summary.sleep} nowMin={isToday ? nowMinutes() : null} />
      </section>

      {!hasPlan ? (
        <section className="card empty-card">
          <h2>No plan for this week yet</h2>
          <p className="muted">Add your commitments and tasks, then let FreeWeek build your week.</p>
          <div className="form-actions">
            <Link href="/inputs" className="btn btn-ghost">
              Add my week
            </Link>
            <Link href="/week" className="btn btn-primary">
              Plan my week
            </Link>
          </div>
        </section>
      ) : (
        note && (
          <section className="card gameplan">
            <h2>Game plan</h2>
            <p>{note}</p>
          </section>
        )
      )}

      {rows.length > 0 && (
        <section className="card">
          <h2>Timeline</h2>
          <ul className="items">
            {rows.map((r, k) =>
              r.type === 'free' ? (
                <FreeRow key={`free-${r.start}`} start={r.start} end={r.end} />
              ) : (
                <ItemRow key={`${r.item.kind}-${r.item.id || k}`} item={r.item}>
                  {r.item.kind === 'task' && canCheckIn && blockById[r.item.id] && (
                    <CheckIn
                      block={blockById[r.item.id]}
                      task={taskById[r.item.task_id]}
                      onChange={load}
                      setErr={setErr}
                    />
                  )}
                </ItemRow>
              )
            )}
          </ul>
        </section>
      )}

      {isToday && hasPlan && tIdx < 6 && (
        <section className="card finish-card">
          <div>
            <h2>End of the day?</h2>
            <p className="muted small">Check off what you did, then rebalance. Unfinished work moves to the days ahead.</p>
          </div>
          <button type="button" className="btn btn-primary btn-block" onClick={finishDay} disabled={busy}>
            {busy ? 'Rebalancing…' : 'Finish day & rebalance week'}
          </button>
        </section>
      )}
      {isToday && tIdx === 6 && (
        <Link href="/week" className="cta-strip">
          It&apos;s Sunday. <strong>Plan next week →</strong>
        </Link>
      )}
    </>
  );
}

function CheckIn({ block, task, onChange, setErr }) {
  const planned = toMin(block.end_time) - toMin(block.start_time);
  const [mode, setMode] = useState(null);
  const [actual, setActual] = useState(planned);
  const [need, setNeed] = useState(30);
  const [saving, setSaving] = useState(false);

  async function run(fn) {
    setSaving(true);
    try {
      await fn();
      setMode(null);
      await onChange();
    } catch (e) {
      setErr(e.message);
    } finally {
      setSaving(false);
    }
  }

  if (block.status !== 'planned') {
    const label =
      block.status === 'done'
        ? `Done · ${fmtDuration(block.actual_minutes || 0)}`
        : block.status === 'partial'
          ? `Partly done · ${fmtDuration(block.actual_minutes || 0)}`
          : 'Not done';
    return (
      <div className="checked-row">
        <span className={`badge st-${block.status}`}>{label}</span>
        <button type="button" className="link-btn" disabled={saving} onClick={() => run(() => undoCheckIn(block, task))}>
          Undo
        </button>
      </div>
    );
  }

  if (mode === 'done') {
    return (
      <div className="checkin-form">
        <label>
          How long did it take?
          <span className="inline-input">
            <input type="number" min={0} max={720} value={actual} onChange={(e) => setActual(e.target.value)} /> min
          </span>
        </label>
        <div className="checkin-actions">
          <button type="button" className="btn btn-small btn-primary" disabled={saving} onClick={() => run(() => checkIn(block, task, { status: 'done', actual }))}>
            Save
          </button>
          <button type="button" className="btn btn-small btn-ghost" onClick={() => setMode(null)}>
            Cancel
          </button>
        </div>
      </div>
    );
  }

  if (mode === 'partial') {
    return (
      <div className="checkin-form">
        <div className="row-2">
          <label>
            Worked
            <span className="inline-input">
              <input type="number" min={0} max={720} value={actual} onChange={(e) => setActual(e.target.value)} /> min
            </span>
          </label>
          <label>
            Still need
            <span className="inline-input">
              <input type="number" min={0} max={720} value={need} onChange={(e) => setNeed(e.target.value)} /> min
            </span>
          </label>
        </div>
        <div className="checkin-actions">
          <button
            type="button"
            className="btn btn-small btn-primary"
            disabled={saving}
            onClick={() => run(() => checkIn(block, task, { status: 'partial', actual, need }))}
          >
            Save
          </button>
          <button type="button" className="btn btn-small btn-ghost" onClick={() => setMode(null)}>
            Cancel
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="checkin-actions">
      <button type="button" className="btn btn-small btn-done" onClick={() => setMode('done')}>
        ✓ Done
      </button>
      <button
        type="button"
        className="btn btn-small btn-ghost"
        onClick={() => {
          setActual(Math.round(planned / 2));
          setMode('partial');
        }}
      >
        Partly
      </button>
      <button type="button" className="btn btn-small btn-ghost" disabled={saving} onClick={() => run(() => checkIn(block, task, { status: 'skipped' }))}>
        Didn&apos;t do it
      </button>
    </div>
  );
}
