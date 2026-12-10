/* BOA City — living map: the player's BOA walks the streets (A* on a walk grid)
   and pedestrians wander around. Works on the SVG produced by BOARender.cityMap. */
(function (global) {
  'use strict';
  const R = global.BOARender;
  const CELL = 8, GW = Math.ceil(1000 / CELL) + 1, GH = Math.ceil(620 / CELL) + 1;
  const NS = 'http://www.w3.org/2000/svg';

  function mount(svg, city, opts) {
    opts = opts || {};
    const L = R.layout(city);
    const walk = new Uint8Array(GW * GH);
    const roadCells = [];
    for (let gy = 0; gy < GH; gy++) for (let gx = 0; gx < GW; gx++) {
      const x = gx * CELL, y = gy * CELL;
      if (L.walkable(x, y)) {
        walk[gy * GW + gx] = 1;
        if (!L.clears.some(c => x >= c.x && x <= c.x + c.w && y >= c.y && y <= c.y + c.h)) roadCells.push(gy * GW + gx);
      }
    }
    const objs = svg.querySelector('.objs');
    const statics = [...objs.children];
    const depths = statics.map(e => +e.dataset.d);
    const fx = svg.querySelector('.ground-fx');

    // ---------- pathfinding ----------
    function nearest(x, y) {
      let gx = Math.max(0, Math.min(GW - 1, Math.round(x / CELL))), gy = Math.max(0, Math.min(GH - 1, Math.round(y / CELL)));
      if (walk[gy * GW + gx]) return gy * GW + gx;
      for (let r = 1; r < 40; r++) {
        let best = -1, bd = 1e9;
        for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
          if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
          const nx = gx + dx, ny = gy + dy;
          if (nx < 0 || ny < 0 || nx >= GW || ny >= GH || !walk[ny * GW + nx]) continue;
          const d = dx * dx + dy * dy; if (d < bd) { bd = d; best = ny * GW + nx; }
        }
        if (best >= 0) return best;
      }
      return -1;
    }
    function astar(s, g) {
      if (s < 0 || g < 0) return null;
      const gScore = new Float32Array(GW * GH).fill(Infinity), came = new Int32Array(GW * GH).fill(-1);
      const heap = [], gx = g % GW, gy = (g / GW) | 0;
      const h = i => Math.abs(i % GW - gx) + Math.abs(((i / GW) | 0) - gy);
      const push = (i, f) => { heap.push([f, i]); let k = heap.length - 1; while (k > 0) { const p = (k - 1) >> 1; if (heap[p][0] <= heap[k][0]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; } };
      const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let k = 0; for (;;) { const l = 2 * k + 1, r = l + 1; let m = k; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; k = m; } } return top; };
      gScore[s] = 0; push(s, h(s));
      while (heap.length) {
        const [, c] = pop();
        if (c === g) break;
        const cx = c % GW, cy = (c / GW) | 0;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = cx + dx, ny = cy + dy; if (nx < 0 || ny < 0 || nx >= GW || ny >= GH) continue;
          const n = ny * GW + nx; if (!walk[n]) continue;
          // small turn penalty keeps routes in straight street lines
          const turn = came[c] >= 0 && (c - came[c]) !== (n - c) ? 0.4 : 0;
          const ng = gScore[c] + 1 + turn;
          if (ng < gScore[n]) { gScore[n] = ng; came[n] = c; push(n, ng + h(n)); }
        }
      }
      if (came[g] < 0 && s !== g) return null;
      const cells = []; for (let c = g; c >= 0; c = came[c]) { cells.push(c); if (c === s) break; }
      cells.reverse();
      // keep only corners
      const pts = [];
      cells.forEach((c, i) => {
        const prev = cells[i - 1], next = cells[i + 1];
        if (prev == null || next == null || (c - prev) !== (next - c)) pts.push({ x: (c % GW) * CELL, y: ((c / GW) | 0) * CELL });
      });
      return pts;
    }

    // ---------- entities ----------
    const ents = [];
    function spawn(look, pos, o) {
      const g = document.createElementNS(NS, 'g');
      g.innerHTML = R.walkerSvg(look, o);
      const el = g.firstElementChild;
      objs.appendChild(el);
      const e = { el, x: pos.x, y: pos.y, path: [], speed: o.speed || 60, scale: o.scale || 1, face: 1, wait: 0, npc: !!o.npc, cb: null, ref: undefined };
      ents.push(e); place(e); return e;
    }
    function place(e) {
      const p = R.iso(e.x, e.y, 0);
      e.el.setAttribute('transform', `translate(${p[0].toFixed(1)},${p[1].toFixed(1)}) scale(${e.scale})`);
      // depth sort against static buildings (binary search)
      const d = e.x + e.y; let lo = 0, hi = depths.length;
      while (lo < hi) { const m = (lo + hi) >> 1; if (depths[m] <= d) lo = m + 1; else hi = m; }
      const ref = statics[lo] || null;
      if (e.ref !== ref) { objs.insertBefore(e.el, ref); e.ref = ref; }
      e.el.querySelector('.wk-flip').setAttribute('transform', `scale(${e.face},1)`);
    }

    const start = opts.start && L.walkable(opts.start.x, opts.start.y) ? opts.start : (() => { const c = nearest(315, 432); return { x: (c % GW) * CELL, y: ((c / GW) | 0) * CELL }; })();
    const player = spawn(opts.playerLook, start, { player: true, speed: 280, scale: 1.1 });
    const npcLooks = (opts.npcLooks || []).slice(0, 6);
    const rand = () => { const c = roadCells[Math.floor(Math.random() * roadCells.length)]; return { x: (c % GW) * CELL, y: ((c / GW) | 0) * CELL }; };
    if (roadCells.length) npcLooks.forEach(l => { const e = spawn(l, rand(), { npc: true, speed: 28 + Math.random() * 18 }); e.wait = Math.random() * 2; });

    let marker = null;
    function showTarget(x, y) {
      if (!fx) return;
      fx.innerHTML = `<circle class="walk-target" cx="${x}" cy="${y}" r="9" fill="none" stroke="#ffc72c" stroke-width="3"/><circle cx="${x}" cy="${y}" r="3" fill="#ffc72c"/>`;
      marker = true;
    }
    function clearTarget() { if (fx && marker) { fx.innerHTML = ''; marker = null; } }

    function walkTo(e, x, y, cb) {
      const pts = astar(nearest(e.x, e.y), nearest(x, y));
      if (!pts) { cb && cb(false); return false; }
      if (!e.npc) pts.push({ x, y }); // final step onto the exact spot (plazas are walkable)
      e.path = pts; e.cb = cb || null;
      return true;
    }

    // ---------- loop ----------
    let last = performance.now(), raf = 0, alive = true;
    function tick(now) {
      if (!alive) return;
      const dt = Math.min(0.25, (now - last) / 1000); last = now;
      ents.forEach(e => {
        if (!e.path.length) {
          e.el.classList.remove('walking');
          if (e.npc) { e.wait -= dt; if (e.wait <= 0) { walkTo(e, ...Object.values(rand())); e.wait = 1 + Math.random() * 3; } }
          return;
        }
        const tgt = e.path[0], dx = tgt.x - e.x, dy = tgt.y - e.y, dist = Math.hypot(dx, dy);
        const step = e.speed * dt;
        if (dist <= step) { e.x = tgt.x; e.y = tgt.y; e.path.shift(); }
        else { e.x += dx / dist * step; e.y += dy / dist * step; }
        const sdx = (dx - dy); if (Math.abs(sdx) > 0.01) e.face = sdx > 0 ? 1 : -1;
        e.el.classList.add('walking');
        place(e);
        if (!e.npc && opts.onPlayerMove) opts.onPlayerMove(R.iso(e.x, e.y, 0));
        if (!e.path.length) {
          e.el.classList.remove('walking');
          if (!e.npc) { clearTarget(); opts.onStop && opts.onStop({ x: Math.round(e.x), y: Math.round(e.y) }); }
          const cb = e.cb; e.cb = null; cb && cb(true);
        }
      });
      raf = requestAnimationFrame(tick);
    }
    raf = requestAnimationFrame(tick);

    // click on the ground → walk there
    function planPoint(evt) {
      const g = svg.querySelector('.ground'), pt = svg.createSVGPoint();
      pt.x = evt.clientX; pt.y = evt.clientY;
      return pt.matrixTransform(g.getScreenCTM().inverse());
    }
    const onClick = evt => {
      if (evt.target.closest('.pin')) return;
      const p = planPoint(evt);
      if (p.x < 0 || p.y < 0 || p.x > 1000 || p.y > 620) return;
      const c = nearest(p.x, p.y); if (c < 0) return;
      const x = (c % GW) * CELL, y = ((c / GW) | 0) * CELL;
      if (walkTo(player, x, y)) showTarget(x, y);
    };
    svg.addEventListener('click', onClick);

    return {
      walkToLocation(locId, cb) {
        const o = L.locs.find(l => l.id === locId); if (!o) return cb && cb(false);
        if (Math.hypot(player.x - o.entry.x, player.y - o.entry.y) < 6) return cb && cb(true);
        showTarget(o.entry.x, o.entry.y);
        if (!walkTo(player, o.entry.x, o.entry.y, cb)) cb && cb(false);
      },
      get walking() { return player.path.length > 0; },
      get screen() { return R.iso(player.x, player.y, 0); },
      get pos() { return { x: Math.round(player.x), y: Math.round(player.y) }; },
      destroy() { alive = false; cancelAnimationFrame(raf); svg.removeEventListener('click', onClick); }
    };
  }

  global.BOAWorld = { mount };
})(window);
