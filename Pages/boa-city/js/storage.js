/* Content + progress adapters.
   The engine and CMS only talk to these objects. Two back ends:
   - local:     localStorage + content/boa-city.json (prototype / offline demo)
   - WordPress: when the plugin injects window.OVA_GAMES, everything goes through
                /wp-json/ova-games/v1 with the student's normal WordPress login. */
(function (global) {
  'use strict';
  const KEYS = { draft: 'boa_cms_draft', published: 'boa_cms_published', progress: 'boa_progress_v1' };
  const WP = global.OVA_GAMES || null;

  async function api(path, opts) {
    opts = opts || {};
    const res = await fetch(WP.rest + path, {
      method: opts.method || 'GET',
      credentials: 'same-origin',
      headers: Object.assign({ 'X-WP-Nonce': WP.nonce }, opts.body != null && !(opts.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}, opts.headers || {}),
      body: opts.body == null ? undefined : opts.body instanceof FormData || typeof opts.body === 'string' ? opts.body : JSON.stringify(opts.body),
      cache: 'no-store'
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      const err = new Error((data && data.message) || ('HTTP ' + res.status));
      err.status = res.status; err.code = data && data.code;
      throw err;
    }
    return data;
  }

  const ContentStore = {
    remote: !!WP,
    async load(opts) {
      opts = opts || {};
      if (WP) return api('content/' + WP.program + (opts.preview ? '?draft=1' : ''));
      if (opts.preview) {
        const d = localStorage.getItem(KEYS.draft);
        if (d) return JSON.parse(d);
      }
      const p = localStorage.getItem(KEYS.published);
      if (p && !opts.ignoreLocal) return JSON.parse(p);
      const res = await fetch((opts.base || '') + 'content/boa-city.json', { cache: 'no-store' });
      return res.json();
    },
    /* ---- CMS ---- */
    async loadDraft() {
      if (WP) return api('draft/' + WP.program);
      const d = localStorage.getItem(KEYS.draft);
      return d ? JSON.parse(d) : null;
    },
    async saveDraft(data) {
      if (WP) return api('draft/' + WP.program, { method: 'PUT', body: JSON.stringify(data) });
      localStorage.setItem(KEYS.draft, JSON.stringify(data));
    },
    async publish(data, note) {
      if (WP) return api('publish/' + WP.program + (note ? '?note=' + encodeURIComponent(note) : ''), { method: 'POST', body: JSON.stringify(data) });
      localStorage.setItem(KEYS.draft, JSON.stringify(data));
      localStorage.setItem(KEYS.published, JSON.stringify(data));
      return { version: null };
    },
    async discardDraft() {
      if (WP) return api('draft/' + WP.program, { method: 'DELETE' });
      localStorage.removeItem(KEYS.draft);
    },
    async versions() { return WP ? api('versions/' + WP.program) : []; },
    async rollback(version) { return api('rollback/' + WP.program + '/' + version, { method: 'POST' }); },
    /* images/sounds: WordPress media library in production, inline data URL in the prototype */
    async uploadMedia(file) {
      if (WP) {
        const fd = new FormData(); fd.append('file', file, file.name);
        const res = await fetch(WP.wpRest + 'media', { method: 'POST', credentials: 'same-origin', headers: { 'X-WP-Nonce': WP.nonce }, body: fd });
        const m = await res.json();
        if (!res.ok) throw new Error(m && m.message || 'Upload failed');
        return { src: m.source_url, wpId: m.id };
      }
      if (file.size > 1.5e6) { const e = new Error('too-big'); e.code = 'too-big'; throw e; }
      const src = await new Promise((ok, no) => { const rd = new FileReader(); rd.onload = () => ok(rd.result); rd.onerror = no; rd.readAsDataURL(file); });
      return { src };
    },
    /* machine translation through the plugin (DeepL); 501 when no key is configured */
    async translate(texts, from, to) {
      if (!WP) { const e = new Error('no server'); e.status = 501; throw e; }
      return api('translate', { method: 'POST', body: { texts, from, to } });
    },
        previewUrl(scenarioId) {
      const q = 'preview=1' + (scenarioId ? '&scenario=' + encodeURIComponent(scenarioId) : '');
      return WP ? WP.gameUrl + (WP.gameUrl.includes('?') ? '&' : '?') + q : '../index.html?' + q;
    }
  };

  /* Progress is keyed by programme id so BOA City, Security City, ... share one account.
     In WordPress, XP, meters, completions and badges are computed by the server;
     the client may only save cosmetic fields (look, name, position, language). */
  let saveTimer = null;
  const ProgressStore = {
    remote: !!WP,
    key(programId) { return KEYS.progress + ':' + programId; },
    async load(programId) {
      if (WP) return api('progress/' + WP.program);
      try { return JSON.parse(localStorage.getItem(this.key(programId))) || null; } catch (e) { return null; }
    },
    save(programId, state) {
      if (!WP) { localStorage.setItem(this.key(programId), JSON.stringify(state)); return; }
      clearTimeout(saveTimer);
      const body = { lang: state.lang, look: state.look, playerName: state.playerName, pos: state.pos, started: state.started, tutorial: !!state.tutorial, tips: state.tips || [] };
      saveTimer = setTimeout(() => { api('progress/' + WP.program, { method: 'PUT', body }).catch(e => console.warn('progress save failed', e)); }, 800);
    },
    /* scenario finished: the server replays the choices and returns the official result */
    async complete(programId, payload) {
      if (!WP) return null;
      return api('complete/' + WP.program, { method: 'POST', body: payload });
    },
    async reset(programId) {
      if (WP) return api('progress/' + WP.program, { method: 'DELETE' });
      localStorage.removeItem(this.key(programId));
    }
  };

  global.BOAStorage = { ContentStore, ProgressStore, KEYS, wp: WP };
})(window);
