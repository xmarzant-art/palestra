/* =========================================================
   Supabase Auth & Cloud Sync Client (Zero-Dependency Fetch)
   - Email/Password Sign Up, Sign In, Token Refresh, Sign Out
   - Per-user private JSON sync via RLS-protected table
   - Offline-first queue: saves locally first, syncs when online
   ========================================================= */

import { SUPABASE_CONFIG, isSupabaseConfigured } from './supabaseConfig.js';

const LS_SESSION_KEY = 'ironlog_sb_session_v1';

class SupabaseCloudClient {
  constructor() {
    this.session = this._loadSession();
    this.syncStatus = 'idle'; // 'idle' | 'syncing' | 'synced' | 'offline' | 'error'
    this.lastSyncedAt = null;
    this.statusListeners = new Set();
    this._syncDebounce = null;
  }

  onStatusChange(fn) {
    this.statusListeners.add(fn);
    return () => this.statusListeners.delete(fn);
  }

  _setStatus(status) {
    this.syncStatus = status;
    for (const fn of this.statusListeners) {
      try { fn(this.getStatusInfo()); } catch (_) {}
    }
  }

  getStatusInfo() {
    return {
      configured: isSupabaseConfigured(),
      authenticated: this.isAuthenticated(),
      user: this.session?.user || null,
      status: this.syncStatus,
      lastSyncedAt: this.lastSyncedAt
    };
  }

  isConfigured() {
    return isSupabaseConfigured();
  }

  requiresLogin() {
    return isSupabaseConfigured() && SUPABASE_CONFIG.requireAuth !== false && !this.isAuthenticated();
  }

  isAuthenticated() {
    return Boolean(this.session && this.session.access_token && this.session.user?.id);
  }

  getUser() {
    return this.session?.user || null;
  }

  _baseUrl() {
    return SUPABASE_CONFIG.url.replace(/\/+$/, '');
  }

  _headers(withAuth = false) {
    const h = {
      apikey: SUPABASE_CONFIG.anonKey,
      'Content-Type': 'application/json'
    };
    if (withAuth && this.session?.access_token) {
      h.Authorization = `Bearer ${this.session.access_token}`;
    }
    return h;
  }

  _loadSession() {
    try {
      const raw = localStorage.getItem(LS_SESSION_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  }

  _saveSession(sess) {
    this.session = sess;
    try {
      if (sess) localStorage.setItem(LS_SESSION_KEY, JSON.stringify(sess));
      else localStorage.removeItem(LS_SESSION_KEY);
    } catch (_) {}
    this._setStatus(sess ? 'synced' : 'idle');
  }

  async _ensureFreshToken() {
    if (!this.session) return false;
    const nowSec = Math.floor(Date.now() / 1000);
    const expiresAt = this.session.expires_at || 0;
    if (expiresAt > nowSec + 60) return true;
    if (!this.session.refresh_token) return false;

    try {
      const res = await fetch(`${this._baseUrl()}/auth/v1/token?grant_type=refresh_token`, {
        method: 'POST',
        headers: this._headers(false),
        body: JSON.stringify({ refresh_token: this.session.refresh_token })
      });
      if (!res.ok) {
        this._saveSession(null);
        return false;
      }
      const data = await res.json();
      this._saveSession({
        access_token: data.access_token,
        refresh_token: data.refresh_token,
        expires_at: Math.floor(Date.now() / 1000) + (data.expires_in || 3600),
        user: data.user || this.session.user
      });
      return true;
    } catch (_) {
      this._setStatus('offline');
      return false;
    }
  }

  async signUp(email, password) {
    if (!this.isConfigured()) throw new Error('Supabase non ancora configurato.');
    const res = await fetch(`${this._baseUrl()}/auth/v1/signup`, {
      method: 'POST',
      headers: this._headers(false),
      body: JSON.stringify({ email: email.trim(), password })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.msg || data.error_description || data.message || 'Errore durante la registrazione.');
    }
    if (data.access_token && data.user) {
      this._saveSession({
        access_token: data.access_token,
        refresh_token: data.refresh_token,
        expires_at: Math.floor(Date.now() / 1000) + (data.expires_in || 3600),
        user: data.user
      });
      return { needsEmailConfirm: false, user: data.user };
    }
    return { needsEmailConfirm: true, user: data.user || null };
  }

  async signIn(email, password) {
    if (!this.isConfigured()) throw new Error('Supabase non ancora configurato.');
    const res = await fetch(`${this._baseUrl()}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: this._headers(false),
      body: JSON.stringify({ email: email.trim(), password })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error_description || data.msg || 'Email o password non validi.');
    }
    this._saveSession({
      access_token: data.access_token,
      refresh_token: data.refresh_token,
      expires_at: Math.floor(Date.now() / 1000) + (data.expires_in || 3600),
      user: data.user
    });
    return data.user;
  }

  async signOut() {
    if (this.isConfigured() && this.session?.access_token) {
      try {
        await fetch(`${this._baseUrl()}/auth/v1/logout`, {
          method: 'POST',
          headers: this._headers(true)
        });
      } catch (_) {}
    }
    this._saveSession(null);
  }

  /** Fetch user's cloud gym state */
  async pullState() {
    if (!this.isConfigured() || !this.isAuthenticated()) return null;
    if (!navigator.onLine) {
      this._setStatus('offline');
      return null;
    }
    const ok = await this._ensureFreshToken();
    if (!ok) return null;

    this._setStatus('syncing');
    try {
      const userId = encodeURIComponent(this.session.user.id);
      const res = await fetch(`${this._baseUrl()}/rest/v1/user_gym_data?user_id=eq.${userId}&select=payload,updated_at`, {
        method: 'GET',
        headers: this._headers(true)
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const rows = await res.json();
      this.lastSyncedAt = new Date().toISOString();
      this._setStatus('synced');
      if (Array.isArray(rows) && rows.length > 0 && rows[0].payload) {
        return { payload: rows[0].payload, updatedAt: rows[0].updated_at };
      }
      return null;
    } catch (err) {
      console.warn('Cloud pull failed:', err);
      this._setStatus(navigator.onLine ? 'error' : 'offline');
      return null;
    }
  }

  /** Push user's gym state to Supabase (debounced to avoid spamming during typing) */
  schedulePush(stateSnapshot) {
    if (!this.isConfigured() || !this.isAuthenticated()) return;
    if (this._syncDebounce) clearTimeout(this._syncDebounce);
    this._syncDebounce = setTimeout(() => {
      this.pushStateNow(stateSnapshot);
    }, 900);
  }

  async pushStateNow(stateSnapshot) {
    if (!this.isConfigured() || !this.isAuthenticated()) return false;
    if (!navigator.onLine) {
      this._setStatus('offline');
      return false;
    }
    const ok = await this._ensureFreshToken();
    if (!ok) return false;

    this._setStatus('syncing');
    try {
      const res = await fetch(`${this._baseUrl()}/rest/v1/user_gym_data?on_conflict=user_id`, {
        method: 'POST',
        headers: {
          ...this._headers(true),
          Prefer: 'resolution=merge-duplicates,return=minimal'
        },
        body: JSON.stringify({
          user_id: this.session.user.id,
          payload: stateSnapshot,
          updated_at: new Date().toISOString()
        })
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      this.lastSyncedAt = new Date().toISOString();
      this._setStatus('synced');
      return true;
    } catch (err) {
      console.warn('Cloud push failed:', err);
      this._setStatus(navigator.onLine ? 'error' : 'offline');
      return false;
    }
  }
}

export const cloud = new SupabaseCloudClient();
