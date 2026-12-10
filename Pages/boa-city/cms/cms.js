/* BOA City CMS — edits the programme JSON the game engine plays.
   Prototype persistence: draft + published copies in localStorage, plus JSON export.
   Production: the same save()/publish() calls go to the WordPress REST API (see README). */
(function () {
  'use strict';
  const R = window.BOARender, S = window.BOAStorage;
  const $ = id => document.getElementById(id);
  const LANGS = ['nl', 'en'];
  const NODE_TYPES = ['narration', 'dialogue', 'choice', 'investigate', 'end'];
  const SCENES = ['market', 'park', 'residential', 'station', 'street'];
  const KINDS = ['urban', 'residential', 'park', 'industrial'];
  const MOODS = ['neutral', 'happy', 'angry', 'worried', 'surprised'];
  /* stored values stay English ids; these are the labels the editor shows */
  const ENUM = {
    narration: ['Vertelling', 'Narration'], dialogue: ['Dialoog', 'Dialogue'], choice: ['Keuze', 'Choice'], investigate: ['Onderzoek', 'Investigation'], end: ['Einde', 'Ending'],
    neutral: ['Neutraal', 'Neutral'], happy: ['Blij', 'Happy'], angry: ['Boos', 'Angry'], worried: ['Bezorgd', 'Worried'], surprised: ['Verrast', 'Surprised'],
    good: ['Goed', 'Good'], mixed: ['Gemengd', 'Mixed'], bad: ['Fout', 'Bad'],
    market: ['Markt', 'Market'], park: ['Park', 'Park'], residential: ['Woonwijk', 'Residential'], station: ['Station', 'Station'], street: ['Straat', 'Street'],
    urban: ['Stedelijk', 'Urban'], industrial: ['Industrie', 'Industrial'],
    short: ['Kort', 'Short'], long: ['Lang', 'Long'], bun: ['Staart', 'Ponytail'], curly: ['Krullen', 'Curly'], bald: ['Kaal', 'Bald'], cap: ['Pet', 'Cap'],
    apron: ['Schort', 'Apron'], hoodie: ['Hoodie', 'Hoodie'], vest: ['Hesje', 'Vest'], live: ['Live', 'Live']
  };
  const E = v => (ENUM[v] ? ENUM[v][uiLang === 'en' ? 1 : 0] : v);
  const opts = list => list.map(v => (Array.isArray(v) ? v : [v, E(v)]));

  let D = null;                     // draft content
  let view = 'scenarios';
  const sel = { scenario: null, location: null, character: null };
  let saveTimer = null;

  // ---------- interface language ----------
  // saved choice → WordPress user language → browser language; English when unsure
  const detectLang = () => ((S.wp && S.wp.lang) || navigator.language || 'en').toLowerCase().startsWith('nl') ? 'nl' : 'en';
  let uiLang = ['nl', 'en'].includes(localStorage.getItem('boa_cms_lang')) ? localStorage.getItem('boa_cms_lang') : detectLang();
  const EN = window.BOA_CMS_EN || {};
  function L(str, vars) {
    let out = (uiLang === 'en' && EN[str]) || str;
    if (vars) Object.keys(vars).forEach(k => { out = out.split('{' + k + '}').join(vars[k]); });
    return out;
  }
  // content preview (names in lists, dropdowns) follows the interface language
  const t = v => (v == null ? '' : typeof v === 'string' ? v : (v[uiLang] || v.nl || v.en || ''));
  const clone = o => JSON.parse(JSON.stringify(o));
  const slug = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'item';
  const uniqueId = (base, taken) => { let id = slug(base), i = 2; while (taken.includes(id)) id = slug(base) + '-' + i++; return id; };
  const city = () => D.cities[0];

  // ---------- tiny DOM helper ----------
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    Object.entries(attrs || {}).forEach(([k, v]) => {
      if (v == null || v === false) return;
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'html') el.innerHTML = v;
      else if (k === 'class') el.className = v;
      else el.setAttribute(k, v === true ? '' : (k === 'placeholder' || k === 'title') ? L(v) : v);
    });
    kids.flat().forEach(k => { if (k != null && k !== false) el.append(k.nodeType ? k : document.createTextNode(typeof k === 'string' ? L(k) : k)); });
    return el;
  }

  // ---------- persistence ----------
  let refreshChecks = null; // set by the open scenario editor: re-runs its check list while you type
  function dirty(rerender) {
    if (!rerender && refreshChecks) refreshChecks();
    $('status').textContent = L('● Wijzigingen opslaan…');
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      S.ContentStore.saveDraft(D)
        .then(() => { $('status').textContent = L('✓ Concept opgeslagen {t}', { t: new Date().toLocaleTimeString().slice(0, 5) }); })
        .catch(e => { $('status').textContent = '⚠ ' + L('Opslaan mislukt') + ': ' + e.message; });
    }, S.ContentStore.remote ? 1200 : 300);
    if (rerender) render();
  }
  // ---------- confirm dialog ----------
  function dialog(o) {
    return new Promise(res => {
      const wrap = h('div', { class: 'cms-modal' });
      const close = v => { wrap.remove(); document.removeEventListener('keydown', esc); res(v); };
      const esc = e => { if (e.key === 'Escape') close(false); };
      wrap.append(h('div', { class: 'cms-modal-card', role: 'dialog' }, h('h3', {}, o.title), o.body,
        h('div', { class: 'toolbar', style: 'justify-content:flex-end;margin:16px 0 0' },
          h('button', { class: 'btn', onclick: () => close(false) }, 'Annuleren'),
          h('button', { class: 'btn ' + (o.danger ? 'danger-solid' : 'primary'), onclick: () => close(true) }, o.ok))));
      wrap.addEventListener('click', e => { if (e.target === wrap) close(false); });
      document.addEventListener('keydown', esc);
      document.body.append(wrap);
      wrap.querySelector('.cms-modal-card .btn:last-child').focus();
    });
  }

  // ---------- delete with safety checks ----------
  function charUsage(id) {
    const out = [];
    D.scenarios.forEach(s => {
      let n = s.npc === id ? 1 : 0;
      Object.values(s.nodes || {}).forEach(nd => {
        if (nd.speaker === id) n++;
        if (nd.npc === id) n++;
        (nd.items || []).forEach(it => { if (it.speaker === id) n++; });
      });
      if (n) out.push({ s, n });
    });
    return out;
  }
  async function deleteCharacter(c) {
    const used = charUsage(c.id), others = D.characters.filter(x => x !== c);
    const body = h('div', {}, h('p', {}, L('Weet je zeker dat je "{n}" wilt verwijderen?', { n: t(c.name) })));
    let repl = others[0] ? others[0].id : '';
    if (used.length) {
      if (!others.length) { alert(L('Dit is het enige personage en het wordt nog gebruikt. Maak eerst een ander personage aan.')); return; }
      const pick = h('select', {}, others.map(o => h('option', { value: o.id }, t(o.name))));
      pick.onchange = () => { repl = pick.value; };
      body.append(
        h('div', { class: 'warn-box' }, L('Dit personage wordt gebruikt in {k} scenario(s):', { k: used.length }),
          h('ul', {}, used.map(u => h('li', {}, `${t(u.s.title)} (${u.n}×)`)))),
        h('div', { class: 'f' }, h('label', {}, 'Vervang in deze scenario\'s door'), pick));
    }
    if (!await dialog({ title: L('Personage verwijderen'), body, ok: '🗑 Verwijder', danger: true })) return;
    D.scenarios.forEach(s => {
      if (s.npc === c.id) s.npc = repl;
      Object.values(s.nodes || {}).forEach(nd => {
        if (nd.speaker === c.id) nd.speaker = repl;
        if (nd.npc === c.id) nd.npc = repl;
        (nd.items || []).forEach(it => { if (it.speaker === c.id) it.speaker = repl; });
      });
    });
    D.characters = others;
    sel.character = others[0] ? others[0].id : null;
    dirty(true);
    toast(L('"{n}" verwijderd', { n: t(c.name) }));
  }
  async function deleteScenario(s) {
    const badges = (D.badges || []).filter(b => b.condition && ['complete', 'perfect'].includes(b.condition.type) && b.condition.value === s.id);
    const body = h('div', {}, h('p', {}, L('Weet je zeker dat je "{n}" wilt verwijderen?', { n: t(s.title) })));
    if (s.status === 'published') body.append(h('div', { class: 'warn-box' }, 'Dit scenario is live. Na publiceren zien studenten het niet meer. Hun verdiende XP en resultaten blijven bewaard.'));
    let dropBadges = true;
    if (badges.length) {
      const cb = h('input', { type: 'checkbox' }); cb.checked = true; cb.onchange = () => { dropBadges = cb.checked; };
      body.append(h('label', { class: 'chk' }, cb, ' ' + L('Ook de badge(s) verwijderen die van dit scenario afhangen: {b}', { b: badges.map(b => t(b.label)).join(', ') })));
    }
    body.append(h('p', { class: 'muted', style: 'font-size:12px' }, 'Tip: tot je publiceert kun je dit terugdraaien met "Concept terugzetten". In WordPress blijven oude versies bewaard.'));
    if (!await dialog({ title: L('Scenario verwijderen'), body, ok: '🗑 Verwijder', danger: true })) return;
    D.scenarios = D.scenarios.filter(x => x !== s);
    if (badges.length && dropBadges) D.badges = D.badges.filter(b => !badges.includes(b));
    sel.scenario = D.scenarios[0] ? D.scenarios[0].id : null;
    dirty(true);
    toast(L('"{n}" verwijderd', { n: t(s.title) }));
  }

  // ---------- automatic translation (NL ⇄ EN) ----------
  /* WordPress: the plugin translates via DeepL when a key is set.
     Otherwise the browser's built-in, on-device translator (Chrome 138+). */
  const isBi = v => v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length && Object.keys(v).every(k => k === 'nl' || k === 'en');
  function missingTranslations(root) {
    const out = [];
    const walk = o => {
      if (!o || typeof o !== 'object') return;
      if (isBi(o)) {
        const a = (o.nl || '').trim(), b = (o.en || '').trim();
        if (a && !b) out.push({ o, from: 'nl', to: 'en' }); else if (b && !a) out.push({ o, from: 'en', to: 'nl' });
        return;
      }
      Object.values(o).forEach(walk);
    };
    walk(root);
    return out;
  }
  const translators = {};
  const noTranslator = () => { const e = new Error(L('Automatisch vertalen is hier niet beschikbaar. Gebruik Chrome 138 of nieuwer (ingebouwde vertaler), of stel in WordPress een DeepL-sleutel in onder Serious Games → Programma\'s.')); e.code = 'no-translator'; return e; };
  async function translateTexts(texts, from, to) {
    if (S.wp) {
      try { const r = await S.ContentStore.translate(texts, from, to); if (r && Array.isArray(r.texts)) return r.texts; }
      catch (e) { if (e.status !== 501) throw e; }
    }
    if ('Translator' in self) {
      const key = from + '>' + to;
      if (!translators[key]) {
        // some browsers expose the API but never answer: give up after a while
        const within = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(noTranslator()), ms))]);
        const av = await within(self.Translator.availability({ sourceLanguage: from, targetLanguage: to }), 8000);
        if (av === 'unavailable') throw noTranslator();
        if (av !== 'available') $('status').textContent = L('🌐 Vertaalmodel downloaden…');
        translators[key] = await within(self.Translator.create({ sourceLanguage: from, targetLanguage: to }), 120000);
      }
      const out = [];
      for (const tx of texts) out.push(await translators[key].translate(tx));
      return out;
    }
    throw noTranslator();
  }
  async function autoTranslate(root) {
    const todo = missingTranslations(root);
    if (!todo.length) { toast('✓ Alles is al vertaald'); return; }
    $('status').textContent = L('🌐 {n} teksten vertalen…', { n: todo.length });
    let done = 0;
    try {
      for (const [from, to] of [['nl', 'en'], ['en', 'nl']]) {
        const items = todo.filter(x => x.from === from);
        for (let i = 0; i < items.length; i += 40) {
          const chunk = items.slice(i, i + 40);
          const res = await translateTexts(chunk.map(x => x.o[from]), from, to);
          chunk.forEach((x, j) => { if (res[j]) { x.o[to] = res[j]; done++; } });
        }
      }
      dirty(true);
      toast(L('🌐 {n} teksten automatisch vertaald. Lees ze nog even na.', { n: done }));
    } catch (e) {
      if (done) dirty(true);
      $('status').textContent = '';
      alert(e.message);
    }
  }

  function toast(msg) { const el = $('toast'); el.textContent = L(msg); el.hidden = false; clearTimeout(el._t); el._t = setTimeout(() => { el.hidden = true; }, 2400); }

  // ---------- generic fields ----------
  function field(label, obj, key, opts) {
    opts = opts || {};
    const wrap = h('div', { class: 'f' }, label ? h('label', {}, label) : null);
    if (opts.bi) {
      if (!obj[key] || typeof obj[key] === 'string') obj[key] = { nl: obj[key] || '', en: '' };
      const grid = h('div', { class: 'bi' });
      LANGS.forEach(l => {
        const box = h('div', { class: 'lang' + (obj[key][l] ? '' : ' empty'), 'data-lang': l.toUpperCase() });
        const inp = h(opts.multi ? 'textarea' : 'input', { rows: opts.multi ? 2 : null });
        inp.value = obj[key][l] || '';
        inp.addEventListener('input', () => { obj[key][l] = inp.value; box.classList.toggle('empty', !inp.value); dirty(); opts.onChange && opts.onChange(); });
        const other = l === 'nl' ? 'en' : 'nl';
        const tb = h('button', { type: 'button', class: 'tr-btn', title: L('Automatisch vertalen vanuit het {o}', { o: other === 'nl' ? L('Nederlands') : L('Engels') }) }, '🌐');
        tb.onclick = async () => {
          const src = (obj[key][other] || '').trim();
          if (!src) { toast(L('Vul eerst de andere taal in')); return; }
          tb.disabled = true;
          try { const [res] = await translateTexts([src], other, l); obj[key][l] = res; inp.value = res; box.classList.remove('empty'); dirty(); opts.onChange && opts.onChange(); }
          catch (e) { alert(e.message); }
          tb.disabled = false;
        };
        box.append(inp, tb); grid.append(box);
      });
      wrap.append(grid);
      return wrap;
    }
    let inp;
    if (opts.options) {
      inp = h('select', {}, opts.options.map(o => {
        const [v, lbl] = Array.isArray(o) ? o : [o, o];
        return h('option', { value: v, selected: String(obj[key] ?? '') === String(v) }, lbl);
      }));
    } else if (opts.type === 'checkbox') {
      inp = h('input', { type: 'checkbox' }); inp.checked = !!obj[key];
    } else {
      inp = h(opts.multi ? 'textarea' : 'input', { type: opts.type || 'text', min: opts.min, max: opts.max, placeholder: opts.placeholder });
      inp.value = obj[key] ?? '';
    }
    const ev = opts.options || opts.type === 'checkbox' || opts.type === 'color' ? 'change' : 'input';
    inp.addEventListener(ev, () => {
      let v = opts.type === 'checkbox' ? inp.checked : inp.value;
      if (opts.type === 'number') v = v === '' ? 0 : Number(v);
      if (v === '' && opts.deleteEmpty) delete obj[key]; else obj[key] = v;
      dirty(opts.rerender);
      opts.onChange && opts.onChange(v);
    });
    if (opts.type === 'color') inp.addEventListener('input', () => { obj[key] = inp.value; opts.onChange && opts.onChange(); dirty(); });
    wrap.append(inp);
    return wrap;
  }
  const row = (...kids) => h('div', { class: 'row' }, kids);

  // ---------- views ----------
  function render() {
    document.querySelectorAll('#nav [data-view]').forEach(b => b.classList.toggle('active', b.dataset.view === view));
    const main = $('main');
    const y = window.scrollY;
    main.innerHTML = '';
    refreshChecks = null;
    ({ program: vProgram, map: vMap, characters: vCharacters, scenarios: vScenarios, badges: vBadges, media: vMedia, json: vJson })[view](main);
    window.scrollTo(0, y);
  }

  // ----- programme -----
  function vProgram(main) {
    main.append(h('h1', {}, 'Programma'), h('p', { class: 'sub' }, 'Eén engine, meerdere programma\'s (BOA City, Security City, Police City…). Alles hieronder is per programma.'));
    const c = h('div', { class: 'card' });
    c.append(row(field('Programma-ID', D.program, 'id'), h('div', { class: 'f', style: 'flex:2' }, field('Titel', D.program, 'title', { bi: true }))));
    c.append(field('Slogan', D.program, 'tagline', { bi: true }));
    main.append(c);
    main.append(h('h2', {}, 'Meters (scores die keuzes beïnvloeden)'));
    D.meters.forEach((m, i) => {
      const card = h('div', { class: 'card' });
      card.append(row(field('ID', m, 'id'), field('Icoon', m, 'icon'), field('Kleur', m, 'color', { type: 'color' }), field('Startwaarde', m, 'start', { type: 'number' }),
        h('button', { class: 'btn sm danger', onclick: () => { if (confirm(L('Meter verwijderen?'))) { D.meters.splice(i, 1); dirty(true); } } }, 'Verwijder')));
      card.append(field('Label', m, 'label', { bi: true }));
      main.append(card);
    });
    main.append(h('button', { class: 'btn', onclick: () => { D.meters.push({ id: uniqueId('meter', D.meters.map(m => m.id)), icon: '⭐', color: '#888888', start: 50, label: { nl: 'Nieuwe meter', en: 'New meter' } }); dirty(true); } }, '+ Meter toevoegen'));
  }

  // ----- map & locations -----
  function vMap(main) {
    main.append(h('h1', {}, 'Stad & locaties'), h('p', { class: 'sub' }, 'Selecteer een locatie en klik op de kaart om hem te verplaatsen. Wijken kunnen worden vergrendeld voor latere uitbreidingen.'));
    const cityCard = h('div', { class: 'card' }, row(field('Stad-ID', city(), 'id'), h('div', { class: 'f', style: 'flex:2' }, field('Naam stad', city(), 'name', { bi: true }))));
    main.append(cityCard);
    if (!sel.location && city().locations[0]) sel.location = city().locations[0].id;
    const split = h('div', { class: 'split' });
    const left = h('div');
    const list = h('div', { class: 'list' });
    city().locations.forEach(l => {
      list.append(h('div', { class: 'item' + (l.id === sel.location ? ' active' : ''), onclick: () => { sel.location = l.id; render(); } },
        h('span', { class: 'ico' }, l.icon), h('div', { class: 'meta' }, h('b', {}, t(l.name)), h('small', {}, l.district + ' · ' + scenariosAt(l.id) + ' scenario(s)'))));
    });
    left.append(h('div', { class: 'toolbar' }, h('button', { class: 'btn', onclick: addLocation }, '+ Locatie')), list);
    const right = h('div');
    const mapBox = h('div', { class: 'map-edit' });
    const drawMap = () => {
      mapBox.innerHTML = R.cityMap(city(), { t, locState: () => 'open' }) + '<div class="hint">' + L('Klik = verplaats geselecteerde locatie') + '</div>';
      const p = mapBox.querySelector(`.pin[data-loc="${sel.location}"]`); if (p) p.classList.add('sel');
      const svg = mapBox.querySelector('svg');
      svg.addEventListener('click', e => {
        const loc = city().locations.find(l => l.id === sel.location); if (!loc) return;
        const pt = svg.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY;
        const p2 = pt.matrixTransform(svg.querySelector('.ground').getScreenCTM().inverse()); // isometric → plan coords
        loc.x = Math.round(p2.x); loc.y = Math.round(p2.y);
        const d = city().districts.find(d => p2.x >= d.x && p2.x <= d.x + d.w && p2.y >= d.y && p2.y <= d.y + d.h);
        if (d) loc.district = d.id;
        dirty(true);
      });
    };
    drawMap();
    right.append(mapBox);
    const loc = city().locations.find(l => l.id === sel.location);
    if (loc) {
      const card = h('div', { class: 'card', style: 'margin-top:14px' });
      card.append(row(field('ID', loc, 'id', { onChange: v => { sel.location = v; } }), field('Icoon (emoji)', loc, 'icon', { onChange: drawMap }),
        field('Wijk', loc, 'district', { options: city().districts.map(d => [d.id, t(d.name)]) }),
        field('Achtergrond', loc, 'scene', { options: opts(SCENES) }),
        field('Eigen afbeelding', loc, 'image', { options: [['', '— geen —']].concat((D.media || []).filter(m => m.type === 'image').map(m => [m.id, m.name])), deleteEmpty: true })));
      card.append(field('Naam', loc, 'name', { bi: true, onChange: drawMap }));
      card.append(h('button', { class: 'btn sm danger', onclick: () => { if (confirm(L('Locatie verwijderen?'))) { city().locations = city().locations.filter(x => x !== loc); sel.location = null; dirty(true); } } }, 'Verwijder locatie'));
      right.append(card);
    }
    split.append(left, right);
    main.append(split);
    main.append(h('h2', {}, 'Wijken'));
    city().districts.forEach(d => {
      const card = h('div', { class: 'card' });
      card.append(row(field('ID', d, 'id'), field('Type', d, 'kind', { options: opts(KINDS), rerender: true }), field('Kleur', d, 'color', { type: 'color', rerender: true }),
        field('X', d, 'x', { type: 'number', rerender: true }), field('Y', d, 'y', { type: 'number', rerender: true }), field('Breedte', d, 'w', { type: 'number', rerender: true }), field('Hoogte', d, 'h', { type: 'number', rerender: true }),
        field('Vergrendeld', d, 'locked', { type: 'checkbox', rerender: true })));
      card.append(field('Naam', d, 'name', { bi: true }));
      main.append(card);
    });
  }
  function scenariosAt(locId) { return D.scenarios.filter(s => s.location === locId).length; }
  function addLocation() {
    const id = uniqueId('locatie', city().locations.map(l => l.id));
    city().locations.push({ id, district: city().districts[0].id, x: 500, y: 300, icon: '📍', scene: 'street', name: { nl: 'Nieuwe locatie', en: 'New location' } });
    sel.location = id; dirty(true);
  }

  // ----- characters -----
  function vCharacters(main) {
    main.append(h('h1', {}, 'Personages'), h('p', { class: 'sub' }, 'Personages worden opgebouwd uit onderdelen, dus nieuwe karakters kosten geen tekenwerk. Emoties (blij, boos…) worden per dialoogregel gekozen.'));
    if (!sel.character && D.characters[0]) sel.character = D.characters[0].id;
    const grid = h('div', { class: 'char-grid' });
    D.characters.forEach(c => grid.append(h('div', { class: 'char' + (c.id === sel.character ? ' active' : ''), onclick: () => { sel.character = c.id; render(); } },
      h('button', { class: 'del-x', title: L('Verwijder'), 'aria-label': L('Verwijder'), onclick: e => { e.stopPropagation(); deleteCharacter(c); } }, '🗑'),
      h('div', { class: 'av', html: R.avatar(c.look, 'neutral') }), h('b', {}, t(c.name)), h('div', { class: 'muted' }, t(c.role)))));
    grid.append(h('div', { class: 'char', onclick: () => {
      const id = uniqueId('personage', D.characters.map(c => c.id));
      D.characters.push({ id, name: { nl: 'Nieuw personage', en: 'New character' }, role: { nl: '', en: '' }, look: { skin: '#e8b48f', hair: 'short', hairColor: '#3b2a20', shirt: '#3a7bd5', pants: '#2d3748' } });
      sel.character = id; dirty(true);
    } }, h('div', { class: 'av', style: 'display:grid;place-items:center;font-size:48px' }, '+'), h('b', {}, 'Nieuw personage')));
    main.append(grid);
    const c = D.characters.find(x => x.id === sel.character);
    if (!c) return;
    const card = h('div', { class: 'card', style: 'margin-top:14px' });
    const moods = h('div', { class: 'moods' });
    const drawMoods = () => { moods.innerHTML = MOODS.map(m => `<div>${R.avatar(c.look, m)}<br>${R.esc(E(m))}</div>`).join(''); };
    drawMoods();
    const lk = c.look; // the look being edited (not the L() translator)
    card.append(h('div', { class: 'card-head' }, h('b', {}, t(c.name)),
      h('button', { class: 'btn sm danger', onclick: () => deleteCharacter(c) }, '🗑 Verwijder')));
    card.append(row(field('ID', c, 'id', { onChange: v => { sel.character = v; } }), h('div', { class: 'f', style: 'flex:2' }, field('Naam', c, 'name', { bi: true }))));
    card.append(field('Rol', c, 'role', { bi: true }));
    card.append(h('div', { class: 'toolbar' }, h('button', { class: 'btn sm', onclick: () => autoTranslate(c) }, '🌐 Vertaal ontbrekende tekst')));
    card.append(row(
      field('Kleding', lk, 'outfit', { options: [['', 'Burger'], ['boa', 'BOA-uniform']], onChange: drawMoods }),
      field('Huid', lk, 'skin', { type: 'color', onChange: drawMoods }),
      field('Kapsel', lk, 'hair', { options: opts(['short', 'long', 'bun', 'curly', 'bald', 'cap']), onChange: drawMoods }),
      field('Haarkleur', lk, 'hairColor', { type: 'color', onChange: drawMoods }),
      field('Shirt', lk, 'shirt', { type: 'color', onChange: drawMoods }),
      field('Broek', lk, 'pants', { type: 'color', onChange: drawMoods })));
    card.append(row(
      field('Accessoire', lk, 'accessory', { options: opts([['', '—'], 'apron', 'hoodie', 'vest']), onChange: drawMoods, deleteEmpty: true }),
      field('Accentkleur', lk, 'accent', { type: 'color', onChange: drawMoods }),
      field('Bril', lk, 'glasses', { type: 'checkbox', onChange: drawMoods }),
      field('Baard', lk, 'beard', { type: 'checkbox', onChange: drawMoods })));
    card.append(moods);
    main.append(card);
  }

  // ----- scenarios -----
  function vScenarios(main) {
    if (!sel.scenario && D.scenarios[0]) sel.scenario = D.scenarios[0].id;
    const s = D.scenarios.find(x => x.id === sel.scenario);
    main.append(h('h1', {}, "Scenario's"), h('p', { class: 'sub' }, 'Bouw vertakkende verhalen: dialogen, onderzoeksmomenten, keuzes met gevolgen en herstelroutes.'));
    const split = h('div', { class: 'split' });
    const left = h('div');
    left.append(h('div', { class: 'toolbar' },
      h('button', { class: 'btn primary', onclick: newScenario }, '+ Nieuw'),
      s && h('button', { class: 'btn', onclick: () => duplicateScenario(s) }, '⧉ Dupliceer')));
    const list = h('div', { class: 'list' });
    D.scenarios.forEach(x => {
      const l = city().locations.find(l => l.id === x.location);
      list.append(h('div', { class: 'item' + (x.id === sel.scenario ? ' active' : ''), onclick: () => { sel.scenario = x.id; render(); } },
        h('span', { class: 'ico' }, l ? l.icon : '📍'),
        h('div', { class: 'meta' }, h('b', {}, t(x.title)), h('small', {}, L('{n} knooppunten · {xp} XP', { n: Object.keys(x.nodes).length, xp: x.xp }))),
        h('span', { class: 'pill ' + x.status }, x.status === 'published' ? E('live') : 'concept'),
        h('button', { class: 'del-x', title: L('Verwijder'), 'aria-label': L('Verwijder'), onclick: e => { e.stopPropagation(); deleteScenario(x); } }, '🗑')));
    });
    left.append(list);
    const right = h('div');
    if (s) editScenario(right, s);
    split.append(left, right);
    main.append(split);
  }

  function newScenario() {
    const id = uniqueId('scenario', D.scenarios.map(s => s.id));
    D.scenarios.push({
      id, status: 'draft', location: city().locations[0].id, xp: 50, npc: D.characters[0] && D.characters[0].id,
      title: { nl: 'Nieuw scenario', en: 'New scenario' }, dispatch: { nl: '', en: '' }, objective: { nl: '', en: '' },
      start: 'n1', nodes: {
        n1: { type: 'dialogue', speaker: D.characters[0] && D.characters[0].id, mood: 'neutral', text: { nl: '', en: '' }, next: 'c1' },
        c1: { type: 'choice', prompt: { nl: 'Wat doe je?', en: 'What do you do?' }, options: [
          { text: { nl: 'Goede keuze', en: 'Good choice' }, quality: 'good', effects: {}, xp: 10, feedback: { nl: '', en: '' }, next: 'end' },
          { text: { nl: 'Slechte keuze', en: 'Bad choice' }, quality: 'bad', effects: {}, xp: 0, feedback: { nl: '', en: '' }, next: 'end' }] },
        end: { type: 'end', outcome: 'good', title: { nl: 'Afgerond', en: 'Completed' }, text: { nl: '', en: '' } }
      }
    });
    sel.scenario = id; dirty(true);
  }
  function duplicateScenario(s) {
    const c = clone(s);
    c.id = uniqueId(s.id + '-kopie', D.scenarios.map(x => x.id));
    c.status = 'draft';
    c.title = { nl: t(s.title) + ' (kopie)', en: (s.title.en || '') + ' (copy)' };
    D.scenarios.push(c); sel.scenario = c.id; dirty(true); toast('Scenario gedupliceerd');
  }

  function validate(s) {
    const issues = [];
    const ids = Object.keys(s.nodes);
    if (!s.nodes[s.start]) issues.push(['err', L('Startknooppunt "{id}" bestaat niet.', { id: s.start })]);
    const reach = new Set(), q = [s.start];
    while (q.length) {
      const id = q.shift(); if (reach.has(id) || !s.nodes[id]) continue; reach.add(id);
      nextsOf(s.nodes[id]).forEach(n => q.push(n));
    }
    ids.forEach(id => {
      const n = s.nodes[id];
      nextsOf(n).forEach(nx => { if (!s.nodes[nx]) issues.push(['err', L('"{id}" verwijst naar onbekend knooppunt "{nx}".', { id, nx: nx || L('(leeg)') })]); });
      if (!reach.has(id)) issues.push(['warn', L('"{id}" is onbereikbaar vanaf de start.', { id })]);
      if (n.type === 'choice' && (!n.options || !n.options.length)) issues.push(['err', L('Keuze "{id}" heeft geen opties.', { id })]);
      const texts = [[n.text, L('tekst')], [n.prompt, L('vraag')], [n.title, L('titel')]]
        .concat((n.options || []).map((o, i) => [o.text, L('optie {l}', { l: 'ABCD'[i] || i + 1 })]));
      texts.forEach(([tx, what]) => {
        if (!tx || typeof tx !== 'object') return;
        const nl = (tx.nl || '').trim(), en = (tx.en || '').trim();
        if (!nl && !en) issues.push(['warn', L('"{id}": {what} is nog leeg.', { id, what })]);
        else if (!nl || !en) issues.push(['warn', L('"{id}": {what} mist de {lang} vertaling.', { id, what, lang: !en ? L('Engelse') : L('Nederlandse') })]);
      });
    });
    if (!ids.some(id => s.nodes[id].type === 'end')) issues.push(['err', L('Scenario heeft geen einde.')]);
    return issues.filter((x, i, a) => a.findIndex(y => y[1] === x[1]) === i);
  }
  function nextsOf(n) {
    if (n.type === 'end') return [];
    if (n.type === 'choice') return (n.options || []).map(o => o.next);
    return [n.next];
  }

  function flowGraph(s) {
    // layered layout (BFS depth) — quick overview of branches
    const depth = {}, order = [];
    const q = [[s.start, 0]];
    while (q.length) {
      const [id, d] = q.shift();
      if (!s.nodes[id] || depth[id] != null) continue;
      depth[id] = d; order.push(id);
      nextsOf(s.nodes[id]).forEach(n => q.push([n, d + 1]));
    }
    Object.keys(s.nodes).forEach(id => { if (depth[id] == null) { depth[id] = 0; order.push(id); } });
    const cols = {};
    order.forEach(id => { (cols[depth[id]] = cols[depth[id]] || []).push(id); });
    const W = 120, H = 44, GX = 40, GY = 14, pos = {};
    Object.keys(cols).forEach(c => cols[c].forEach((id, i) => { pos[id] = { x: 10 + c * (W + GX), y: 10 + i * (H + GY) }; }));
    const maxRows = Math.max(...Object.values(cols).map(c => c.length));
    const width = 20 + Object.keys(cols).length * (W + GX), height = 20 + maxRows * (H + GY);
    const colr = { narration: '#94a0b8', dialogue: '#3a7bd5', choice: '#ffc72c', investigate: '#8e24aa', end: '#2fb36b' };
    let svg = `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg"><defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0 L10 5 L0 10Z" fill="#94a0b8"/></marker></defs>`;
    Object.keys(s.nodes).forEach(id => {
      const n = s.nodes[id];
      (n.type === 'choice' ? n.options : [{ next: n.next }]).forEach(o => {
        if (!o || !pos[o.next] || n.type === 'end') return;
        const a = pos[id], b = pos[o.next];
        const col = o.quality === 'good' ? '#2fb36b' : o.quality === 'bad' ? '#e5484d' : '#94a0b8';
        svg += `<path d="M${a.x + W} ${a.y + H / 2} C ${a.x + W + 30} ${a.y + H / 2}, ${b.x - 30} ${b.y + H / 2}, ${b.x} ${b.y + H / 2}" stroke="${col}" stroke-width="2" fill="none" marker-end="url(#ar)" opacity=".8"/>`;
      });
    });
    Object.keys(pos).forEach(id => {
      const n = s.nodes[id], p = pos[id];
      svg += `<g class="fn" data-id="${R.esc(id)}"><rect x="${p.x}" y="${p.y}" width="${W}" height="${H}" rx="10" fill="#fff" stroke="${colr[n.type] || '#999'}" stroke-width="2"/>` +
        `<rect x="${p.x}" y="${p.y}" width="6" height="${H}" rx="3" fill="${colr[n.type] || '#999'}"/>` +
        `<text x="${p.x + 14}" y="${p.y + 18}" font-size="12" font-weight="800" font-family="monospace">${R.esc(id.slice(0, 14))}${id === s.start ? ' ▶' : ''}</text>` +
        `<text x="${p.x + 14}" y="${p.y + 34}" font-size="11" fill="#6b7489" font-family="Nunito">${R.esc(E(n.type))}${n.type === 'end' ? ' · ' + R.esc(E(n.outcome)) : ''}</text></g>`;
    });
    return svg + '</svg>';
  }

  function editScenario(root, s) {
    const meta = h('div', { class: 'card' });
    meta.append(h('div', { class: 'toolbar' },
      h('button', { class: 'btn', onclick: () => preview(s.id) }, '👁 Preview dit scenario'),
      h('button', { class: 'btn', onclick: () => { s.status = s.status === 'published' ? 'draft' : 'published'; dirty(true); } }, s.status === 'published' ? '⏸ Zet op concept' : '✅ Zet live'),
      h('button', { class: 'btn', onclick: () => autoTranslate(s) }, '🌐 Vertaal ontbrekende tekst'),
      h('button', { class: 'btn danger', onclick: () => deleteScenario(s) }, '🗑 Verwijder')));
    meta.append(field('Titel', s, 'title', { bi: true }));
    meta.append(row(
      field('ID', s, 'id', { onChange: v => { sel.scenario = v; } }),
      field('Locatie', s, 'location', { options: city().locations.map(l => [l.id, l.icon + ' ' + t(l.name)]) }),
      field('Standaard personage', s, 'npc', { options: D.characters.map(c => [c.id, t(c.name)]) }),
      field('XP', s, 'xp', { type: 'number' }),
      field('Status', s, 'status', { options: [['draft', 'Concept'], ['published', 'Live']], rerender: true })));
    if (!s.requires) s.requires = {};
    meta.append(row(field('Vereiste XP om te ontgrendelen', s.requires, 'xp', { type: 'number' }), field('Startknooppunt', s, 'start', { options: Object.keys(s.nodes), rerender: true })));
    if (!s.learndash) s.learndash = {};
    meta.append(row(field('LearnDash les/onderwerp-ID (afronden bij voltooien)', s.learndash, 'step', { type: 'number' }), h('p', { class: 'muted', style: 'align-self:end;font-size:12px' }, 'Optioneel. Rondt de gekoppelde LearnDash-stap af zodra een student dit scenario voltooit.')));
    meta.append(field('Meldkamerbericht', s, 'dispatch', { bi: true, multi: true }));
    meta.append(field('Opdracht', s, 'objective', { bi: true, multi: true }));
    root.append(meta);

    // validation
    root.append(h('h2', {}, 'Controle'));
    const checks = h('ul', { class: 'issues' });
    const drawChecks = () => {
      const issues = validate(s);
      checks.replaceChildren(...(issues.length ? issues.map(([lvl, m]) => h('li', { class: lvl === 'warn' ? 'warn' : '' }, (lvl === 'warn' ? '⚠ ' : '✖ ') + m))
        : [h('li', { class: 'ok' }, L('✓ Geen problemen gevonden. Klaar om te publiceren.'))]));
    };
    drawChecks(); refreshChecks = drawChecks;
    root.append(checks);

    // flow
    root.append(h('h2', {}, 'Verhaalstructuur'));
    const flow = h('div', { class: 'flow', html: flowGraph(s) });
    flow.addEventListener('click', e => {
      const g = e.target.closest('.fn'); if (!g) return;
      const el = document.getElementById('node-' + g.dataset.id);
      if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'start' }); el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); }
    });
    root.append(flow, h('p', { class: 'muted' }, 'Groene lijnen = goede keuze, rode = foute keuze (vaak naar een herstelroute). Klik op een blok om het te bewerken.'));

    // nodes
    root.append(h('h2', {}, 'Knooppunten'));
    Object.keys(s.nodes).forEach(id => root.append(nodeCard(s, id)));
    const add = h('div', { class: 'toolbar' }, NODE_TYPES.map(tp => h('button', { class: 'btn', onclick: () => {
      const nid = uniqueId(tp.slice(0, 1) + (Object.keys(s.nodes).length + 1), Object.keys(s.nodes));
      s.nodes[nid] = blankNode(tp); dirty(true);
      setTimeout(() => { const el = document.getElementById('node-' + nid); el && el.scrollIntoView({ behavior: 'smooth' }); }, 50);
    } }, '+ ' + E(tp))));
    root.append(add);
  }

  function blankNode(tp) {
    const T = () => ({ nl: '', en: '' });
    switch (tp) {
      case 'narration': return { type: tp, text: T(), next: '' };
      case 'dialogue': return { type: tp, speaker: D.characters[0] && D.characters[0].id, mood: 'neutral', text: T(), next: '' };
      case 'choice': return { type: tp, prompt: T(), options: [blankOption()] };
      case 'investigate': return { type: tp, prompt: T(), min: 1, items: [{ id: 'clue1', icon: '🔎', x: 50, y: 60, label: T(), text: T() }], next: '' };
      default: return { type: 'end', outcome: 'good', title: T(), text: T() };
    }
  }
  function blankOption() { return { text: { nl: '', en: '' }, quality: 'neutral', effects: {}, xp: 0, feedback: { nl: '', en: '' }, next: '' }; }

  function nextSelect(s, obj, key) {
    return field('Ga naar →', obj, key, { options: [['', '— kies —']].concat(Object.keys(s.nodes).map(k => [k, k + ' (' + E(s.nodes[k].type) + ')'])), rerender: true });
  }

  function nodeCard(s, id) {
    const n = s.nodes[id];
    const card = h('div', { class: 'card node t-' + n.type, id: 'node-' + id });
    const idInput = h('input', { value: id, style: 'width:150px;font-family:monospace' });
    idInput.addEventListener('change', () => renameNode(s, id, slug(idInput.value).replace(/-/g, '_')));
    const typeSel = h('select', { style: 'width:140px' }, NODE_TYPES.map(tp => h('option', { value: tp, selected: tp === n.type }, E(tp))));
    typeSel.addEventListener('change', () => { const nn = blankNode(typeSel.value); ['text', 'next'].forEach(k => { if (n[k] && k in nn) nn[k] = n[k]; }); s.nodes[id] = nn; dirty(true); });
    card.append(h('div', { class: 'node-head' }, idInput, typeSel, id === s.start ? h('span', { class: 'start' }, L('START')) : null,
      h('div', { class: 'sp' },
        id !== s.start && h('button', { class: 'btn sm', onclick: () => { s.start = id; dirty(true); } }, 'Maak start'),
        h('button', { class: 'btn sm', onclick: () => { const nid = uniqueId(id + '_kopie', Object.keys(s.nodes)); s.nodes[nid] = clone(n); dirty(true); } }, '⧉'),
        h('button', { class: 'btn sm danger', onclick: () => { if (confirm(L('Knooppunt "{id}" verwijderen?', { id }))) { delete s.nodes[id]; dirty(true); } } }, '🗑'))));

    const chars = [['player', '🎯 Speler (BOA)']].concat(D.characters.map(c => [c.id, t(c.name)]));
    const moods = opts(MOODS);
    if (n.type === 'dialogue') {
      card.append(row(field('Spreker', n, 'speaker', { options: chars }), field('Emotie', n, 'mood', { options: moods }), nextSelect(s, n, 'next')));
      card.append(field('Tekst', n, 'text', { bi: true, multi: true }));
    } else if (n.type === 'narration') {
      card.append(row(field('Wissel personage (optioneel)', n, 'npc', { options: [['', '—']].concat(D.characters.map(c => [c.id, t(c.name)])), deleteEmpty: true }), nextSelect(s, n, 'next')));
      card.append(field('Verteltekst', n, 'text', { bi: true, multi: true }));
    } else if (n.type === 'end') {
      card.append(row(field('Uitkomst', n, 'outcome', { options: [['good', '✅ Goed'], ['mixed', '🟠 Gemengd'], ['bad', '❌ Slecht']], rerender: true })));
      card.append(field('Titel', n, 'title', { bi: true }), field('Afsluitende tekst', n, 'text', { bi: true, multi: true }));
    } else if (n.type === 'investigate') {
      card.append(row(field('Minimaal te vinden', n, 'min', { type: 'number' }), field('Vlag als alles gevonden', n, 'allFlag', { deleteEmpty: true, placeholder: 'bijv. all_clues' }), nextSelect(s, n, 'next')));
      card.append(field('Instructie', n, 'prompt', { bi: true }));
      n.items.forEach((it, i) => {
        const o = h('div', { class: 'opt' });
        o.append(h('div', { class: 'opt-h' }, L('🔎 Aanwijzing {n}', { n: i + 1 }), h('button', { class: 'btn sm danger sp', onclick: () => { n.items.splice(i, 1); dirty(true); } }, 'Verwijder')));
        o.append(row(field('ID', it, 'id'), field('Icoon', it, 'icon'), field('X %', it, 'x', { type: 'number' }), field('Y %', it, 'y', { type: 'number' }),
          field('Getuige (optioneel)', it, 'speaker', { options: [['', '—']].concat(D.characters.map(c => [c.id, t(c.name)])), deleteEmpty: true })));
        o.append(field('Label', it, 'label', { bi: true }), field('Wat ontdek je?', it, 'text', { bi: true, multi: true }));
        card.append(o);
      });
      card.append(h('button', { class: 'btn sm', onclick: () => { n.items.push({ id: 'clue' + (n.items.length + 1), icon: '🔎', x: 50, y: 60, label: { nl: '', en: '' }, text: { nl: '', en: '' } }); dirty(true); } }, '+ Aanwijzing'));
    } else if (n.type === 'choice') {
      card.append(row(h('div', { class: 'f', style: 'flex:3' }, field('Vraag aan de speler', n, 'prompt', { bi: true })),
        field('Herstelmoment', n, 'recovery', { type: 'checkbox' })));
      n.options.forEach((o, i) => {
        const box = h('div', { class: 'opt' });
        box.append(h('div', { class: 'opt-h' }, L('Optie {l}', { l: 'ABCD'[i] }), h('span', { class: 'pill ' + (o.quality || 'neutral') }, E(o.quality || 'neutral')),
          h('button', { class: 'btn sm danger sp', onclick: () => { n.options.splice(i, 1); dirty(true); } }, 'Verwijder')));
        box.append(field('Antwoord', o, 'text', { bi: true }));
        o.effects = o.effects || {};
        const fx = h('div', { class: 'fx' },
          field('Kwaliteit', o, 'quality', { options: [['good', '✅ Goed'], ['neutral', '💡 Neutraal'], ['bad', '⚠️ Fout']], rerender: true }),
          D.meters.map(m => field(m.icon + ' ' + t(m.label), o.effects, m.id, { type: 'number' })),
          field('⭐ XP', o, 'xp', { type: 'number' }),
          nextSelect(s, o, 'next'));
        box.append(fx);
        box.append(field('Terugkoppeling (leerpunt)', o, 'feedback', { bi: true, multi: true }));
        const req = { v: (o.requires || []).join(', '), f: (o.setFlags || []).join(', ') };
        box.append(row(
          field('Alleen zichtbaar als gevonden/vlag (komma-gescheiden)', req, 'v', { onChange: v => { const a = v.split(',').map(x => x.trim()).filter(Boolean); if (a.length) o.requires = a; else delete o.requires; } }),
          field('Zet vlaggen (voor badges)', req, 'f', { onChange: v => { const a = v.split(',').map(x => x.trim()).filter(Boolean); if (a.length) o.setFlags = a; else delete o.setFlags; } })));
        card.append(box);
      });
      if (n.options.length < 4) card.append(h('button', { class: 'btn sm', onclick: () => { n.options.push(blankOption()); dirty(true); } }, '+ Optie'));
    }
    return card;
  }

  function renameNode(s, from, to) {
    if (!to || to === from) return;
    if (s.nodes[to]) { toast(L('ID "{id}" bestaat al', { id: to })); render(); return; }
    const nodes = {};
    Object.keys(s.nodes).forEach(k => { nodes[k === from ? to : k] = s.nodes[k]; });
    Object.values(nodes).forEach(n => {
      if (n.next === from) n.next = to;
      (n.options || []).forEach(o => { if (o.next === from) o.next = to; });
    });
    if (s.start === from) s.start = to;
    s.nodes = nodes; dirty(true);
  }

  // ----- badges & ranks -----
  function vBadges(main) {
    main.append(h('h1', {}, 'Badges & rangen'), h('p', { class: 'sub' }, 'Badges worden automatisch toegekend op basis van voorwaarden. In productie worden ze gesynchroniseerd met het bestaande BuddyBoss/LearnDash-gamificationsysteem.'));
    const conds = [['count', 'Aantal scenario\'s afgerond'], ['complete', 'Specifiek scenario afgerond'], ['perfect', 'Scenario zonder fouten'], ['flag', 'Vlag gezet'], ['xp', 'XP bereikt']];
    D.badges.forEach((b, i) => {
      const card = h('div', { class: 'card' });
      b.condition = b.condition || { type: 'count', value: 1 };
      card.append(row(field('ID', b, 'id'), field('Icoon', b, 'icon'), field('Voorwaarde', b.condition, 'type', { options: conds }),
        field('Waarde', b.condition, 'value', { placeholder: 'getal / scenario-id / vlag' }),
        h('button', { class: 'btn sm danger', onclick: () => { D.badges.splice(i, 1); dirty(true); } }, 'Verwijder')));
      card.append(field('Naam', b, 'label', { bi: true }), field('Omschrijving', b, 'desc', { bi: true }));
      main.append(card);
    });
    main.append(h('button', { class: 'btn', onclick: () => { D.badges.push({ id: uniqueId('badge', D.badges.map(b => b.id)), icon: '🏅', condition: { type: 'count', value: 1 }, label: { nl: '', en: '' }, desc: { nl: '', en: '' } }); dirty(true); } }, '+ Badge'));
    main.append(h('h2', {}, 'Rangen'));
    D.ranks.forEach((r, i) => {
      main.append(h('div', { class: 'card' }, row(field('Vanaf XP', r, 'xp', { type: 'number' }), h('div', { class: 'f', style: 'flex:3' }, field('Rang', r, 'label', { bi: true })),
        h('button', { class: 'btn sm danger', onclick: () => { D.ranks.splice(i, 1); dirty(true); } }, 'Verwijder'))));
    });
    main.append(h('button', { class: 'btn', onclick: () => { D.ranks.push({ xp: (D.ranks[D.ranks.length - 1] || { xp: 0 }).xp + 200, label: { nl: '', en: '' } }); dirty(true); } }, '+ Rang'));
  }

  // ----- media -----
  function vMedia(main) {
    D.media = D.media || [];
    main.append(h('h1', {}, 'Media'), h('p', { class: 'sub' }, S.ContentStore.remote ? 'Upload afbeeldingen (achtergronden) en geluiden. Bestanden gaan naar de WordPress-mediabibliotheek.' : 'Upload afbeeldingen (achtergronden) en geluiden. In het prototype worden bestanden in de content opgeslagen; in productie gaan ze naar de WordPress-mediabibliotheek.'));
    const inp = h('input', { type: 'file', accept: 'image/*,audio/*', multiple: true, hidden: true });
    const drop = h('div', { class: 'drop', onclick: () => inp.click() }, '⬆ Sleep bestanden hierheen of klik om te uploaden');
    const handle = files => [...files].forEach(f => {
      S.ContentStore.uploadMedia(f).then(up => {
        D.media.push(Object.assign({ id: uniqueId(f.name.replace(/\.\w+$/, ''), D.media.map(m => m.id)), name: f.name, type: f.type.startsWith('audio') ? 'audio' : 'image' }, up));
        dirty(true);
      }).catch(e => toast(e.code === 'too-big' ? L('{f} is groter dan 1,5 MB', { f: f.name }) : L('Upload mislukt') + ': ' + e.message));
    });
    inp.addEventListener('change', () => handle(inp.files));
    drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); });
    drop.addEventListener('dragleave', () => drop.classList.remove('over'));
    drop.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('over'); handle(e.dataTransfer.files); });
    main.append(drop, inp);
    const grid = h('div', { class: 'media-grid' });
    D.media.forEach((m, i) => grid.append(h('div', { class: 'card' },
      m.type === 'image' ? h('img', { src: m.src, alt: m.name }) : h('audio', { src: m.src, controls: true }),
      h('div', { style: 'margin:6px 0;font-weight:800;font-size:12px;word-break:break-all' }, m.id),
      h('button', { class: 'btn sm danger', onclick: () => { D.media.splice(i, 1); dirty(true); } }, 'Verwijder'))));
    if (!D.media.length) grid.append(h('p', { class: 'muted' }, 'Nog geen media. Gebruik een afbeelding als achtergrond via Stad & locaties → Eigen afbeelding.'));
    main.append(grid);
  }

  // ----- raw JSON -----
  function vJson(main) {
    main.append(h('h1', {}, 'JSON'), h('p', { class: 'sub' }, 'Voor ontwikkelaars: de volledige content zoals de engine hem leest.'));
    const ta = h('textarea', { class: 'json', spellcheck: 'false' });
    ta.value = JSON.stringify(D, null, 2);
    main.append(ta, h('div', { class: 'toolbar', style: 'margin-top:10px' }, h('button', { class: 'btn primary', onclick: () => {
      try { D = JSON.parse(ta.value); dirty(); toast('JSON toegepast'); } catch (e) { alert(L('Ongeldige JSON: {m}', { m: e.message })); }
    } }, 'Toepassen')));
  }

  // ---------- top actions ----------
  async function preview(sid) {
    const w = window.open('about:blank', '_blank'); // open first, so popup blockers allow it
    clearTimeout(saveTimer);
    try { await S.ContentStore.saveDraft(D); } catch (e) { toast(L('Opslaan mislukt') + ': ' + e.message); }
    if (w) w.location = S.ContentStore.previewUrl(sid);
  }

  // static header/nav text + the language button
  function applyStatic() {
    document.documentElement.lang = uiLang;
    R.setLang(uiLang);
    document.querySelectorAll('#nav button, #nav a, .top-actions .btn:not(#btnLang)').forEach(el => {
      if (!el.dataset.nl) el.dataset.nl = el.textContent;
      el.textContent = L(el.dataset.nl);
    });
    $('btnLang').textContent = uiLang === 'nl' ? '🇬🇧 English' : '🇳🇱 Nederlands';
    $('btnTranslateAll').title = L('Vul alle ontbrekende NL/EN-teksten automatisch in');
    $('btnLang').title = uiLang === 'nl' ? 'Switch the CMS to English' : 'Zet de CMS in het Nederlands';
    if ($('demoText')) {
      $('demoText').textContent = L('Demomodus: je wijzigingen worden alleen in deze browser bewaard. Publiceren past de game aan in deze browser.');
      $('btnDemoReset').textContent = L('↺ Originele inhoud herstellen');
    }
  }

  /* without WordPress (prototype / portfolio demo) everything lives in this browser */
  function demoBar() {
    if (S.wp) return;
    const bar = h('div', { class: 'demo-bar' }, h('span', { id: 'demoText' }),
      h('button', { class: 'linkbtn', id: 'btnDemoReset', onclick: () => {
        if (!confirm(L('Alle wijzigingen in deze browser wissen en de originele inhoud terugzetten?'))) return;
        localStorage.removeItem(S.KEYS.draft); localStorage.removeItem(S.KEYS.published);
        location.reload();
      } }));
    document.querySelector('header.top').after(bar);
  }

  async function boot() {
    demoBar();
    applyStatic();
    $('btnLang').onclick = () => {
      uiLang = uiLang === 'nl' ? 'en' : 'nl';
      localStorage.setItem('boa_cms_lang', uiLang);
      applyStatic(); render();
      $('status').textContent = uiLang === 'en' ? 'Interface: English' : 'Interface: Nederlands';
    };
    const draft = await S.ContentStore.loadDraft().catch(() => null);
    D = draft || await S.ContentStore.load({ base: '../' });
    $('status').textContent = L(draft ? 'Concept geladen' : 'Gepubliceerde versie geladen');
    document.querySelectorAll('#nav [data-view]').forEach(b => { b.onclick = () => { view = b.dataset.view; window.scrollTo(0, 0); render(); }; });
    $('btnPreview').onclick = () => preview(view === 'scenarios' ? sel.scenario : null);
    $('btnTranslateAll').onclick = () => autoTranslate(D);
    $('btnPublish').onclick = () => {
      const errs = D.scenarios.filter(s => s.status === 'published').flatMap(s => validate(s).filter(i => i[0] === 'err').map(i => t(s.title) + ': ' + i[1]));
      if (errs.length && !confirm(L("Er zijn fouten in live scenario's:\n\n{e}\n\nToch publiceren?", { e: errs.join('\n') }))) return;
      clearTimeout(saveTimer);
      S.ContentStore.publish(D)
        .then(res => toast(res && res.version ? L('🚀 Versie {v} gepubliceerd — spelers zien nu de nieuwe versie', { v: res.version }) : L('🚀 Gepubliceerd — spelers zien nu de nieuwe versie')))
        .catch(e => alert(L('Publiceren mislukt') + ': ' + e.message));
    };
    $('btnExport').onclick = () => {
      const a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify(D, null, 2)], { type: 'application/json' })), download: (D.program.id || 'content') + '.json' });
      a.click();
    };
    $('btnImport').onclick = () => $('fileImport').click();
    $('fileImport').onchange = e => {
      const f = e.target.files[0]; if (!f) return;
      f.text().then(txt => { try { D = JSON.parse(txt); dirty(true); toast('Geïmporteerd'); } catch (err) { alert(L('Ongeldig bestand')); } });
    };
    $('btnRevert').onclick = async () => {
      if (!confirm(L('Concept weggooien en de gepubliceerde versie herladen?'))) return;
      clearTimeout(saveTimer);
      await S.ContentStore.discardDraft();
      D = await S.ContentStore.load({ base: '../' });
      render(); toast('Concept teruggezet');
    };
    render();
  }
  boot();
})();
