/* BOA City — game engine.
   The engine is content-agnostic: it reads a programme JSON (cities, locations,
   characters, scenarios as node graphs) and plays it. No scenario logic lives here. */
(function () {
  'use strict';
  const R = window.BOARender, S = window.BOAStorage, UI = window.BOA_UI;
  const $ = id => document.getElementById(id);
  const WP = S.wp;          // set when running inside WordPress (OVA Serious Games plugin)
  const params = new URLSearchParams(location.search);
  const PREVIEW = params.get('preview') === '1';
  // first visit: WordPress user language, else browser language; English when it isn't Dutch
  const DEFAULT_LANG = (params.get('lang') || (WP && WP.lang) || navigator.language || 'en').toLowerCase().startsWith('nl') ? 'nl' : 'en';

  let C = null;            // content
  let state = null;        // persistent progress
  let run = null;          // current scenario run
  let typing = null;
  let world = null;        // living map (walking characters)
  let cam = null, camState = null; // map camera (pan & zoom)
  let guide = null;        // on-screen coach (js/guide.js)

  // ---------- i18n ----------
  const lang = () => state.lang || DEFAULT_LANG;
  const t = v => (v == null ? '' : typeof v === 'string' ? v : (v[lang()] || v.nl || v.en || ''));
  const u = (k, vars) => {
    let s = (UI[lang()] || UI.nl)[k] || k;
    if (vars) Object.keys(vars).forEach(x => { s = s.replace('{' + x + '}', vars[x]); });
    return s;
  };

  // ---------- lookups ----------
  const city = () => C.cities[0];
  const charById = id => C.characters.find(c => c.id === id);
  const locById = id => city().locations.find(l => l.id === id);
  const visibleScenarios = () => C.scenarios.filter(s => PREVIEW || s.status === 'published');
  const scenariosAt = locId => visibleScenarios().filter(s => s.location === locId);
  const isUnlocked = s => !s.requires || !s.requires.xp || state.xp >= s.requires.xp;
  const rankFor = xp => { let r = C.ranks[0]; C.ranks.forEach(x => { if (xp >= x.xp) r = x; }); return r; };
  const nextRank = xp => C.ranks.find(x => x.xp > xp);
  // the player's own officer (chosen in the officer picker)
  const myLook = () => state.look || C.program.player.look;
  const myName = () => state.playerName || t(C.program.player.name);
  // location backdrop: uploaded image from the CMS media library, else a generated scene
  const backdrop = loc => {
    const m = loc && loc.image && (C.media || []).find(x => x.id === loc.image);
    return m ? `<img src="${m.src}" alt="" style="width:100%;height:100%;object-fit:cover">` : R.sceneBackdrop(loc && loc.scene, lang());
  };

  // ---------- state ----------
  function freshState() {
    const meters = {};
    C.meters.forEach(m => { meters[m.id] = m.start; });
    return { lang: DEFAULT_LANG, xp: 0, meters, completed: {}, flags: [], badges: [], started: false };
  }
  function save() { if (!PREVIEW) S.ProgressStore.save(C.program.id, state); }

  // ---------- boot ----------
  async function boot() {
    C = await S.ContentStore.load({ preview: PREVIEW });
    state = (!PREVIEW && await S.ProgressStore.load(C.program.id)) || freshState();
    if (!state.meters) state.meters = {};
    if (!state.lang) state.lang = DEFAULT_LANG;
    document.documentElement.lang = state.lang;
    R.setLang(state.lang);
    // keep progress valid when content changes (new meters etc.)
    C.meters.forEach(m => { if (state.meters[m.id] == null) state.meters[m.id] = m.start; });
    if (params.get('lang')) state.lang = params.get('lang');
    document.title = t(C.program.title) + (PREVIEW ? ' — ' + u('preview') : '');
    $('previewFlag').hidden = !PREVIEW;
    $('previewFlag').textContent = u('preview').toUpperCase();
    bindChrome();
    initGuide();
    const sid = params.get('scenario');
    if (PREVIEW && sid && C.scenarios.find(s => s.id === sid)) {
      startScenario(C.scenarios.find(s => s.id === sid));
    } else {
      renderLaunch();
    }
  }

  function bindChrome() {
    $('btnStart').onclick = () => { if (!state.look) return renderPicker(); state.started = true; save(); renderMap(); };
    $('btnOfficer').onclick = () => renderPicker();
    $('btnReset').onclick = () => {
      if (confirm(u('confirmReset'))) { const l = state.lang; state = freshState(); state.lang = l; Promise.resolve(S.ProgressStore.reset(C.program.id)).catch(() => {}); renderTitle(); }
    };
    document.querySelectorAll('.lang-pick [data-lang]').forEach(b => { b.onclick = () => setLang(b.dataset.lang); });
    $('btnLang').onclick = () => setLang(lang() === 'nl' ? 'en' : 'nl');
    $('btnHome').onclick = () => { if (!run) renderMap(); };
    $('btnLeave').onclick = () => { stopTyping(); run = null; renderMap(); };
    $('btnBadges').onclick = showBadges;
    $('modal').addEventListener('click', e => { if (e.target.id === 'modal' && !$('modal').dataset.lock) closeModal(); });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && !$('modal').hidden && !$('modal').dataset.lock) closeModal();
      if ((e.key === ' ' || e.key === 'Enter') && !$('scrScene').hidden && $('modal').hidden && document.activeElement.tagName !== 'BUTTON') { e.preventDefault(); advanceDialog(); }
    });
    $('dialog').addEventListener('click', e => { if (!e.target.closest('button')) advanceDialog(); });
  }

  /* switching language redraws whatever is on screen, including the guide */
  function setLang(l) {
    state.lang = l; save();
    R.setLang(l);
    document.documentElement.lang = l;
    document.title = t(C.program.title) + (PREVIEW ? ' — ' + u('preview') : '');
    $('previewFlag').textContent = u('preview').toUpperCase();
    if (!$('scrLaunch').hidden) renderLaunch();
    else if (!$('scrTitle').hidden) renderTitle();
    else if (!$('scrPicker').hidden) renderPicker(true);
    else if (!$('scrMap').hidden) renderMap();
    else if (run) {
      renderHUD();
      const loc = locById(run.s.location);
      $('sceneBg').innerHTML = backdrop(loc);
      $('sceneTitle').innerHTML = `${loc ? loc.icon : ''} ${R.esc(t(run.s.title))}`;
      $('actorLeft').innerHTML = R.avatar(myLook(), 'neutral');
      gotoNode(run.nodeId, true);
      if (guide) guide.refresh();
    } else if (!$('scrSummary').hidden && lastSum) { renderHUD(); renderSummary(lastSum); if (guide) guide.refresh(); }
    if (!$('modal').hidden && modalRedraw) modalRedraw();
  }

  function show(id) {
    ['scrLaunch', 'scrTitle', 'scrPicker', 'scrMap', 'scrScene', 'scrSummary'].forEach(s => { $(s).hidden = s !== id; });
    if (world) { world.destroy(); world = null; }
    if (cam) { cam.destroy(); cam = null; }
    $('hud').hidden = id === 'scrLaunch' || id === 'scrTitle' || id === 'scrPicker';
    if (guide) guide.hide();
  }

  // ---------- HUD ----------
  function renderHUD() {
    const r = rankFor(state.xp), n = nextRank(state.xp);
    $('rankLabel').textContent = t(r.label);
    $('xpLabel').textContent = state.xp + (n ? ' / ' + n.xp : '') + ' XP';
    const pct = n ? ((state.xp - r.xp) / (n.xp - r.xp)) * 100 : 100;
    $('xpBar').style.width = Math.max(3, pct) + '%';
    $('meters').innerHTML = C.meters.map(m => {
      const v = Math.round(state.meters[m.id]);
      return `<div class="meter" title="${R.esc(t(m.label))}: ${v}"><span class="meter-ico">${m.icon}</span>` +
        `<div class="meter-body"><span class="meter-lbl">${R.esc(t(m.label))}</span><div class="bar sm"><i style="width:${v}%;background:${m.color}"></i></div></div></div>`;
    }).join('');
    $('badgeCount').textContent = state.badges.length;
    $('btnLang').textContent = lang() === 'nl' ? 'EN' : 'NL';
    $('leaveLabel').textContent = u('leave');
    $('btnHome').title = u('leave');
    $('btnBadges').title = u('badges');
    $('btnLang').title = lang() === 'nl' ? 'Switch to English' : 'Naar het Nederlands';
  }

  // ---------- title ----------
  /* launch screen: open the game here, or the CMS in a new window.
     In WordPress only game editors get this choice; students go straight to the title. */
  function renderLaunch() {
    const cmsUrl = WP ? (WP.canEdit ? WP.cmsUrl : null) : 'cms/';
    if (!cmsUrl) return renderTitle();
    show('scrLaunch');
    if (!$('launchBg').innerHTML) $('launchBg').innerHTML = R.cityMap(city(), { t }).replace('xMidYMid meet', 'xMidYMid slice');
    $('launchIntro').textContent = u('launchIntro');
    $('lblEnterGame').textContent = u('enterGame');
    $('subEnterGame').textContent = u('enterGameSub');
    $('lblOpenCms').textContent = u('openCms');
    $('subOpenCms').textContent = u('openCmsSub');
    $('btnOpenCms').title = u('opensNewWindow');
    $('btnEnterGame').onclick = () => renderTitle();
    $('btnOpenCms').onclick = () => {
      const w = window.open(cmsUrl, 'boa-cms');
      if (w) w.focus(); else location.href = cmsUrl; // popup blocked: open here instead
    };
    document.querySelectorAll('#scrLaunch [data-lang]').forEach(b => b.classList.toggle('active', b.dataset.lang === lang()));
  }

  function renderTitle() {
    show('scrTitle');
    $('titleBg').innerHTML = R.cityMap(city(), { t }).replace('xMidYMid meet', 'xMidYMid slice');
    $('tagline').textContent = t(C.program.tagline);
    const cast = [myLook()].concat(C.characters.filter(c => c.look.outfit !== 'boa').slice(0, 2).map(c => c.look));
    $('titleActors').innerHTML = cast.map((l, i) => `<div class="ta ta-${i}">${R.avatar(l, i === 0 ? 'happy' : 'neutral')}</div>`).join('');
    $('btnStart').textContent = state.started ? u('continue') : u('start');
    $('btnReset').textContent = u('reset');
    $('btnReset').hidden = !state.started || (WP && !WP.canEdit);
    if (WP && WP.exitUrl && !$('btnExit')) $('btnReset').insertAdjacentHTML('afterend', `<a class="link" id="btnExit" href="${R.esc(WP.exitUrl)}"></a>`);
    if ($('btnExit')) $('btnExit').textContent = '← ' + u('backToCourse');
    $('btnOfficer').hidden = !state.look;
    $('btnOfficer').textContent = '👮 ' + u('changeOfficer');
    document.querySelectorAll('.lang-pick [data-lang]').forEach(b => b.classList.toggle('active', b.dataset.lang === lang()));
  }

  // ---------- officer picker ----------
  const SKINS = ['#f5d0b5', '#f1c8a6', '#e8b48f', '#c68e62', '#a8714f', '#7a4a30', '#5a3524'];
  const HAIRS = ['short', 'long', 'bun', 'curly', 'bald'];
  const HAIR_COLS = ['#16110e', '#3b2a20', '#5a3b24', '#8a5a2b', '#c8963e', '#e0c27a', '#a33a2a', '#9a9a9a'];
  let pickDraft = null; // unsaved picker choices (kept when the language changes)
  function renderPicker(keep) {
    show('scrPicker');
    guidePicker();
    const presets = C.program.playerPresets || [{ id: 'default', name: myName(), look: C.program.player.look }];
    if (!keep || !pickDraft) pickDraft = {
      look: Object.assign({}, state.look || presets[0].look),
      name: state.playerName || (WP && WP.user && WP.user.name) || (state.look ? myName() : t(presets[0].name)),
      presetId: state.look ? null : presets[0].id
    };
    const D = pickDraft;
    let look = D.look, name = D.name, presetId = D.presetId;
    const sync = () => { D.look = look; D.name = name; D.presetId = presetId; };
    const draw = () => {
      sync();
      $('pickerPreview').innerHTML = R.avatar(look, 'happy');
      $('pickerToken').innerHTML = `<svg viewBox="-24 -70 48 82">${R.walkerSvg(look, { player: true })}</svg>`;
      $('pickerName').value = name;
      document.querySelectorAll('#pickerPresets .preset').forEach(b => b.classList.toggle('active', b.dataset.id === presetId));
      document.querySelectorAll('[data-skin]').forEach(b => b.classList.toggle('active', b.dataset.skin === look.skin));
      document.querySelectorAll('[data-hair]').forEach(b => b.classList.toggle('active', b.dataset.hair === (look.hair || 'short')));
      document.querySelectorAll('[data-hcol]').forEach(b => b.classList.toggle('active', b.dataset.hcol === look.hairColor));
      $('pickGlasses').classList.toggle('active', !!look.glasses);
      $('pickBeard').classList.toggle('active', !!look.beard);
    };
    $('pickerTitle').textContent = u('chooseOfficer');
    $('btnPickLang').textContent = lang() === 'nl' ? '🇬🇧 English' : '🇳🇱 Nederlands';
    $('btnPickLang').onclick = () => setLang(lang() === 'nl' ? 'en' : 'nl');
    $('pickerSub').textContent = u('chooseOfficerSub');
    $('pickerPresets').innerHTML = presets.map(p => `<button class="preset" data-id="${R.esc(p.id)}" title="${R.esc(t(p.name))}">${R.avatar(p.look, 'neutral')}<span>${R.esc(t(p.name))}</span></button>`).join('');
    $('pickerCustom').innerHTML = `
      <div class="pk-row"><label>${u('skin')}</label><div class="sw">${SKINS.map(c => `<button data-skin="${c}" style="background:${c}"></button>`).join('')}</div></div>
      <div class="pk-row"><label>${u('hair')}</label><div class="chips">${HAIRS.map(h => `<button data-hair="${h}">${u('hair_' + h)}</button>`).join('')}</div></div>
      <div class="pk-row"><label>${u('hairColor')}</label><div class="sw">${HAIR_COLS.map(c => `<button data-hcol="${c}" style="background:${c}"></button>`).join('')}</div></div>
      <div class="pk-row"><label>${u('extras')}</label><div class="chips"><button id="pickGlasses">👓 ${u('glasses')}</button><button id="pickBeard">🧔 ${u('beard')}</button></div></div>
      <div class="pk-row"><label for="pickerName">${u('yourName')}</label><input id="pickerName" maxlength="20" autocomplete="off"></div>`;
    $('pickerPresets').querySelectorAll('.preset').forEach(b => { b.onclick = () => { const p = presets.find(x => x.id === b.dataset.id); look = Object.assign({}, p.look); if (!WP) name = t(p.name); presetId = p.id; draw(); }; });
    const custom = fn => b => { b.onclick = () => { fn(b); presetId = null; draw(); }; };
    document.querySelectorAll('[data-skin]').forEach(custom(b => { look.skin = b.dataset.skin; }));
    document.querySelectorAll('[data-hair]').forEach(custom(b => { look.hair = b.dataset.hair; }));
    document.querySelectorAll('[data-hcol]').forEach(custom(b => { look.hairColor = b.dataset.hcol; }));
    custom(() => { look.glasses = !look.glasses; })($('pickGlasses'));
    custom(() => { look.beard = !look.beard; })($('pickBeard'));
    draw();
    $('pickerName').oninput = e => { name = e.target.value; sync(); };
    $('btnPickBack').textContent = '← ' + u('back');
    $('btnPickBack').onclick = () => renderTitle();
    $('btnPickGo').textContent = u('startDuty') + ' →';
    $('btnPickGo').onclick = () => {
      state.look = Object.assign({ outfit: 'boa', pants: '#1b2a4a' }, look);
      state.playerName = (name || '').trim().slice(0, 20) || u('you');
      state.started = true; save(); renderMap();
    };
  }

  // ---------- guide (dispatcher who coaches the student) ----------
  const DEFAULT_GUIDE = {
    name: { nl: 'Fenna', en: 'Fenna' }, role: { nl: 'Meldkamer', en: 'Dispatch' },
    look: { outfit: 'boa', skin: '#e8b48f', hair: 'bun', hairColor: '#8a5a2b', pants: '#1b2a4a', glasses: true }
  };
  const G = () => Object.assign({}, DEFAULT_GUIDE, C.program.guide || {});
  /* guide lines: UI defaults (i18n.js g_*), overridable per programme in content: program.guide.lines */
  const gl = (key, vars) => {
    const o = G().lines && G().lines[key];
    let s = o ? t(o) : u('g_' + key);
    if (vars) Object.keys(vars).forEach(x => { s = s.split('{' + x + '}').join(vars[x]); });
    return s;
  };
  const guideOn = () => guide && !PREVIEW;
  function initGuide() {
    if (guide || PREVIEW) return;
    guide = window.BOAGuide.create({
      look: () => G().look, name: () => t(G().name), role: () => t(G().role), minLabel: () => u('g_minimize')
    });
  }
  const pinEl = locId => $('mapWrap').querySelector(`.pin[data-loc="${locId}"]`);
  const callEl = sid => $('dispatchList').querySelector(`.call[data-sid="${sid}"]`);
  const nextCall = () => visibleScenarios().find(s => isUnlocked(s) && !state.completed[s.id]);

  const TOUR = [
    { key: 'tour1', spot: () => null, mood: 'happy' },
    { key: 'tour2', spot: () => $('mapWrap') },
    { key: 'tour3', spot: () => $('dispatchList').closest('aside') || $('dispatchList') },
    { key: 'tour4', spot: () => $('meters') },
    { key: 'tour5', spot: () => [$('xpBar').closest('.rank') || $('rankLabel').parentElement.parentElement, $('btnBadges')] }
  ];
  let tourStep = 0;
  function runTour(i) {
    if (!guideOn() || $('scrMap').hidden) return;
    tourStep = i;
    if (i >= TOUR.length) { state.tutorial = true; save(); return guideOnMap(); }
    const st = TOUR[i];
    guide.say(() => ({
      force: true, key: 'tour', step: `${i + 1}/${TOUR.length}`, mood: st.mood,
      text: gl(st.key, { name: R.esc(myName()), guide: R.esc(t(G().name)) }),
      spot: st.spot(),
      buttons: [
        { label: i === TOUR.length - 1 ? gl('btnStartWork') + ' →' : gl('btnNext') + ' →', primary: true, onClick: () => runTour(i + 1) },
        ...(i < TOUR.length - 1 ? [{ label: gl('btnSkip'), onClick: () => runTour(TOUR.length) }] : [])
      ]
    }));
  }

  /* on the map: introduce the game once, then always point at the next call, step by step */
  function guideOnMap() {
    if (!guideOn() || $('scrMap').hidden || !$('modal').hidden) return;
    if (!state.tutorial) return runTour(tourStep);
    const s = nextCall(), all = visibleScenarios(), done = all.filter(x => state.completed[x.id]).length;
    const tourBtn = { label: '↺ ' + gl('btnTour'), onClick: () => { state.tutorial = false; runTour(0); } };
    if (s) {
      const loc = locById(s.location);
      guide.say(() => ({
        key: 'call:' + s.id, title: `📻 ${R.esc(t(s.title))}`,
        step: `${u('g_call')} ${done + 1}/${all.length}`,
        text: gl(done ? 'nextCall' : 'firstCall', { loc: R.esc(loc ? t(loc.name) : ''), dispatch: R.esc(t(s.dispatch)) }),
        spot: [pinEl(s.location), callEl(s.id)],
        buttons: [
          { label: '🚶 ' + gl('btnTakeMe'), primary: true, onClick: () => { guideWalking(s); goTo(s.location, () => openBriefing(s)); } },
          { label: gl('btnLater'), onClick: () => guide.minimize() },
          tourBtn
        ]
      }));
      return;
    }
    const locked = visibleScenarios().filter(x => !isUnlocked(x)).sort((a, b) => a.requires.xp - b.requires.xp)[0];
    if (locked) {
      guide.say(() => ({
        key: 'locked:' + locked.id, title: `🔒 ${R.esc(t(locked.title))}`,
        text: gl('needMoreXp', { xp: locked.requires.xp - state.xp, title: R.esc(t(locked.title)) }),
        spot: [callEl(locked.id)],
        buttons: [{ label: gl('btnOk'), primary: true, onClick: () => guide.minimize() }, tourBtn]
      }));
    } else {
      guide.say(() => ({ key: 'alldone', mood: 'happy', text: gl('allDone'), buttons: [{ label: gl('btnOk'), primary: true, onClick: () => guide.minimize() }, tourBtn] }));
    }
  }
  function guideWalking(s) {
    if (!guideOn() || guide.minimized) return;
    const loc = locById(s.location);
    guide.say(() => ({ mood: 'happy', text: gl('walking', { loc: R.esc(loc ? t(loc.name) : '') }), spot: [pinEl(s.location)] }));
  }
  function guideOnBriefing(s) {
    if (!guideOn() || guide.minimized || !state.tutorial) return;
    const go = $('btnGo');
    guide.say(() => ({ mode: 'brief', text: go ? gl('briefing') : gl('briefLocked'), spot: go ? [go] : [] }));
  }
  /* inside a scenario: short one-time tips the first time something new happens */
  function sceneTip(key) {
    if (!guideOn()) return;
    state.tips = state.tips || [];
    if (state.tips.includes(key)) return;
    state.tips.push(key); save();
    guide.say(() => ({ mode: 'scene', force: true, text: gl('tip_' + key), buttons: [{ label: gl('btnGotIt'), primary: true, onClick: () => guide.hide() }] }));
  }
  function guideOnSummary(outcome) {
    if (!guideOn()) return;
    const s = nextCall();
    guide.say(() => ({
      mode: 'summary', force: true, mood: outcome === 'good' ? 'happy' : outcome === 'bad' ? 'worried' : 'neutral',
      text: gl('sum_' + outcome) + ' ' + (s ? gl('sumNext', { title: R.esc(t(s.title)) }) : gl('sumAllDone')),
      buttons: [{ label: gl('btnGotIt'), onClick: () => guide.hide() }]
    }));
  }
  function guidePicker() {
    if (!guideOn() || state.tutorial) return;
    guide.say(() => ({ mode: 'picker', force: true, mood: 'happy', text: gl('picker', { guide: R.esc(t(G().name)) }) }));
  }

  // ---------- map ----------
  function locStatus(l) {
    const list = scenariosAt(l.id);
    if (!list.length) return 'locked';
    if (!list.some(isUnlocked)) return 'locked';
    return list.every(s => state.completed[s.id]) ? 'done' : 'open';
  }

  function renderMap() {
    show('scrMap'); renderHUD();
    $('mapWrap').innerHTML = R.cityMap(city(), { t, locState: locStatus });
    world = window.BOAWorld.mount($('mapWrap').querySelector('svg'), city(), {
      start: state.pos,
      playerLook: myLook(),
      npcLooks: C.characters.filter(c => c.look.outfit !== 'boa').map(c => c.look),
      onStop: pos => { state.pos = pos; save(); },
      onPlayerMove: p => { if (cam) cam.follow(p[0], p[1] - 20); }
    });
    // camera: start zoomed in on the officer, or where the player left it
    const svg = $('mapWrap').querySelector('svg'), me = world.screen;
    cam = window.BOACamera.mount(svg, Object.assign({ zoom: 1.6, cx: me[0], cy: me[1] - 20 }, camState ? { zoom: camState.z, cx: camState.cx, cy: camState.cy } : {}, {
      onChange: st => { camState = st; }
    }));
    $('mapWrap').insertAdjacentHTML('beforeend', `<div class="map-controls">
        <button data-cam="in" title="${u('zoomIn')}">+</button>
        <button data-cam="out" title="${u('zoomOut')}">−</button>
        <button data-cam="me" title="${u('findMe')}">🎯</button>
        <button data-cam="all" title="${u('wholeCity')}">⤢</button>
      </div><div class="map-hint">${u('panHint')}</div>`);
    $('mapWrap').querySelectorAll('[data-cam]').forEach(b => {
      b.onclick = () => {
        const a = b.dataset.cam;
        if (a === 'in') cam.zoomIn(); else if (a === 'out') cam.zoomOut(); else if (a === 'all') cam.showAll();
        else { const p = world.screen; cam.centerOn(p[0], p[1] - 20, 2); }
      };
    });
    $('mapWrap').querySelectorAll('.pin').forEach(p => {
      const open = () => goTo(p.dataset.loc, () => openLocation(locById(p.dataset.loc)));
      p.addEventListener('click', open);
      p.addEventListener('keydown', e => { if (e.key === 'Enter') open(); });
    });
    $('dispatchTitle').textContent = u('dispatch');
    const items = visibleScenarios().map(s => {
      const done = state.completed[s.id], unlocked = isUnlocked(s), loc = locById(s.location);
      const tag = done ? `<span class="tag tag-done">✓ ${u('done')}</span>` :
        !unlocked ? `<span class="tag tag-lock">🔒 ${u('needXp', { xp: s.requires.xp })}</span>` : `<span class="tag tag-new">+${s.xp} XP</span>`;
      return `<li class="call ${done ? 'is-done' : ''} ${unlocked ? '' : 'is-locked'}" data-sid="${s.id}" data-loc="${s.location}">` +
        `<div class="call-ico">${loc ? loc.icon : '📍'}</div><div class="call-body"><strong>${R.esc(t(s.title))}</strong>` +
        `<small>${R.esc(t(s.dispatch))}</small>${tag}</div></li>`;
    });
    $('dispatchList').innerHTML = items.join('') || `<li class="empty">${u('noCalls')}</li>`;
    $('dispatchList').querySelectorAll('.call').forEach(li => {
      li.onclick = () => goTo(li.dataset.loc, () => openBriefing(C.scenarios.find(s => s.id === li.dataset.sid)));
      li.onmouseenter = () => highlightPin(li.dataset.loc, true);
      li.onmouseleave = () => highlightPin(li.dataset.loc, false);
    });
    guideOnMap();
  }
  function highlightPin(loc, on) {
    const p = $('mapWrap').querySelector(`.pin[data-loc="${loc}"]`);
    if (p) p.classList.toggle('hl', on);
  }

  // the BOA walks to the location first, then the briefing opens
  function goTo(locId, then) {
    if (!world) return then();
    highlightPin(locId, true);
    world.walkToLocation(locId, ok => { highlightPin(locId, false); if (!$('scrMap').hidden) then(); });
  }

  function openLocation(l) {
    const list = scenariosAt(l.id);
    const next = list.find(s => isUnlocked(s) && !state.completed[s.id]) || list.find(isUnlocked) || list[0];
    if (next) openBriefing(next);
  }

  function openBriefing(s) {
    const loc = locById(s.location), npc = charById(s.npc);
    const unlocked = isUnlocked(s), done = state.completed[s.id];
    openModal(`
      <div class="brief">
        <div class="brief-art">${backdrop(loc)}<div class="brief-npc">${npc ? R.avatar(npc.look, 'neutral') : ''}</div></div>
        <div class="brief-body">
          <div class="eyebrow">${loc ? loc.icon + ' ' + R.esc(t(loc.name)) : ''}</div>
          <h2>${R.esc(t(s.title))}</h2>
          <p class="radio">📻 ${R.esc(t(s.dispatch))}</p>
          <h4>${u('objective')}</h4><p>${R.esc(t(s.objective))}</p>
          <div class="brief-foot">
            <span class="tag tag-new">+${s.xp} XP</span>
            ${unlocked ? `<button class="btn btn-primary" id="btnGo">${done ? u('replay') : u('startScenario')} →</button>`
              : `<span class="tag tag-lock">🔒 ${u('needXp', { xp: s.requires.xp })}</span>`}
          </div>
        </div>
      </div>`);
    if (unlocked) $('btnGo').onclick = () => { closeModal(); startScenario(s); };
    modalRedraw = () => openBriefing(s);
    guideOnBriefing(s);
  }

  // ---------- scenario runtime ----------
  function startScenario(s) {
    const loc = locById(s.location);
    run = { s, nodeId: s.start, flags: new Set(state.flags), found: new Set(), deltas: {}, xp: 0, log: [], bad: 0, npc: s.npc, path: [] };
    show('scrScene'); renderHUD();
    $('sceneBg').innerHTML = backdrop(loc);
    $('sceneTitle').innerHTML = `${loc ? loc.icon : ''} ${R.esc(t(s.title))}`;
    $('actorLeft').innerHTML = R.avatar(myLook(), 'neutral');
    setNpc(s.npc, 'neutral');
    $('actorLeft').classList.add('enter'); $('actorRight').classList.add('enter');
    setTimeout(() => gotoNode(s.start), 350);
  }

  function setNpc(id, mood) {
    const ch = charById(id);
    run.npc = id;
    $('actorRight').innerHTML = ch ? R.avatar(ch.look, mood || 'neutral') : '';
  }

  function speakerLabel(sp) {
    if (sp === 'player') return `${R.esc(myName())} <small>BOA</small>`;
    const ch = charById(sp);
    return ch ? `${t(ch.name)} <small>${R.esc(t(ch.role))}</small>` : '';
  }

  function setSpeaking(sp, mood) {
    $('actorLeft').classList.toggle('speaking', sp === 'player');
    $('actorRight').classList.toggle('speaking', !!sp && sp !== 'player');
    $('actorLeft').classList.toggle('dim', !!sp && sp !== 'player');
    $('actorRight').classList.toggle('dim', sp === 'player');
    if (sp && sp !== 'player') {
      if (sp !== run.npc || mood) setNpc(sp, mood);
    }
  }

  function gotoNode(id, rerender) {
    if (!run) return;
    const n = run.s.nodes[id];
    run.nodeId = id;
    $('choices').innerHTML = ''; $('hotspots').innerHTML = '';
    $('dialog').classList.remove('has-choices', 'is-narration');
    $('dialogNext').hidden = true;
    $('scrScene').classList.toggle('investigating', !!n && n.type === 'investigate');
    if (!n) { console.warn('Missing node', id); return finishScenario({ type: 'end', outcome: 'mixed', title: { nl: 'Einde', en: 'End' }, text: '' }); }
    if (n.npc) setNpc(n.npc, n.mood);
    if (guide && !rerender) guide.hide();
    if (!rerender) setTimeout(() => {
      if (!run || run.nodeId !== id) return;
      if (n.type === 'choice') sceneTip(n.recovery ? 'recovery' : 'choice');
      else if (n.type === 'investigate') sceneTip('investigate');
      else sceneTip('talk');
    }, 500);

    switch (n.type) {
      case 'narration':
        setSpeaking(null);
        $('dialog').classList.add('is-narration');
        $('nametag').innerHTML = '';
        typeText(t(n.text), () => { $('dialogNext').hidden = false; }, rerender);
        run.onAdvance = () => gotoNode(n.next);
        break;
      case 'dialogue':
        setSpeaking(n.speaker, n.mood);
        $('nametag').innerHTML = speakerLabel(n.speaker);
        typeText(t(n.text), () => { $('dialogNext').hidden = false; }, rerender);
        run.onAdvance = () => gotoNode(n.next);
        break;
      case 'choice':
        renderChoice(n, rerender);
        break;
      case 'investigate':
        renderInvestigate(n, rerender);
        break;
      case 'end':
        finishScenario(n);
        break;
    }
  }

  function typeText(text, done, instant) {
    stopTyping();
    const el = $('dialogText');
    if (instant) { el.textContent = text; done && done(); return; }
    let i = 0; el.textContent = '';
    typing = { text, done, timer: setInterval(() => {
      i += 2; el.textContent = text.slice(0, i);
      if (i >= text.length) finishTyping();
    }, 18) };
  }
  function finishTyping() {
    if (!typing) return;
    clearInterval(typing.timer);
    $('dialogText').textContent = typing.text;
    const d = typing.done; typing = null; d && d();
  }
  function stopTyping() { if (typing) { clearInterval(typing.timer); typing = null; } }

  function advanceDialog() {
    if (!run) return;
    if (typing) return finishTyping();
    if (!$('dialogNext').hidden && run.onAdvance) { const f = run.onAdvance; run.onAdvance = null; f(); }
  }

  function hasReq(o) { return !o.requires || o.requires.every(f => run.flags.has(f) || run.found.has(f)); }

  function renderChoice(n, instant) {
    setSpeaking(n.speaker || null);
    $('nametag').innerHTML = `🎯 ${u('you')}`;
    const isRecovery = !!n.recovery;
    $('dialog').classList.add('has-choices');
    run.onAdvance = null;
    typeText(t(n.prompt), () => {
      const opts = n.options.filter(hasReq);
      $('choices').innerHTML = opts.map((o, i) => `<button class="choice" data-i="${i}" style="animation-delay:${i * 70}ms"><span class="choice-key">${'ABCD'[i]}</span><span>${R.esc(t(o.text))}</span></button>`).join('');
      if (isRecovery) $('choices').insertAdjacentHTML('afterbegin', `<div class="recovery-tag">↺ ${u('recovery')}</div>`);
      $('choices').querySelectorAll('.choice').forEach(b => { b.onclick = () => pick(n, opts[+b.dataset.i]); });
    }, instant);
  }

  function pick(n, o) {
    $('choices').querySelectorAll('.choice').forEach(b => { b.disabled = true; });
    run.path.push({ node: run.nodeId, option: n.options.indexOf(o) }); // replayed by the server
    const fx = o.effects || {};
    Object.keys(fx).forEach(k => {
      run.deltas[k] = (run.deltas[k] || 0) + fx[k];
      state.meters[k] = Math.max(0, Math.min(100, (state.meters[k] || 50) + fx[k]));
    });
    run.xp += o.xp || 0;
    (o.setFlags || []).forEach(f => run.flags.add(f));
    if (o.quality === 'bad') run.bad++;
    run.log.push({ q: o.quality || 'neutral', fb: o.feedback });
    floatDeltas(fx, o.xp);
    renderHUD();
    // NPC reaction
    if (run.npc) setNpc(run.npc, o.quality === 'good' ? 'happy' : o.quality === 'bad' ? 'angry' : 'neutral');

    const q = o.quality || 'neutral';
    const chips = Object.keys(fx).map(k => {
      const m = C.meters.find(x => x.id === k); if (!m) return '';
      return `<span class="dchip ${fx[k] >= 0 ? 'up' : 'down'}">${m.icon} ${t(m.label)} ${fx[k] > 0 ? '+' : ''}${fx[k]}</span>`;
    }).join('') + (o.xp ? `<span class="dchip xp">⭐ +${o.xp} XP</span>` : '');
    setTimeout(() => {
      openModal(`<div class="fb fb-${q}">
        <div class="fb-icon">${q === 'good' ? '✅' : q === 'bad' ? '⚠️' : '💡'}</div>
        <h3>${u(q)}</h3>
        <p>${R.esc(t(o.feedback))}</p>
        <div class="fb-chips">${chips}</div>
        <button class="btn btn-primary" id="btnFb">${u('continueBtn')} →</button></div>`, true);
      $('btnFb').onclick = () => { closeModal(); gotoNode(o.next); };
      $('btnFb').focus();
    }, 450);
  }

  function floatDeltas(fx, xp) {
    const stack = $('deltaStack');
    const add = (txt, cls) => {
      const d = document.createElement('div'); d.className = 'fdelta ' + cls; d.textContent = txt;
      stack.appendChild(d); setTimeout(() => d.remove(), 1800);
    };
    Object.keys(fx).forEach(k => { const m = C.meters.find(x => x.id === k); if (m) add(`${m.icon} ${fx[k] > 0 ? '+' : ''}${fx[k]}`, fx[k] >= 0 ? 'up' : 'down'); });
    if (xp) add(`⭐ +${xp}`, 'xp');
  }

  function renderInvestigate(n, instant) {
    setSpeaking(null);
    $('dialog').classList.add('is-narration');
    $('nametag').innerHTML = `🔎 ${u('clues')}`;
    run.onAdvance = null;
    const update = () => {
      const got = n.items.filter(i => run.found.has(i.id)).length;
      $('choices').innerHTML = `<div class="clue-count">${u('clues')}: <b>${got}/${n.items.length}</b> ${u('found')}</div>` +
        (got >= (n.min || n.items.length) ? `<button class="btn btn-primary" id="btnInvDone">${u('continueBtn')} →</button>` : '');
      const b = $('btnInvDone');
      if (b) b.onclick = () => {
        if (n.allFlag && got === n.items.length) run.flags.add(n.allFlag);
        run.path.push({ node: run.nodeId, found: n.items.filter(i => run.found.has(i.id)).map(i => i.id) });
        gotoNode(n.next);
      };
    };
    typeText(t(n.prompt), null, instant);
    $('hotspots').innerHTML = n.items.map(i => `<button class="hotspot ${run.found.has(i.id) ? 'found' : ''}" data-id="${i.id}" style="left:${i.x}%;top:${i.y}%" title="${R.esc(t(i.label))}">` +
      `<span class="hs-ico">${i.icon}</span><span class="hs-lbl">${R.esc(t(i.label))}</span></button>`).join('');
    $('hotspots').querySelectorAll('.hotspot').forEach(h => {
      h.onclick = () => {
        const it = n.items.find(i => i.id === h.dataset.id);
        run.found.add(it.id); h.classList.add('found');
        if (it.speaker) { setNpc(it.speaker, 'neutral'); setSpeaking(it.speaker); }
        typeText(t(it.text), null);
        update();
      };
    });
    update();
  }

  // ---------- end of scenario ----------
  function finishScenario(n) {
    stopTyping();
    const s = run.s;
    const mult = { good: 1, mixed: 0.6, bad: 0.3 }[n.outcome] || 0.6;
    const prev = state.completed[s.id];
    const base = Math.round(s.xp * mult);
    // replay only awards the improvement over the previous best, so XP can't be farmed
    const prevBest = prev ? prev.xp : 0;
    const earned = Math.max(0, base + run.xp - prevBest);
    const oldRank = rankFor(state.xp);
    state.xp += earned;
    const perfect = run.bad === 0;
    state.completed[s.id] = { outcome: n.outcome, xp: Math.max(prevBest, base + run.xp), perfect: perfect || (prev && prev.perfect), at: Date.now() };
    run.flags.forEach(f => { if (!state.flags.includes(f)) state.flags.push(f); });
    const newBadges = checkBadges();
    save();
    const newRank = rankFor(state.xp);
    const stars = n.outcome === 'good' ? (perfect ? 3 : 2) : n.outcome === 'mixed' ? 1 : 0;

    lastSum = { n, s, earned, deltas: Object.assign({}, run.deltas), log: run.log.slice(), oldRank, newRank, newBadges, stars };
    show('scrSummary'); renderHUD();
    renderSummary(lastSum);
    const sc = s, path = run.path; run = null;
    if (!PREVIEW && S.ProgressStore.remote) syncResult(sc, path, earned);
    newBadges.forEach((b, i) => setTimeout(() => toast(`${b.icon} ${u('badgeEarned')} — ${t(b.label)}`), 800 + i * 600));
    setTimeout(() => { if (!$('scrSummary').hidden) guideOnSummary(n.outcome); }, 1200);
  }

  /* the debrief can be redrawn at any time (e.g. after a language switch) */
  let lastSum = null;
  function renderSummary(sm) {
    const { n, s, earned, oldRank, newRank, newBadges, stars } = sm;
    const deltas = Object.keys(sm.deltas).map(k => {
      const m = C.meters.find(x => x.id === k), v = sm.deltas[k];
      return m ? `<span class="dchip ${v >= 0 ? 'up' : 'down'}">${m.icon} ${t(m.label)} ${v > 0 ? '+' : ''}${v}</span>` : '';
    }).join('');
    const learn = sm.log.map(l => `<li class="lp lp-${l.q}">${l.q === 'good' ? '✅' : l.q === 'bad' ? '⚠️' : '💡'} ${R.esc(t(l.fb))}</li>`).join('');
    $('summaryCard').innerHTML = `
      <div class="sum-head sum-${n.outcome}">
        <div class="eyebrow">${u('summary')} · ${u('outcome_' + n.outcome)}</div>
        <div class="stars">${[0, 1, 2].map(i => `<span class="${i < stars ? 'on' : ''}" style="animation-delay:${200 + i * 200}ms">★</span>`).join('')}</div>
        <h2>${R.esc(t(n.title))}</h2>
        <p>${R.esc(t(n.text))}</p>
      </div>
      <div class="sum-body">
        <div class="sum-xp"><span>${u('xpEarned')}</span><b>+${earned}</b></div>
        <div class="fb-chips">${deltas}</div>
        ${newRank !== oldRank ? `<div class="rankup">🎉 ${u('rankUp')} <b>${R.esc(t(newRank.label))}</b></div>` : ''}
        ${newBadges.map(b => `<div class="badge-earned"><span>${b.icon}</span><div><small>${u('badgeEarned')}</small><b>${R.esc(t(b.label))}</b></div></div>`).join('')}
        <h4>${u('learn')}</h4>
        <ul class="learn">${learn}</ul>
        <div class="sum-actions">
          <button class="btn btn-ghost" id="btnReplay">↺ ${u('replay')}</button>
          <button class="btn btn-primary" id="btnToMap">${u('toMap')} →</button>
        </div>
      </div>`;
    if (sm.synced) $('summaryCard').querySelector('.sum-xp').classList.add('synced');
    $('btnToMap').onclick = () => { PREVIEW && params.get('scenario') ? startScenario(s) : renderMap(); };
    if (PREVIEW && params.get('scenario')) $('btnToMap').textContent = '↺ ' + u('preview');
    $('btnReplay').onclick = () => startScenario(s);
  }

  /* WordPress: the server replays the choices and is the source of truth for XP,
     badges and completion. Its state replaces ours; cosmetic fields stay. */
  async function syncResult(s, path, shownEarned) {
    const el = $('summaryCard').querySelector('.sum-xp');
    el && el.classList.add('syncing');
    try {
      const res = await S.ProgressStore.complete(C.program.id, { scenario: s.id, path });
      const keep = { lang: state.lang, look: state.look, playerName: state.playerName, pos: state.pos, started: state.started, tutorial: state.tutorial, tips: state.tips };
      state = Object.assign(res.state, keep);
      if (lastSum && lastSum.s === s) { lastSum.earned = res.earned; lastSum.synced = true; }
      if (el) { el.querySelector('b').textContent = '+' + res.earned; el.classList.remove('syncing'); el.classList.add('synced'); el.title = u('savedToAccount'); }
      if (res.earned !== shownEarned) console.info('XP corrected by server', shownEarned, '→', res.earned);
      renderHUD();
    } catch (e) {
      el && el.classList.remove('syncing');
      toast('⚠️ ' + u('saveFailed') + (e.message ? ' (' + e.message + ')' : ''));
    }
  }

  function checkBadges() {
    const got = [];
    const count = Object.keys(state.completed).length;
    C.badges.forEach(b => {
      if (state.badges.includes(b.id)) return;
      const c = b.condition || {};
      const ok = c.type === 'count' ? count >= c.value
        : c.type === 'flag' ? state.flags.includes(c.value)
        : c.type === 'perfect' ? !!(state.completed[c.value] && state.completed[c.value].perfect)
        : c.type === 'complete' ? !!state.completed[c.value]
        : c.type === 'xp' ? state.xp >= c.value
        : c.type === 'meter' ? (state.meters[c.meter] || 0) >= c.value : false;
      if (ok) { state.badges.push(b.id); got.push(b); }
    });
    return got;
  }

  function showBadges() {
    openModal(`<h2 class="modal-h">🏅 ${u('badges')}</h2><div class="badge-grid">` + C.badges.map(b => {
      const has = state.badges.includes(b.id);
      return `<div class="badge ${has ? 'has' : ''}"><div class="badge-ico">${has ? b.icon : '🔒'}</div><b>${R.esc(t(b.label))}</b><small>${R.esc(t(b.desc))}</small></div>`;
    }).join('') + `</div><button class="btn btn-primary" id="btnCloseB">${u('close')}</button>`);
    $('btnCloseB').onclick = closeModal;
    modalRedraw = showBadges;
  }

  // ---------- modal / toast ----------
  let modalRedraw = null; // how to redraw the open modal in another language
  function openModal(html, lock) {
    modalRedraw = null;
    $('modalCard').innerHTML = html;
    $('modal').hidden = false;
    if (lock) $('modal').dataset.lock = '1'; else delete $('modal').dataset.lock;
  }
  function closeModal() {
    $('modal').hidden = true; delete $('modal').dataset.lock; modalRedraw = null;
    // briefing closed without starting: the guide points at the next call again
    setTimeout(() => { if (!$('scrMap').hidden && $('modal').hidden && !(world && world.walking)) guideOnMap(); }, 0);
  }
  function toast(msg) {
    const d = document.createElement('div'); d.className = 'toast'; d.textContent = msg;
    $('toasts').appendChild(d); setTimeout(() => d.remove(), 3500);
  }

  boot().catch(err => {
    document.body.innerHTML = `<pre style="padding:20px">Could not load the game content / Kon de content niet laden.\n${err}\n\nRun a local server (see README).</pre>`;
  });
})();
