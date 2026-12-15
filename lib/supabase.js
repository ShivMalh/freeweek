import { createClient } from '@supabase/supabase-js';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

export const supabaseConfigured = Boolean(url && key);

// One shared browser client. Row Level Security in the database makes sure
// each user only ever reads and writes their own rows.
export const supabase = supabaseConfigured ? createClient(url, key) : null;
