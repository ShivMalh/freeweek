'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import AppShell from '../../components/AppShell';
import { ItemRow, Notice, StressPill, UndoText, WeekStylePicker, WEEK_STYLE_OPTIONS } from '../../components/ui';
import WeekCalendar, { CalendarLegend } from '../../components/WeekCalendar';
import { loadWeekView, generatePlan, saveWeekStyle, moveBlock, skipFlexBlock, completeTask, deleteTask, reopenTask } from '../../lib/data';
import { DAY_NAMES, dateLabel, fmtDuration, fmtRange, nowMinutes, todayIndex, toHHMM, toMin, weekStartISO } from '../../lib/dates';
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
          (r.late.length ? ` ${r.late.map((l) => l.title).join(', ')} couldn't fit in ${r.late[0].frame} and went later in the week.` : '') +
          (r.offTime?.length
            ? ` Your ${r.offTime.map((o) => o.pref).filter((v, i, a) => a.indexOf(v) === i).join('/')} time was taken by commitments, so ${r.offTime.map((o) => o.title).join(', ')} went at another time. Tap it in the calendar to move it.`
            : '')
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
  const weekStyle = data.profile.prefs.week_style || 'spread';

  async function changeStyle(v) {
    if (v === weekStyle) return;
    const label = WEEK_STYLE_OPTIONS.find((o) => o.value === v).label;
    setData({ ...data, profile: { ...data.profile, prefs: { ...data.profile.prefs, week_style: v } } });
    try {
      await saveWeekStyle(userId, v);
      setMsg(`"${label}" saved. ${hasPlan ? 'Tap Re-plan my week to apply it.' : 'Your next plan will use it.'}`);
    } catch (e) {
      setErr(e.message);
    }
  }

  // After a change made from the calendar: reload and keep showing the right day
  async function afterChange(text, dayIndex) {
    setSelectedItem(null);
    if (dayIndex != null) setSelected(dayIndex);
    setMsg(text);
    await load();
  }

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
              <strong>{blocks.filter((b) => b.task_id && b.day_of_week >= startDay).length}</strong> sessions planned
            </span>
            <span>
              <strong>{openTasks.length}</strong> open tasks
            </span>
            <span>
              <strong>{highDays}</strong> high-stress day{highDays === 1 ? '' : 's'}
            </span>
          </div>
        </div>
        {!nothingEntered && (
          <div className="style-row">
            <span className="style-q">How do you like your week?</span>
            <WeekStylePicker dark value={weekStyle} onChange={changeStyle} disabled={busy} />
          </div>
        )}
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
        {selectedItem && (
          <ItemDetail
            key={`${selectedItem.kind}-${selectedItem.id}`}
            item={selectedItem}
            day={day}
            summary={summary}
            weekStart={weekStart}
            startDay={startDay}
            task={tasks.find((t) => t.id === selectedItem.task_id)}
            onClose={() => setSelectedItem(null)}
            onChanged={afterChange}
            setErr={setErr}
          />
        )}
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

