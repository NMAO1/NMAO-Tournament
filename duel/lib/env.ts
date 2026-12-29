// Public Supabase credentials for the SHARED Tournament backend (same project as
// Compete — Duel is a thin second client over the same engine, not a new DB).
// The anon key is a PUBLIC client key; RLS is the real boundary, so it lives in
// source like the Compete app's env.ts.
export const SUPABASE_URL = "https://oxzuavpyoetchwebdejp.supabase.co";

export const SUPABASE_ANON_KEY =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im94enVhdnB5b2V0Y2h3ZWJkZWpwIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODU5NjgyNjUsImV4cCI6MjEwMTU0NDI2NX0.SEBXeo_FqsyqV8xS5dwaGymXI6mYPy8-9uMAgaX4fhg";
