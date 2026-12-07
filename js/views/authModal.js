/* =========================================================
   Authentication Screen & Account Management Modal
   ========================================================= */

import { cloud } from '../cloud.js';
import { store } from '../store.js';
import { escHtml, openModal, showToast } from '../utils.js';

/** Full-screen login / signup gate when Supabase is configured and user is not logged in */
export function renderAuthScreen(container, app) {
  let mode = 'login'; // 'login' | 'signup'

  const draw = () => {
    container.innerHTML = `
      <div style="min-height:85dvh;display:flex;flex-direction:column;justify-content:center;padding:12px 0">
        <div style="text-align:center;margin-bottom:20px">
          <div class="brand-mark" style="width:54px;height:54px;border-radius:16px;margin:0 auto 12px">
            <svg viewBox="0 0 24 24" width="30" height="30" fill="currentColor">
              <rect x="2" y="8" width="3" height="8" rx="1"/>
              <rect x="6" y="5" width="3.5" height="14" rx="1.2"/>
              <rect x="9.5" y="10.2" width="5" height="3.6" rx="0.8"/>
              <rect x="14.5" y="5" width="3.5" height="14" rx="1.2"/>
              <rect x="19" y="8" width="3" height="8" rx="1"/>
            </svg>
          </div>
          <h2 style="margin:0;font-size:24px;font-weight:900">IronLog</h2>
          <p class="small muted" style="margin:4px 0 0">Accedi per sincronizzare i tuoi allenamenti personali</p>
        </div>

        <section class="card">
          <div class="btn-row" style="margin-bottom:14px">
            <button id="auth-tab-login" class="btn btn-sm ${mode === 'login' ? 'btn-primary' : 'btn-secondary'}">Accedi</button>
            <button id="auth-tab-signup" class="btn btn-sm ${mode === 'signup' ? 'btn-primary' : 'btn-secondary'}">Crea account</button>
          </div>

          <form id="auth-form">
            <div class="form-group">
              <label class="form-label" for="auth-email">Email</label>
              <input id="auth-email" class="input" type="email" autocomplete="email" required placeholder="nome@esempio.it" />
            </div>
            <div class="form-group">
              <label class="form-label" for="auth-pass">Password</label>
              <input id="auth-pass" class="input" type="password" autocomplete="${mode === 'login' ? 'current-password' : 'new-password'}" minlength="6" required placeholder="Almeno 6 caratteri" />
            </div>
            <p id="auth-err" class="xs hidden" style="color:var(--danger);font-weight:700;margin:0 0 10px"></p>
            <p id="auth-ok" class="xs hidden" style="color:var(--primary-bright);font-weight:700;margin:0 0 10px"></p>
            <button id="auth-submit" type="submit" class="btn btn-primary btn-xl btn-block">
              ${mode === 'login' ? 'Accedi al tuo account' : 'Registrati e inizia'}
            </button>
          </form>
        </section>

        <p class="xs muted" style="text-align:center;margin-top:14px">
          Ogni account ha schede, storico e progressi privati e sincronizzati automaticamente su tutti i tuoi dispositivi.
        </p>
      </div>
    `;

    container.querySelector('#auth-tab-login').addEventListener('click', () => { mode = 'login'; draw(); });
    container.querySelector('#auth-tab-signup').addEventListener('click', () => { mode = 'signup'; draw(); });

    container.querySelector('#auth-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = container.querySelector('#auth-email').value.trim();
      const pass = container.querySelector('#auth-pass').value;
      const errEl = container.querySelector('#auth-err');
      const okEl = container.querySelector('#auth-ok');
      const btn = container.querySelector('#auth-submit');

      errEl.classList.add('hidden');
      okEl.classList.add('hidden');
      btn.disabled = true;
      btn.textContent = 'Attendere...';

      try {
        if (mode === 'login') {
          await cloud.signIn(email, pass);
          await app.onUserSignedIn();
        } else {
          const res = await cloud.signUp(email, pass);
          if (res.needsEmailConfirm) {
            okEl.textContent = 'Account creato! Controlla la tua email per confermare, poi accedi.';
            okEl.classList.remove('hidden');
            btn.disabled = false;
            btn.textContent = 'Registrati e inizia';
          } else {
            await app.onUserSignedIn();
          }
        }
      } catch (err) {
        errEl.textContent = err.message || 'Errore di autenticazione.';
        errEl.classList.remove('hidden');
        btn.disabled = false;
        btn.textContent = mode === 'login' ? 'Accedi al tuo account' : 'Registrati e inizia';
      }
    });
  };

  draw();
}

/** Account & Cloud Sync Modal opened from the top header */
export function openAccountModal(app) {
  const info = cloud.getStatusInfo();

  if (!info.configured) {
    openModal({
      title: 'Account & Cloud Supabase',
      bodyHtml: `
        <div class="stack">
          <div class="card card-compact" style="border-color:rgba(245,158,11,0.4);background:rgba(245,158,11,0.08)">
            <strong class="small" style="color:#FBBF24">Modalità solo locale attiva</strong>
            <p class="xs muted" style="margin:5px 0 0">
              I tuoi dati sono salvati sul dispositivo (IndexedDB + LocalStorage). Per attivare gli account personali e la sincronizzazione online su Supabase, inserisci <code>url</code> e <code>anonKey</code> nel file <code>js/supabaseConfig.js</code>.
            </p>
          </div>
          <p class="xs muted" style="margin:0">
            Trovi la guida passo-passo completa nel file <strong>README.md</strong> e lo script SQL pronto in <strong>supabase_setup.sql</strong>.
          </p>
        </div>
      `
    });
    return;
  }

  const user = info.user;
  const statusLabels = {
    idle: 'In attesa',
    syncing: 'Sincronizzazione...',
    synced: 'Sincronizzato online',
    offline: 'Offline (salvato in locale)',
    error: 'Errore sincronizzazione'
  };

  openModal({
    title: 'Il tuo Account',
    bodyHtml: `
      <div class="stack">
        <div class="card card-compact">
          <span class="eyebrow primary">Utente connesso</span>
          <div style="font-weight:800;font-size:16px;margin-top:4px">${escHtml(user?.email || 'Utente')}</div>
          <div style="margin-top:8px;display:flex;gap:6px;flex-wrap:wrap">
            <span class="badge ${info.status === 'synced' ? 'primary' : (info.status === 'error' ? 'danger' : 'amber')}">
              ${escHtml(statusLabels[info.status] || info.status)}
            </span>
          </div>
        </div>

        <button id="acc-sync-now" class="btn btn-primary btn-block">↻ Sincronizza ora con il cloud</button>
        <button id="acc-logout" class="btn btn-danger btn-block">Esci dall'account</button>
      </div>
    `,
    onMount: ({ bodyEl, close }) => {
      bodyEl.querySelector('#acc-sync-now').addEventListener('click', async () => {
        const ok = await cloud.pushStateNow(store.state);
        showToast(ok ? 'Dati sincronizzati nel cloud!' : 'Impossibile sincronizzare (controlla la connessione).', ok ? 'success' : 'warning');
        close();
      });
      bodyEl.querySelector('#acc-logout').addEventListener('click', async () => {
        await cloud.signOut();
        showToast('Disconnesso');
        close();
        app.render();
      });
    }
  });
}
