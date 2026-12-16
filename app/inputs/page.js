'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import AppShell from '../../components/AppShell';
import { EVENT_TYPES, TASK_TYPES, Notice, UndoText, labelOf } from '../../components/ui';
import { loadEditableEvents, saveEvents, deleteEvent, loadTasks, saveTask, deleteTask, completeTask, reopenTask } from '../../lib/data';
import { URGENCY, urgencyOf } from '../../lib/urgency';
import { TIME_PREFS } from '../../lib/scheduler';
import { DAY_NAMES, DAY_SHORT, fmtRange, fmtDuration, toMin, todayIndex, weekStartISO, dayIndex, isoDate, parseISO } from '../../lib/dates';

export default function InputsPage() {
  return <AppShell title="Your week" eyebrow="Add & edit">{() => <Inputs />}</AppShell>;
}

function Inputs() {
  const [tab, setTab] = useState('events');
  const [events, setEvents] = useState(null);
  const [tasks, setTasks] = useState(null);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');

  async function load() {
    try {
      const [e, t] = await Promise.all([loadEditableEvents(), loadTasks()]);
      setEvents(e);
      setTasks(t);
    } catch (e2) {
      setErr(e2.message);
    }
  }
  useEffect(() => {
    load();
  }, []);

  const ready = events && tasks && (events.length > 0 || tasks.some((t) => !t.done));

  return (
    <>
      <div className="segmented big">
        <button type="button" className={tab === 'events' ? 'on' : ''} onClick={() => setTab('events')}>
          Commitments{events ? ` (${events.length})` : ''}
        </button>
        <button type="button" className={tab === 'tasks' ? 'on' : ''} onClick={() => setTab('tasks')}>
          Tasks{tasks ? ` (${tasks.filter((t) => !t.done).length})` : ''}
        </button>
      </div>
      <Notice kind="error" onClose={() => setErr('')}>{err}</Notice>
      <Notice kind="success" onClose={() => setMsg('')}>{msg}</Notice>
      {ready && (
        <Link href="/week" className="cta-strip">
          Ready? <strong>Plan my week →</strong>
        </Link>
      )}
      {!events || !tasks ? (
        <div className="skeleton" />
      ) : tab === 'events' ? (
        <EventsTab events={events} reload={load} setErr={setErr} setMsg={setMsg} />
      ) : (
        <TasksTab tasks={tasks} reload={load} setErr={setErr} setMsg={setMsg} />
      )}
    </>
  );
}

// ---------------------------------------------------------------- commitments
const emptyEvent = () => ({
  title: '',
  category: 'class',
  days: [todayIndex()],
  start_time: '09:00',
  end_time: '10:00',
  flexible: false,
  duration_minutes: 60,
  repeats: true,
  which: 0,
});

const DURATIONS = [15, 30, 45, 60, 90, 120, 150, 180, 240];

// "1h anytime 6 AM – 9 PM" for flexible commitments, "9 AM – 10 AM" for fixed ones
function eventTimeLabel(ev) {
  const range = fmtRange(toMin(ev.start_time), toMin(ev.end_time));
  return ev.flexible ? `${fmtDuration(ev.duration_minutes)} anytime ${range}` : range;
}

