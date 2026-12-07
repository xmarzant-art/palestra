/* =========================================================
   Configurazione Supabase (Dati Online & Account Utenti)
   Incolla qui i tuoi valori da:
   Supabase Dashboard -> Project Settings -> API
   ========================================================= */

export const SUPABASE_CONFIG = {
  // Esempio: 'https://abcdefghijklmno.supabase.co'
  url: 'https://eecmwhtgfpndfsfucxmi.supabase.co/rest/v1/',

  // La chiave pubblica "anon" / "publishable" (sicura lato client grazie a RLS)
  anonKey: 'sb_publishable_dYWJEpTNYukpq-9Wgab1cQ_JtInWTKr',

  // Se true (consigliato online), obbliga l'utente a fare login/registrazione
  // prima di usare l'app quando url e anonKey sono configurati.
  requireAuth: true
};

export function isSupabaseConfigured() {
  return Boolean(
    SUPABASE_CONFIG.url &&
    SUPABASE_CONFIG.url.startsWith('https://') &&
    SUPABASE_CONFIG.anonKey &&
    SUPABASE_CONFIG.anonKey.length > 20
  );
}
