# IronLog — Web App PWA Gestione Allenamenti Palestra

Applicazione web mobile-first (HTML5, CSS3, JavaScript puro, zero build) installabile su smartphone come PWA, funzionante offline e pronta per la sincronizzazione cloud multi-utente con **Supabase** e hosting gratuito su **GitHub Pages**.

---

## 1. Come configurare Supabase (Account + Dati Online)

1. Vai su [https://supabase.com](https://supabase.com) e crea un account gratuito.
2. Clicca **New Project**, scegli un nome (es. `ironlog-gym`), imposta una password database, scegli la regione `Frankfurt (eu-central-1)` e attendi 1-2 minuti.
3. Nel menu a sinistra apri **SQL Editor** → **New query**, incolla tutto il contenuto del file `supabase_setup.sql` e clicca **Run**.
4. Nel menu a sinistra apri **Authentication** → **Providers** → **Email** e assicurati che sia attivo (*Enable Email provider*).
   - *(Consigliato per accesso immediato)*: se vuoi che i nuovi utenti entrino subito senza dover cliccare il link nell'email, disattiva **Confirm email** nelle impostazioni di Email Auth.
5. Vai su **Project Settings** (ingranaggio in basso a sinistra) → **API** e copia:
   - **Project URL** (es. `https://xxxxx.supabase.co`)
   - **anon / public key** (chiave pubblica sicura grazie a Row Level Security)
6. Apri il file `js/supabaseConfig.js` e incolla i due valori in `url` e `anonKey`.

---

## 2. Come pubblicare il sito gratis su GitHub Pages

1. Vai su [https://github.com](https://github.com) e crea un account (o accedi).
2. Clicca **+** in alto a destra → **New repository**.
3. Inserisci un nome (es. `ironlog-gym`), lascia **Public** e clicca **Create repository**.
4. Nella pagina del repository clicca **uploading an existing file**, estrai lo ZIP e trascina dentro **tutti i file e le cartelle** (`index.html`, `manifest.json`, `sw.js`, `.nojekyll`, `css/`, `js/`, `icons/`). Poi clicca **Commit changes**.
5. Vai su **Settings** del repository → **Pages** (menu a sinistra).
6. Sotto **Build and deployment** → **Source** seleziona **Deploy from a branch**, scegli branch `main` e cartella `/ (root)`, poi clicca **Save**.
7. Attendi ~1 minuto: comparirà il link HTTPS del tuo sito (es. `https://tuo-username.github.io/ironlog-gym/`).

---

## 3. Come installarla sullo smartphone

- **Android (Chrome)**: apri il link GitHub Pages, tocca l'icona di installazione in alto nell'app (o menu `⋮` → *Installa app*).
- **iPhone (Safari)**: apri il link GitHub Pages, tocca il pulsante **Condividi** in basso → **Aggiungi alla schermata Home**.