function EventsTab({ events, reload, setErr, setMsg }) {
  const [form, setForm] = useState(emptyEvent);
  const [editing, setEditing] = useState(null);
  const [saving, setSaving] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });

  function toggleDay(d) {
    if (editing) return setForm({ ...form, days: [d] });
    const days = form.days.includes(d) ? form.days.filter((x) => x !== d) : [...form.days, d].sort();
    return setForm({ ...form, days });
  }

  function startEdit(ev) {
    setEditing(ev.id);
    setForm({
      title: ev.title,
      category: ev.category,
      days: [ev.day_of_week],
      start_time: ev.start_time,
      end_time: ev.end_time,
      flexible: Boolean(ev.flexible),
      duration_minutes: ev.duration_minutes || 60,
      repeats: ev.repeats,
      which: ev.week_start === weekStartISO(1) ? 1 : 0,
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function cancel() {
    setEditing(null);
    setForm(emptyEvent());
  }

  async function submit(e) {
    e.preventDefault();
    if (!form.title.trim()) return setErr('Give the commitment a name.');
    if (!form.days.length) return setErr('Pick at least one day.');
    const windowMin = toMin(form.end_time) - toMin(form.start_time);
    if (windowMin <= 0) return setErr(form.flexible ? '"Until" must be after "From".' : 'End time must be after the start time.');
    if (form.flexible && Number(form.duration_minutes) > windowMin)
      return setErr(`The window is only ${fmtDuration(windowMin)}, shorter than ${fmtDuration(Number(form.duration_minutes))}. Widen it or shorten the time needed.`);
    setSaving(true);
    try {
      const rows = form.days.map((d) => ({
        title: form.title.trim(),
        category: form.category,
        day_of_week: d,
        start_time: form.start_time,
        end_time: form.end_time,
        flexible: form.flexible,
        duration_minutes: form.flexible ? Number(form.duration_minutes) : null,
        repeats: form.repeats,
        week_start: form.repeats ? null : weekStartISO(Number(form.which)),
      }));
      await saveEvents(rows, editing);
      setMsg(editing ? 'Commitment updated.' : `Added ${rows.length} commitment${rows.length > 1 ? 's' : ''}.`);
      cancel();
      await reload();
    } catch (e2) {
      setErr(e2.message);
    } finally {
      setSaving(false);
    }
  }

  async function remove(ev) {
    if (!window.confirm(`Delete "${ev.title}" on ${DAY_NAMES[ev.day_of_week]}?`)) return;
    try {
      await deleteEvent(ev.id);
      if (editing === ev.id) cancel();
      await reload();
    } catch (e2) {
      setErr(e2.message);
    }
  }

  return (
    <>
      <form className="card form" onSubmit={submit}>
        <h2>{editing ? 'Edit commitment' : 'Add a commitment'}</h2>
        <p className="muted small">
          Fixed: classes, shifts, appointments. Flexible: things like the gym that happen sometime in a window, and FreeWeek picks the
          best time.
        </p>
        <div className="segmented" role="radiogroup" aria-label="Timing">
          <button type="button" role="radio" aria-checked={!form.flexible} className={!form.flexible ? 'on' : ''} onClick={() => setForm({ ...form, flexible: false })}>
            Fixed time
          </button>
          <button type="button" role="radio" aria-checked={form.flexible} className={form.flexible ? 'on' : ''} onClick={() =>
              // A wider window is the useful default for something like the gym
              setForm({
                ...form,
                flexible: true,
                ...(form.start_time === '09:00' && form.end_time === '10:00' ? { start_time: '06:00', end_time: '21:00' } : {}),
              })
            }>
            Flexible time
          </button>
        </div>
        <label>
          What is it?
          <input
            value={form.title}
            onChange={set('title')}
            placeholder={form.flexible ? 'e.g. Gym, Run, Call home' : 'e.g. Work shift, MIS 325, Dinner with Sam'}
            maxLength={60}
          />
        </label>
        <label>
          Type
          <select value={form.category} onChange={set('category')}>
            {EVENT_TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        </label>
        <div className="field">
          <span className="field-label">{editing ? 'Day' : 'Day(s)'}</span>
          <div className="chips">
            {DAY_SHORT.map((d, i) => (
              <button type="button" key={d} className={`chip ${form.days.includes(i) ? 'on' : ''}`} onClick={() => toggleDay(i)}>
                {d}
              </button>
            ))}
          </div>
        </div>
        <div className="row-2">
          <label>
            {form.flexible ? 'Available from' : 'Starts'}
            <input type="time" value={form.start_time} onChange={set('start_time')} required />
          </label>
          <label>
            {form.flexible ? 'Until' : 'Ends'}
            <input type="time" value={form.end_time} onChange={set('end_time')} required />
          </label>
        </div>
        {form.flexible && (
          <label>
            Time needed
            <select value={form.duration_minutes} onChange={set('duration_minutes')}>
              {DURATIONS.map((m) => (
                <option key={m} value={m}>
                  {fmtDuration(m)}
                </option>
              ))}
              {!DURATIONS.includes(Number(form.duration_minutes)) && (
                <option value={form.duration_minutes}>{fmtDuration(Number(form.duration_minutes))}</option>
              )}
            </select>
            <span className="u-hint">FreeWeek fits it into your free time inside this window, a little differently each day if needed.</span>
          </label>
        )}
        <label className="check">
          <input type="checkbox" checked={form.repeats} onChange={set('repeats')} />
          Repeats every week
        </label>
        {!form.repeats && (
          <label>
            Which week?
            <select value={form.which} onChange={set('which')}>
              <option value={0}>This week</option>
              <option value={1}>Next week</option>
            </select>
          </label>
        )}
        <div className="form-actions">
          {editing && (
            <button type="button" className="btn btn-ghost" onClick={cancel}>
              Cancel
            </button>
          )}
          <button className="btn btn-primary" disabled={saving}>
            {saving ? 'Saving…' : editing ? 'Save changes' : 'Add'}
          </button>
        </div>
      </form>

      {events.length === 0 ? (
        <p className="empty">No commitments yet. Add your classes and work shifts first.</p>
      ) : (
        DAY_NAMES.map((name, d) => {
          const list = events.filter((e) => e.day_of_week === d);
          if (!list.length) return null;
          return (
            <section key={name} className="list-group">
              <h3>{name}</h3>
              <ul className="list">
                {list.map((ev) => (
                  <li key={ev.id} className={editing === ev.id ? 'editing' : ''}>
                    <span className={`dot cat-event ${ev.flexible ? 'flex' : ''}`} />
                    <div className="list-main">
                      <span className="list-title">{ev.title}</span>
                      <span className="list-meta">
                        {ev.flexible && <span className="tag flex-tag">Flexible</span>}
                        {eventTimeLabel(ev)} · {labelOf(EVENT_TYPES, ev.category)} ·{' '}
                        {ev.repeats ? 'weekly' : ev.week_start === weekStartISO(0) ? 'this week only' : 'next week only'}
                      </span>
                    </div>
                    <button type="button" className="icon-btn" onClick={() => startEdit(ev)}>
                      Edit
                    </button>
                    <button type="button" className="icon-btn danger" onClick={() => remove(ev)}>
                      Delete
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          );
        })
      )}
    </>
  );
}

// ---------------------------------------------------------------- tasks
const emptyTask = () => ({ title: '', category: 'assignment', est_minutes: 60, deadline: '', priority: 2, time_pref: '' });

// Optional time of day; '' = any time (the default)
const TIME_PREF_OPTIONS = [{ value: '', label: 'Any time' }, ...Object.entries(TIME_PREFS).map(([value, p]) => ({ value, label: p.label }))];
const TIME_PREF_HINTS = {
  '': 'FreeWeek picks the best open time.',
  morning: 'Placed before noon, around your commitments.',
  afternoon: 'Placed between noon and 5 PM, around your commitments.',
  evening: 'Placed between 5 and 9 PM, around your commitments.',
  night: 'Placed after 9 PM, before your bedtime.',
};

function dueLabel(deadline) {
  if (!deadline) return 'No deadline';
  const diff = dayIndex(isoDate(new Date()), deadline);
  if (diff < 0) return 'Overdue';
  if (diff === 0) return 'Due today';
  if (diff === 1) return 'Due tomorrow';
  const d = parseISO(deadline);
  if (diff < 7) return `Due ${d.toLocaleDateString('en-US', { weekday: 'long' })}`;
  return `Due ${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`;
}

function TasksTab({ tasks, reload, setErr, setMsg }) {
  const [form, setForm] = useState(emptyTask);
  const [editing, setEditing] = useState(null);
  const [saving, setSaving] = useState(false);
  const [showDone, setShowDone] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  // Most urgent first, then soonest deadline
  const open = tasks
    .filter((t) => !t.done)
    .sort((a, b) => b.priority - a.priority || (a.deadline || '9999').localeCompare(b.deadline || '9999'));
  const done = tasks.filter((t) => t.done);

  function startEdit(t) {
    setEditing(t);
    setForm({ title: t.title, category: t.category, est_minutes: t.est_minutes, deadline: t.deadline || '', priority: t.priority, time_pref: t.time_pref || '' });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  function cancel() {
    setEditing(null);
    setForm(emptyTask());
  }

  async function submit(e) {
    e.preventDefault();
    const est = Number(form.est_minutes);
    if (!form.title.trim()) return setErr('Give the task a name.');
    if (!est || est < 5 || est > 1440) return setErr('Estimated time should be between 5 minutes and 24 hours.');
    setSaving(true);
    try {
      await saveTask(
        {
          title: form.title.trim(),
          category: form.category,
          est_minutes: Math.round(est),
          deadline: form.deadline || null,
          priority: Number(form.priority),
          // Only sent when used, so tasks still save if the time_pref column hasn't been added yet
          ...(form.time_pref || editing?.time_pref ? { time_pref: form.time_pref || null } : {}),
        },
        editing
      );
      setMsg(editing ? 'Task updated.' : 'Task added.');
      cancel();
      await reload();
    } catch (e2) {
      setErr(e2.message);
    } finally {
      setSaving(false);
    }
  }

  async function finish(t) {
    try {
      const removed = await completeTask(t);
      setMsg(
        <UndoText onUndo={() => reopen(t, removed, true)}>
          Nice. &quot;{t.title}&quot; is done{removed.length ? ' and its planned sessions were cleared' : ''}.
        </UndoText>
      );
      await reload();
    } catch (e2) {
      setErr(e2.message);
    }
  }

  // Un-finish a task. Right after finishing (Undo) its sessions go back on the calendar too.
  async function reopen(t, restore = [], isUndo = false) {
    try {
      await reopenTask(t, restore);
      setMsg(
        isUndo && restore.length
          ? `Undone. "${t.title}" is back on your list and in your calendar.`
          : `"${t.title}" is back on your list. Re-plan your week to schedule it.`
      );
      await reload();
    } catch (e2) {
      setErr(e2.message);
    }
  }

  async function remove(t) {
    if (!window.confirm(`Delete "${t.title}"? Its scheduled sessions will be removed too.`)) return;
    try {
      await deleteTask(t.id);
      if (editing?.id === t.id) cancel();
      await reload();
    } catch (e2) {
      setErr(e2.message);
    }
  }

  return (
    <>
      <form className="card form" onSubmit={submit}>
        <h2>{editing ? 'Edit task' : 'Add a task'}</h2>
        <p className="muted small">Things to fit in this week: assignments, errands, chores, the gym.</p>
        <label>
          What needs doing?
          <input value={form.title} onChange={set('title')} placeholder="e.g. FIN 325 problem set, Groceries" maxLength={60} />
        </label>
        <div className="row-2">
          <label>
            Type
            <select value={form.category} onChange={set('category')}>
              {TASK_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Time needed
            <select value={form.est_minutes} onChange={set('est_minutes')}>
              {[15, 30, 45, 60, 90, 120, 180, 240, 300, 360, 480].map((m) => (
                <option key={m} value={m}>
                  {fmtDuration(m)}
                </option>
              ))}
              {![15, 30, 45, 60, 90, 120, 180, 240, 300, 360, 480].includes(Number(form.est_minutes)) && (
                <option value={form.est_minutes}>{fmtDuration(Number(form.est_minutes))}</option>
              )}
            </select>
          </label>
        </div>
        <div className="field">
          <span className="field-label">How urgent is it?</span>
          <div className="urgency-options" role="radiogroup" aria-label="Urgency">
            {URGENCY.map((u) => (
              <button
                type="button"
                role="radio"
                aria-checked={Number(form.priority) === u.value}
                key={u.value}
                className={`urgency-option u-${u.value} ${Number(form.priority) === u.value ? 'on' : ''}`}
                onClick={() => setForm({ ...form, priority: u.value })}
              >
                <span className="u-name">{u.label}</span>
                <span className="u-frame">{u.frame}</span>
              </button>
            ))}
          </div>
          <span className="u-hint">{urgencyOf(form.priority).hint}</span>
        </div>
        <label>
          <span>
            Deadline <span className="optional">(optional)</span>
          </span>
          <input type="date" value={form.deadline} onChange={set('deadline')} />
          <span className="u-hint">A close deadline raises the urgency automatically.</span>
        </label>
        <div className="field">
          <span className="field-label">
            Best time of day <span className="optional">(optional)</span>
          </span>
          <div className="segmented small" role="radiogroup" aria-label="Best time of day">
            {TIME_PREF_OPTIONS.map((o) => (
              <button
                type="button"
                role="radio"
                key={o.value || 'any'}
                aria-checked={form.time_pref === o.value}
                className={form.time_pref === o.value ? 'on' : ''}
                onClick={() => setForm({ ...form, time_pref: o.value })}
              >
                {o.label}
              </button>
            ))}
          </div>
          <span className="u-hint">{TIME_PREF_HINTS[form.time_pref] || TIME_PREF_HINTS['']}</span>
        </div>
        <div className="form-actions">
          {editing && (
            <button type="button" className="btn btn-ghost" onClick={cancel}>
              Cancel
            </button>
          )}
          <button className="btn btn-primary" disabled={saving}>
            {saving ? 'Saving…' : editing ? 'Save changes' : 'Add task'}
          </button>
        </div>
      </form>

      {open.length === 0 ? (
        <p className="empty">No open tasks. Add what you need to get done this week.</p>
      ) : (
        <>
        <p className="list-hint">
          <span className="check-btn mini" aria-hidden="true" /> Tap <strong>Done</strong> when you finish a task. It moves to your
          finished list, and you can undo it.
        </p>
        <ul className="list">
          {open.map((t) => {
            const left = t.remaining_minutes ?? t.est_minutes;
            return (
              <li key={t.id} className={editing?.id === t.id ? 'editing' : ''}>
                <button type="button" className="done-btn" onClick={() => finish(t)} aria-label={`Mark ${t.title} done`} title="Mark this task finished">
                  <span className="check-btn" aria-hidden="true" />
                  <span className="done-label">Done</span>
                </button>
                <div className="list-main">
                  <span className="list-title">{t.title}</span>
                  <span className="list-meta">
                    <span className={`tag u-tag u-${t.priority}`}>{urgencyOf(t.priority).short}</span>
                    <span className={`tag cat-${t.category}`}>{labelOf(TASK_TYPES, t.category)}</span>
                    {fmtDuration(left)}
                    {left !== t.est_minutes ? ` left of ${fmtDuration(t.est_minutes)}` : ''} · {dueLabel(t.deadline)}
                    {TIME_PREFS[t.time_pref] ? ` · ${TIME_PREFS[t.time_pref].label.toLowerCase()}` : ''}
                  </span>
                </div>
                <button type="button" className="icon-btn" onClick={() => startEdit(t)}>
                  Edit
                </button>
                <button type="button" className="icon-btn danger" onClick={() => remove(t)}>
                  Delete
                </button>
              </li>
            );
          })}
        </ul>
        </>
      )}

      {done.length > 0 && (
        <div className="done-section">
          <button type="button" className="link-btn" onClick={() => setShowDone(!showDone)}>
            {showDone ? 'Hide' : 'Show'} {done.length} finished task{done.length > 1 ? 's' : ''}
          </button>
          {showDone && (
            <ul className="list muted-list">
              {done.map((t) => (
                <li key={t.id}>
                  <span className="check-btn checked" aria-hidden="true" />
                  <div className="list-main">
                    <span className="list-title strike">{t.title}</span>
                    <span className="list-meta">
                      {labelOf(TASK_TYPES, t.category)}
                      {t.completed_at ? ` · finished ${new Date(t.completed_at).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}` : ''}
                    </span>
                  </div>
                  <button type="button" className="icon-btn" onClick={() => reopen(t)} title="Put this task back on your list">
                    Not done
                  </button>
                  <button type="button" className="icon-btn danger" onClick={() => remove(t)}>
                    Delete
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </>
  );
}
