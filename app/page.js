'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabase, supabaseConfigured } from '../lib/supabase';
import { SetupNeeded, useSession } from '../components/AppShell';

export default function Landing() {
  const session = useSession();
  const router = useRouter();
  const [mode, setMode] = useState('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  useEffect(() => {
    if (session) router.replace('/today');
  }, [session, router]);

  if (!supabaseConfigured) return <SetupNeeded />;

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setInfo('');
    try {
      if (mode === 'signup') {
        const { data, error: err } = await supabase.auth.signUp({ email, password });
        if (err) throw err;
        if (data.session) router.replace('/settings');
        else setInfo('Check your email to confirm your account, then sign in.');
      } else {
        const { error: err } = await supabase.auth.signInWithPassword({ email, password });
        if (err) throw err;
        router.replace('/today');
      }
    } catch (err) {
      setError(err.message || 'Something went wrong');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="landing">
      <div className="landing-hero">
        <div className="logo-mark" aria-hidden="true">
          <span />
        </div>
        <h1>FreeWeek</h1>
        <p className="tagline">Your week, planned around your free time.</p>
        <ul className="landing-points">
          <li>
            <strong>Add your week:</strong> classes, shifts, plans and the tasks you need to get done.
          </li>
          <li>
            <strong>Get a plan:</strong> balanced days, batched errands and protected free time.
          </li>
          <li>
            <strong>Check in each night:</strong> FreeWeek reschedules what&apos;s left and learns how you work.
          </li>
        </ul>
      </div>

      <form className="card auth-card" onSubmit={submit}>
        <div className="segmented" role="tablist">
          <button type="button" className={mode === 'signin' ? 'on' : ''} onClick={() => setMode('signin')}>
            Sign in
          </button>
          <button type="button" className={mode === 'signup' ? 'on' : ''} onClick={() => setMode('signup')}>
            Create account
          </button>
        </div>
        <label>
          Email
          <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
        </label>
        <label>
          Password
          <input
            type="password"
            required
            minLength={6}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
          />
        </label>
        {error && <p className="form-error">{error}</p>}
        {info && <p className="form-info">{info}</p>}
        <button className="btn btn-primary btn-block" disabled={busy}>
          {busy ? 'One moment…' : mode === 'signup' ? 'Create account' : 'Sign in'}
        </button>
      </form>
    </div>
  );
}
