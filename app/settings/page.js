'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import AppShell from '../../components/AppShell';
import { Notice, WeekStylePicker } from '../../components/ui';
import { loadProfile, saveProfile, loadStats, resetLearning, clearEverything } from '../../lib/data';
import { supabase } from '../../lib/supabase';

export default function SettingsPage() {
  return <AppShell title="Your rhythm" eyebrow="Settings">{(session) => <Settings session={session} />}</AppShell>;
}

const PERIOD_LABEL = { morning: 'Mornings', afternoon: 'Afternoons', evening: 'Evenings' };

function Settings({ session }) {
  const userId = session.user.id;
  const router = useRouter();
  const [prefs, setPrefs] = useState(null);
  const [isNew, setIsNew] = useState(false);
  const [stats, setStats] = useState(null);
  const [saving, setSaving] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  async function load() {
    try {
      const [p, s] = await Promise.all([loadProfile(userId), loadStats(userId)]);
      setPrefs(p.prefs);
      setIsNew(!p.exists);
      setStats(s);
    } catch (e) {
      setErr(e.message);
    }
  }
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  const set = (k) => (e) => setPrefs({ ...prefs, [k]: e.target.value });

  async function save(e) {
    e.preventDefault();
    if (prefs.sleep_time === prefs.wake_time) {
      setErr('Wake-up time and bedtime cannot be the same.');
      return;
    }
    setSaving(true);
    setErr('');
    try {
      await saveProfile(userId, prefs);
      setMsg('Saved. New plans will use these settings.');
      if (isNew) router.push('/inputs');
      setIsNew(false);
    } catch (e2) {
      setErr(e2.message);
    } finally {
      setSaving(false);
    }
  }

  async function reset() {
    if (!window.confirm('Forget what FreeWeek has learned about your habits?')) return;
    try {
      await resetLearning(userId);
      setMsg('Learning reset. FreeWeek will start fresh from your next check-ins.');
      await load();
    } catch (e) {
      setErr(e.message);
    }
  }

  async function clearAll() {
    if (
      !window.confirm(
        'Clear your week? This deletes all your commitments, tasks, plans and check-ins, and resets what FreeWeek has learned. Your settings stay. This cannot be undone.'
      )
    )
      return;
    setClearing(true);
    setErr('');
    try {
      await clearEverything(userId);
      setMsg('Your week is cleared. Add new commitments and tasks to start fresh.');
      await load();
    } catch (e) {
      setErr(e.message);
    } finally {
      setClearing(false);
    }
  }

  async function signOut() {
    await supabase.auth.signOut();
    router.replace('/');
  }

  if (!prefs) return <div className="skeleton" />;

  return (
    <>
      {isNew && (
        <div className="card welcome">
          <h2>Welcome to FreeWeek</h2>
          <p>Start by telling FreeWeek your daily rhythm. Next you&apos;ll add your commitments and tasks.</p>
        </div>
      )}
      <Notice kind="error" onClose={() => setErr('')}>{err}</Notice>
      <Notice kind="success" onClose={() => setMsg('')}>{msg}</Notice>

      <form className="card form" onSubmit={save}>
        <h2>Daily rhythm</h2>
        <label>
          <span>
            Your first name <span className="optional">(optional)</span>
          </span>
          <input value={prefs.display_name || ''} onChange={set('display_name')} maxLength={40} />
        </label>
        <div className="row-2">
          <label>
            Wake up
            <input type="time" value={prefs.wake_time} onChange={set('wake_time')} required />
          </label>
          <label>
            Bedtime
            <input type="time" value={prefs.sleep_time} onChange={set('sleep_time')} required />
          </label>
        </div>
        <label>
          Focus session length
          <select value={prefs.focus_minutes} onChange={set('focus_minutes')}>
            {[30, 45, 60, 90, 120].map((m) => (
              <option key={m} value={m}>
                {m} minutes
              </option>
            ))}
          </select>
        </label>
        <label>
          When do you have the most energy?
          <select value={prefs.energy_peak} onChange={set('energy_peak')}>
            <option value="morning">Morning</option>
            <option value="afternoon">Afternoon</option>
            <option value="evening">Evening</option>
          </select>
        </label>
        <label>
          Free time to protect each day
          <select value={prefs.min_free_minutes} onChange={set('min_free_minutes')}>
            {[60, 90, 120, 180, 240, 300].map((m) => (
              <option key={m} value={m}>
                At least {m / 60} hour{m === 60 ? '' : 's'}
              </option>
            ))}
          </select>
        </label>
        <div className="field">
          <span className="field-label">How do you like your week laid out?</span>
          <WeekStylePicker value={prefs.week_style || 'spread'} onChange={(v) => setPrefs({ ...prefs, week_style: v })} />
          <span className="u-hint">
            {
              {
                spread: 'Tasks are spread evenly, so no day gets buried.',
                early: 'Tasks are packed into the first days so the end of your week is free.',
                sunday: 'Sunday takes the bulk of your tasks to warm up for the week; anything urgent still happens sooner.',
              }[prefs.week_style || 'spread']
            }
          </span>
        </div>
        <button className="btn btn-primary btn-block" disabled={saving}>
          {saving ? 'Saving…' : isNew ? 'Save and add my week' : 'Save'}
        </button>
      </form>

      <section className="card">
        <h2>What FreeWeek has learned</h2>
        {!stats || stats.checkedBlocks < 3 ? (
          <p className="muted">
            Check in on a few days from the <Link href="/today">Today</Link> tab. FreeWeek will learn how long your tasks
            really take and when you get the most done, then use that in every new plan.
          </p>
        ) : (
          <>
            <ul className="learned">
              {stats.estimateRatio != null && (
                <li>
                  <span className="big">{stats.estimateRatio.toFixed(1)}×</span>
                  <span>
                    Your tasks take about {stats.estimateRatio.toFixed(1)}× your estimate.
                    {stats.multiplier.all ? ' New plans pad your estimates to match.' : ''}
                  </span>
                </li>
              )}
              {stats.completionRate != null && (
                <li>
                  <span className="big">{Math.round(stats.completionRate * 100)}%</span>
                  <span>of planned sessions completed ({stats.checkedBlocks} checked in).</span>
                </li>
              )}
              {stats.bestPeriod && (
                <li>
                  <span className="big">★</span>
                  <span>{PERIOD_LABEL[stats.bestPeriod]} are when you get the most done, so FreeWeek favors them.</span>
                </li>
              )}
            </ul>
            <div className="period-bars">
              {Object.entries(stats.periodRate).map(([k, v]) => (
                <div key={k} className="period-bar">
                  <span>{PERIOD_LABEL[k]}</span>
                  <div className="bar">
                    <div style={{ width: `${v == null ? 0 : Math.round(v * 100)}%` }} />
                  </div>
                  <span className="muted">{v == null ? 'no data yet' : `${Math.round(v * 100)}%`}</span>
                </div>
              ))}
            </div>
            <button type="button" className="btn btn-ghost" onClick={reset}>
              Reset what it learned
            </button>
          </>
        )}
      </section>

      <section className="card">
        <h2>Start over</h2>
        <p className="muted">
          Done with this week? Clear every commitment, task and plan in one step, so you can enter a new week from scratch. Your
          settings above stay the same.
        </p>
        <button type="button" className="btn btn-danger btn-block" onClick={clearAll} disabled={clearing}>
          {clearing ? 'Clearing…' : 'Clear my week'}
        </button>
      </section>

      <section className="card account">
        <div>
          <h2>Account</h2>
          <p className="muted">{session.user.email}</p>
        </div>
        <button type="button" className="btn btn-ghost" onClick={signOut}>
          Sign out
        </button>
      </section>
    </>
  );
}
