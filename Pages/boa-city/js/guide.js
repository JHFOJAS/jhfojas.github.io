/* BOA City — on-screen guide (the dispatcher who coaches the student).
   A small presenter: the engine decides WHAT to say, this file only shows it.
   guide.say({ text, title, buttons:[{label, primary, onClick}], spot: Element|[Element], mode: 'map'|'scene' })
   guide.hide()  guide.minimize()  guide.restore() */
(function (global) {
  'use strict';
  const R = global.BOARender;

  function create(opts) {
    const root = document.createElement('div');
    root.className = 'guide';
    root.hidden = true;
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-live', 'polite');
    document.getElementById('app').appendChild(root);

    let spots = [], typing = 0, minimized = false, last = null, builder = null, lastKey = null, news = false;

    const head = mood => {
      // crop the full-body avatar to the head
      const svg = R.avatar(opts.look(), mood || 'happy').replace('viewBox="0 0 200 400"', 'viewBox="46 26 108 108"');
      return `<div class="guide-head">${svg}</div>`;
    };

    function clearSpots() { spots.forEach(el => el.classList.remove('guide-spot')); spots = []; }

    /* say() takes a message or a function that builds one; the function is kept so
       refresh() can rebuild the same message in another language */
    function say(m) {
      builder = typeof m === 'function' ? m : () => m;
      const msg = builder();
      const isNew = !msg.key || msg.key !== lastKey;
      lastKey = msg.key || null;
      if (minimized && !msg.force) { last = msg; news = news || isNew; clearSpots(); renderMini(news); return; }
      news = false;
      show(msg);
    }
    function refresh() {
      if (!builder || root.hidden) return;
      const msg = Object.assign(builder(), { instant: true });
      if (minimized) { last = msg; renderMini(news); } else show(Object.assign(msg, { force: true }));
    }
    function show(msg) {
      last = msg;
      clearSpots();
      clearInterval(typing);
      minimized = false;
      root.hidden = false;
      root.className = 'guide guide-' + (msg.mode || 'map') + (msg.step ? ' has-steps' : '');
      const buttons = (msg.buttons || []).map((b, i) => `<button class="${b.primary ? 'g-btn g-primary' : 'g-btn'}" data-i="${i}">${b.label}</button>`).join('');
      root.innerHTML = `
        ${head(msg.mood)}
        <div class="guide-bubble">
          <div class="guide-top"><b>${R.esc(opts.name())}</b><span>${R.esc(opts.role())}</span>
            ${msg.step ? `<span class="guide-step">${msg.step}</span>` : ''}
            <button class="guide-min" title="${R.esc(opts.minLabel())}" aria-label="${R.esc(opts.minLabel())}">–</button></div>
          ${msg.title ? `<div class="guide-title">${msg.title}</div>` : ''}
          <p class="guide-text"></p>
          ${buttons ? `<div class="guide-actions">${buttons}</div>` : ''}
        </div>`;
      root.querySelectorAll('.g-btn').forEach(b => { b.onclick = e => { e.stopPropagation(); msg.buttons[+b.dataset.i].onClick(); }; });
      root.querySelector('.guide-min').onclick = e => { e.stopPropagation(); minimize(); };
      // typewriter
      const p = root.querySelector('.guide-text'), full = msg.text || '';
      if (msg.instant || matchMedia('(prefers-reduced-motion: reduce)').matches) p.innerHTML = full;
      else {
        const plain = full.replace(/<[^>]+>/g, ''), t0 = performance.now();
        typing = setInterval(() => {
          const i = Math.floor((performance.now() - t0) / 8); // time-based, so slow timers can't stall it
          if (i >= plain.length) { clearInterval(typing); p.innerHTML = full; } else p.textContent = plain.slice(0, i);
        }, 16);
        p.onclick = () => { clearInterval(typing); p.innerHTML = full; };
      }
      spots = [].concat(msg.spot || []).filter(Boolean);
      spots.forEach(el => el.classList.add('guide-spot'));
    }

    function renderMini(news) {
      root.hidden = false;
      root.className = 'guide guide-mini' + (news ? ' has-news' : '');
      root.innerHTML = `<button class="guide-mini-btn" title="${R.esc(opts.name())}" aria-label="${R.esc(opts.name())}">${head('neutral')}<span class="guide-dot">!</span></button>`;
      root.querySelector('button').onclick = restore;
    }
    function minimize() { clearSpots(); clearInterval(typing); minimized = true; news = false; renderMini(false); opts.onMinimize && opts.onMinimize(); }
    function restore() { minimized = false; news = false; if (builder) show(Object.assign(builder(), { instant: true, force: true })); opts.onRestore && opts.onRestore(); }
    function hide() { clearSpots(); clearInterval(typing); root.hidden = true; }

    return { say, refresh, hide, minimize, restore, get minimized() { return minimized; }, el: root };
  }

  global.BOAGuide = { create };
})(window);