// Details for the block tapped in the calendar, with ways to change it:
//   task session        Move · Mark task done · Delete task
//   flexible commitment Move · Skip this time
//   fixed commitment    edit it on the Add page
function ItemDetail({ item, day, summary, weekStart, startDay, task, onClose, onChanged, setErr }) {
  const [moving, setMoving] = useState(false);
  const [working, setWorking] = useState(false);
  const dur = item.end - item.start;
  const [to, setTo] = useState({ day: Math.max(day.index, startDay), start: toHHMM(item.start) });

  const isTask = item.kind === 'task';
  const kind = isTask ? 'Task session' : item.flexible ? 'Flexible commitment (time picked by FreeWeek)' : 'Commitment';
  const status = { done: 'Done', partial: 'Partly done', skipped: 'Skipped' }[item.status];
  const changeable = (isTask || item.flexible) && (!item.status || item.status === 'planned') && day.index >= startDay;

  async function run(fn, text, dayIndex) {
    setWorking(true);
    setErr('');
    try {
      await fn();
      await onChanged(text, dayIndex);
    } catch (e) {
      setErr(e.message);
      setWorking(false);
    }
  }

  function saveMove(e) {
    e.preventDefault();
    const s = toMin(to.start);
    const en = s + dur;
    const d = Number(to.day);
    if (s < summary.wake || en > summary.sleep) {
      return setErr(`Pick a time between your wake-up and bedtime (${fmtRange(summary.wake, summary.sleep)}).`);
    }
    if (d === startDay && startDay === todayIndex() && weekStart === weekStartISO(0) && s < nowMinutes()) {
      return setErr('That time has already passed today.');
    }
    const clash = summary.days[d].items.find((i) => !(i.kind === item.kind && i.id === item.id) && i.start < en && s < i.end);
    if (clash) return setErr(`That overlaps ${clash.title} (${fmtRange(clash.start, clash.end)}). Pick another time.`);
    return run(
      () => moveBlock(item, { day: d, start: toHHMM(s), end: toHHMM(en) }),
      `Moved ${item.title} to ${DAY_NAMES[d]} at ${fmtRange(s, en)}. Re-planning will leave it there.`,
      d
    );
  }

  async function finishTask() {
    setWorking(true);
    setErr('');
    try {
      const removed = await completeTask(task);
      await onChanged(
        <UndoText
          onUndo={async () => {
            try {
              await reopenTask(task, removed);
              await onChanged(`Undone. "${task.title}" is back on your list and in your calendar.`);
            } catch (e) {
              setErr(e.message);
            }
          }}
        >
          Nice. &quot;{task.title}&quot; is done, so its sessions were cleared from your calendar.
        </UndoText>
      );
    } catch (e) {
      setErr(e.message);
      setWorking(false);
    }
  }

  function removeTask() {
    if (!window.confirm(`Delete the task "${task.title}"? All of its sessions are removed from your calendar.`)) return;
    run(() => deleteTask(task.id), `Deleted "${task.title}".`);
  }

  function skipFlex() {
    run(() => skipFlexBlock({ id: item.id }), `Skipped ${item.title} on ${day.name}. It won't be planned again this week.`);
  }

  return (
    <div className="item-detail">
      <div className="item-detail-head">
        <div>
          <strong>{item.title}</strong>
          <span className="muted small">
            {fmtRange(item.start, item.end)} · {fmtDuration(dur)} · {kind}
            {isTask && item.urgency ? ` · ${urgencyOf(item.urgency).label}` : ''}
            {status ? ` · ${status}` : ''}
            {item.pinned ? ' · Moved by you' : ''}
          </span>
        </div>
        <button type="button" className="notice-x" onClick={onClose} aria-label="Close details">
          ×
        </button>
      </div>

      {changeable && !moving && (
        <div className="detail-actions">
          <button type="button" className="btn btn-ghost btn-small" onClick={() => setMoving(true)} disabled={working}>
            Move
          </button>
          {isTask && task && (
            <>
              <button type="button" className="btn btn-done btn-small" onClick={finishTask} disabled={working}>
                Mark task done
              </button>
              <button type="button" className="btn btn-danger btn-small" onClick={removeTask} disabled={working}>
                Delete task
              </button>
            </>
          )}
          {item.flexible && (
            <button type="button" className="btn btn-ghost btn-small" onClick={skipFlex} disabled={working}>
              Skip this time
            </button>
          )}
        </div>
      )}
      {changeable && !moving && isTask && task && (
        <span className="u-hint">&quot;Mark task done&quot; finishes the whole task and clears its sessions. You can undo it.</span>
      )}

      {changeable && moving && (
        <form className="move-form" onSubmit={saveMove}>
          <div className="row-2">
            <label>
              Day
              <select value={to.day} onChange={(e) => setTo({ ...to, day: e.target.value })}>
                {DAY_NAMES.map((n, i) =>
                  i < startDay ? null : (
                    <option key={n} value={i}>
                      {n}
                    </option>
                  )
                )}
              </select>
            </label>
            <label>
              Starts at
              <input type="time" step={900} value={to.start} onChange={(e) => setTo({ ...to, start: e.target.value })} required />
            </label>
          </div>
          <span className="u-hint">Keeps its length ({fmtDuration(dur)}).</span>
          <div className="detail-actions">
            <button type="button" className="btn btn-ghost btn-small" onClick={() => setMoving(false)} disabled={working}>
              Cancel
            </button>
            <button className="btn btn-primary btn-small" disabled={working}>
              {working ? 'Moving…' : 'Move it'}
            </button>
          </div>
        </form>
      )}

      {!isTask && !item.flexible && (
        <p className="muted small detail-note">
          Fixed commitments are changed on the <Link href="/inputs">Add</Link> page.
        </p>
      )}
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
