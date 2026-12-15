# FreeWeek: AI Weekly Planner

FreeWeek plans your week around your free time. You add your fixed commitments (classes, work shifts, outings) and the tasks you need to get done. FreeWeek then builds a balanced week, batches errands, protects free time each day, and writes a short game plan for every day. Each evening you check off what you did; unfinished work moves to the days ahead, and the app learns how long your tasks really take and when you get the most done.

Made for MIS325.

**Built with:** Next.js (hosted on Vercel) · Supabase (database + login) · Google Gemini, OpenAI or Anthropic (AI game plans)

---

## Setup (about 30–40 minutes, no coding needed)

### Step 1. Create the database in Supabase (10 min)

1. Go to [supabase.com](https://supabase.com), sign in with GitHub, and click **New project**. Pick any name (e.g. `freeweek`), set a database password, choose a nearby region, and create it. Wait about a minute for it to finish.
2. In the left sidebar open **SQL Editor** → **New query**. Open the file `supabase/schema.sql` from this project, copy everything, paste it in, and click **Run**. You should see "Success. No rows returned."
3. Turn off email confirmation so new accounts work right away: **Authentication** → **Sign In / Providers** → **Email** → switch **Confirm email** off → **Save**.
4. Get your keys: click **Connect** at the top of the project (or **Project Settings → API Keys**). Copy:
   - the **Project URL** (looks like `https://abcd1234.supabase.co`)
   - the **anon / publishable** key (a long string). Do *not* use the `service_role` / secret key.

> **Already set up the database before the urgency update?** Run `supabase/schema.sql` again in the SQL Editor. It's safe to re-run, and it lets tasks use the four urgency levels. Without it, saving a "Very urgent" task gives a check-constraint error.

### Step 2. Get a free AI key (5 min)

1. Go to [aistudio.google.com/apikey](https://aistudio.google.com/apikey) and sign in with a Google account.
2. Click **Create API key** and copy it.

(You can use an OpenAI or Anthropic key instead. Without any key, the app still works and writes simpler, rule-based game plans.)

### Step 3. Put the code on GitHub (10 min)

1. Unzip `freeweek.zip`.
2. On [github.com](https://github.com) click **New repository**. Name it `freeweek`, set it to **Public** (required for the class), and click **Create repository**.
3. On the new empty repository page, click the **uploading an existing file** link.
4. Open the unzipped `freeweek` folder, select **everything inside it** (the `app`, `components`, `lib`, `supabase` folders and the files like `package.json`), and drag it all into the browser. Click **Commit changes**.
   - Upload the *contents* of the folder, so `package.json` ends up at the top level of the repository, not inside a `freeweek/` subfolder.

### Step 4. Deploy on Vercel (10 min)

1. Go to [vercel.com](https://vercel.com), sign up with GitHub, then **Add New… → Project** and **Import** your `freeweek` repository.
2. Before clicking Deploy, open **Environment Variables** and add these three:

   | Name | Value |
   |---|---|
   | `NEXT_PUBLIC_SUPABASE_URL` | your Supabase Project URL |
   | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | your Supabase anon / publishable key |
   | `GEMINI_API_KEY` | your Google AI Studio key |

3. Click **Deploy**. After a minute or two you get a link like `https://freeweek-yourname.vercel.app`. That is the link for your Stage 2 submission.

### Step 5. Create a test account for your instructor

Open your Vercel link, click **Create account**, and sign up with something like `test@freeweek.app` / `mis325test`. Add a sample week so the grader sees a real plan. Put that username and password in your Stage 2 document.

---

## Making changes later

- **Easiest:** open a file on GitHub, click the pencil icon, edit, and **Commit changes**. Vercel automatically redeploys in about a minute.
- **If you add or change environment variables in Vercel:** go to **Deployments**, click **⋯** on the latest one, and choose **Redeploy**.
- **Keep Supabase awake:** free Supabase projects pause after about a week of no use. Open the app (or the Supabase dashboard) every few days until grades are posted, and click **Restore** in Supabase if it's paused.

## Running it on your own computer (optional)

Needs [Node.js](https://nodejs.org) 20.9 or newer.

```bash
npm install
cp .env.example .env.local   # then paste your keys into .env.local
npm run dev                  # open http://localhost:3000
```

## Troubleshooting

| What you see | Fix |
|---|---|
| "Almost there… FreeWeek can't find its Supabase keys" | The two `NEXT_PUBLIC_SUPABASE_...` variables are missing or misspelled in Vercel. Fix them, then Redeploy. |
| Sign-up says "Check your email to confirm" | Turn off **Confirm email** in Supabase (Step 1.3), or click the link in the email. |
| An error mentioning `relation ... does not exist` or `permission denied` | The database tables aren't set up. Run `supabase/schema.sql` again in the SQL Editor. |
| A red message: "AI game plans unavailable…" | The AI key is wrong or the model name changed. Check `GEMINI_API_KEY`. If the reason mentions the model, add an `AI_MODEL` variable with a current model name from Google AI Studio (for example a Flash model), then Redeploy. |
| Vercel build fails | Make sure `package.json` is at the top level of the repository (Step 3.4). |

---

## How it works

### Use cases and data flow

| Use case | Where | Data and processing | Output |
|---|---|---|---|
| 1. Set up your rhythm | **You** tab | Wake/sleep time, focus session length, energy peak and daily free-time goal are saved to the `profiles` table. | Every plan follows these settings. |
| 2. Enter your week | **Add** tab | Create, edit and delete commitments (`events`: day, start, end, weekly or one-off) and tasks (`tasks`: time needed, deadline, urgency level). You can add one commitment to several days at once. | Commitments grouped by day; open tasks with due dates. |
| 3. Plan the week | **Week** tab | The scheduler (`lib/scheduler.js`) places tasks into free time: no overlaps, 10-minute buffers, before deadlines, spreads long tasks into focus sessions across days, batches errands into one trip, protects your daily free-time minimum and balances load across days. The week is then sent to `/api/gameplan`, which asks the AI for a short game plan per day. Saved to `plan_blocks` and `plans`. | Week view with free hours, a stress level and a timeline bar for each day, AI game plans, and a list of anything that didn't fit. |
| 4. Daily check-in | **Today** tab | Mark each session Done (with actual time), Partly (time worked + time still needed) or Didn't do it; Undo is available. Updates `plan_blocks` and the task's remaining time. **Finish day & rebalance** re-plans the rest of the week. | Today's timeline with free stretches, game plan, sessions done, and a rebalanced week. |
| 5. Learning | **You** tab | `lib/stats.js` compares actual vs. estimated time and completion rates by time of day. New plans pad estimates (e.g. ×1.3) and favor the times you actually get things done. | "Your tasks take about 1.3× your estimate", completion rate, best time of day. |

### How tasks are prioritized

Each task gets one of four urgency levels. The scheduler places tasks in that order and aims for each level's time frame:

| Urgency (least to most) | Time frame | How it's scheduled |
|---|---|---|
| Whenever convenient | Only in spare time | Goes on your lightest days. Never cuts into your daily free-time minimum; if the week is full it's **saved for later** instead. |
| Need to get it done some time this week | By Sunday | Fit in on lighter days. Only dips into free time if the week is packed. |
| Prioritize, unless something is more urgent | Within the next 3 days | Scheduled right after very urgent tasks, at your best time of day (energy peak). |
| Very urgent | Today or tomorrow | Scheduled first, at the earliest open time, even if that uses some free time. |

The algorithm (`lib/scheduler.js`):

1. **Effective urgency.** A close deadline raises the level automatically: due within a day becomes *very urgent*, within 3 days becomes *prioritize*, and later this week becomes at least *this week*. Overdue tasks become *very urgent*.
2. **Order.** Sort tasks by effective urgency, then nearest deadline, then length. Long tasks are split into focus sessions, and errands of the same urgency are batched into one trip.
3. **Pick a day.** For each task, score every day from today to its deadline (or Sunday): `busy minutes + days from today × urgency weight + 300 per day past the level's time frame + a penalty for the due day itself and for stacking sessions of one task on the same day`. The lowest score wins. Days that would drop below your free-time minimum are skipped on the first pass.
4. **Second pass.** If nothing fits, very urgent, prioritize and this-week tasks may use some protected free time. Whenever-convenient tasks never do.
5. **Pick a time.** Within the chosen day, choose the slot that best fits: very urgent goes as early as possible, important work at your energy peak, and times of day you usually finish things are preferred. A 10-minute buffer is always kept around commitments.
6. **Report.** Anything that couldn't fit is listed on the Week tab (whenever-convenient tasks under "Saved for later").

### Why the AI doesn't place the time blocks

Plain code does the scheduling so times are always valid (no overlaps, no missed deadlines). The AI writes the human part: how to approach each day. If the AI is unavailable, built-in notes are used, so the app never breaks.

### Project structure

```
app/
  page.js              sign in / create account
  today/page.js        today's timeline, game plan, check-ins
  week/page.js         plan my week, week overview
  inputs/page.js       add/edit commitments and tasks
  settings/page.js     preferences, what FreeWeek has learned, sign out
  api/gameplan/route.js  server route that calls the AI (keeps the key secret)
  layout.js, globals.css
components/            app shell with bottom navigation, shared UI pieces
lib/
  scheduler.js         the planning formula
  stats.js             learning from check-ins
  notes.js             AI prompt text + fallback game plans
  data.js              all Supabase reads/writes
  dates.js             time helpers
supabase/schema.sql    database tables + row-level security
```

### Privacy and security

Row Level Security in Supabase means each user can only read and change their own rows. The AI key stays on the server, and `/api/gameplan` only answers signed-in users.
