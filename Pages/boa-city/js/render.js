/* BOA City — shared SVG renderers (used by the game and the CMS).
   Everything visual is generated from content data, so new cities,
   locations and characters need no new code or art files. */
(function (global) {
  'use strict';

  // ---------- helpers ----------
  function rng(seed) {
    let s = 0;
    for (const c of String(seed)) s = (s * 31 + c.charCodeAt(0)) >>> 0;
    return function () {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }
  function shade(hex, amt) {
    const n = parseInt(hex.replace('#', ''), 16);
    const r = Math.max(0, Math.min(255, (n >> 16) + amt));
    const g = Math.max(0, Math.min(255, ((n >> 8) & 255) + amt));
    const b = Math.max(0, Math.min(255, (n & 255) + amt));
    return '#' + ((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1);
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  // ---------- city map (isometric 3D, "campus" style) ----------
  // Content keeps flat "plan" coordinates (0..1000 x 0..620). We project them:
  // screen = ((x - y) * A, (x + y) * B - height). The projection is affine, so all
  // flat ground art is drawn in plan space inside one transformed <g>.
  const ISO_A = 0.54, ISO_B = 0.31;
  function iso(x, y, h) { return [(x - y) * ISO_A, (x + y) * ISO_B - (h || 0)]; }
  const fmt = p => p[0].toFixed(1) + ',' + p[1].toFixed(1);
  function poly(pts, fill, extra) { return `<polygon points="${pts.map(fmt).join(' ')}" fill="${fill}" ${extra || ''}/>`; }
  function edge(col) { return `stroke="${shade(col, -70)}" stroke-width=".7" stroke-linejoin="round"`; }

  function box(x, y, w, d, h, col, o) {
    o = o || {};
    const base = o.z || 0;
    const top = [iso(x, y, base + h), iso(x + w, y, base + h), iso(x + w, y + d, base + h), iso(x, y + d, base + h)];
    const south = [iso(x, y + d, base), iso(x + w, y + d, base), iso(x + w, y + d, base + h), iso(x, y + d, base + h)];
    const east = [iso(x + w, y, base), iso(x + w, y + d, base), iso(x + w, y + d, base + h), iso(x + w, y, base + h)];
    let s = poly(south, shade(col, -6), edge(col)) + poly(east, shade(col, -34), edge(col));
    if (o.windows && h > 10) {
      for (let f = base + 6; f < base + h - 4; f += 8) {
        const a = iso(x + 3, y + d, f), b = iso(x + w - 3, y + d, f), c = iso(x + w, y + 3, f), e = iso(x + w, y + d - 3, f);
        s += `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="#4d5b66" stroke-width="2.6" stroke-dasharray="2.2 2.2" opacity=".55"/>`;
        s += `<line x1="${c[0]}" y1="${c[1]}" x2="${e[0]}" y2="${e[1]}" stroke="#36424c" stroke-width="2.6" stroke-dasharray="2.2 2.2" opacity=".55"/>`;
      }
    }
    if (o.gable) {
      const rh = o.gable, my = y + d / 2, rc = o.roof || '#b5523b';
      s += poly([iso(x, y, base + h), iso(x + w, y, base + h), iso(x + w, my, base + h + rh), iso(x, my, base + h + rh)], shade(rc, 12), edge(rc));
      s += poly([iso(x + w, y, base + h), iso(x + w, y + d, base + h), iso(x + w, my, base + h + rh)], shade(col, -28), edge(col));
      s += poly([iso(x, y + d, base + h), iso(x + w, y + d, base + h), iso(x + w, my, base + h + rh), iso(x, my, base + h + rh)], rc, edge(rc));
    } else if (o.pyramid) {
      const rc = o.roof || '#c62828', ap = iso(x + w / 2, y + d / 2, base + h + o.pyramid);
      s += poly([iso(x, y + d, base + h), iso(x + w, y + d, base + h), ap], rc, edge(rc));
      s += poly([iso(x + w, y, base + h), iso(x + w, y + d, base + h), ap], shade(rc, -30), edge(rc));
    } else {
      s += poly(top, o.roof || shade(col, 14), edge(o.roof || col));
      if (o.roof) { // parapet line for flat roofs
        const i = 2.5;
        s += poly([iso(x + i, y + i, base + h), iso(x + w - i, y + i, base + h), iso(x + w - i, y + d - i, base + h), iso(x + i, y + d - i, base + h)], shade(o.roof, -10));
      }
    }
    return s;
  }
  // a building around an open courtyard (four wings)
  function courtyard(x, y, w, d, h, col, roof) {
    const t = Math.max(12, Math.min(w, d) * 0.3), o = { windows: true, roof };
    return box(x, y, w, t, h, col, o) + box(x, y + t, t, d - 2 * t, h, col, o) + box(x + w - t, y + t, t, d - 2 * t, h, col, o) + box(x, y + d - t, w, t, h, col, o);
  }
  function shadowPlan(x, y, w, d, h) {
    const dx = h * 0.5, dy = h * 0.2;
    return `<polygon points="${x + w},${y} ${x + w + dx},${y + dy} ${x + w + dx},${y + d + dy} ${x + dx},${y + d + dy} ${x},${y + d}" fill="rgba(20,50,20,.22)"/>`;
  }
  function treeSvg(x, y, r, col) {
    const b = iso(x, y, 0), c = iso(x, y, 6 + r);
    return `<ellipse cx="${b[0] + 3}" cy="${b[1] + 1}" rx="${r * 1.05}" ry="${r * 0.42}" fill="rgba(20,50,20,.28)"/>` +
      `<rect x="${b[0] - 1.3}" y="${b[1] - 8}" width="2.6" height="8" fill="#6b4a2f"/>` +
      `<circle cx="${c[0]}" cy="${c[1]}" r="${r}" fill="${col}" stroke="${shade(col, -55)}" stroke-width=".7"/>` +
      `<circle cx="${c[0] - r * 0.3}" cy="${c[1] - r * 0.3}" r="${r * 0.5}" fill="${shade(col, 22)}"/>` +
      `<circle cx="${c[0] + r * 0.35}" cy="${c[1] + r * 0.15}" r="${r * 0.35}" fill="${shade(col, -14)}"/>`;
  }
  const TREE_GREENS = ['#3f8a45', '#4e9a4c', '#367a3e', '#5aa653'];
  const BLOSSOM = ['#f2a9c4', '#f7bfd3', '#eb93b4'];

  const inRect = (r, x, y, m) => { m = m || 0; return x >= r.x - m && x <= r.x + r.w + m && y >= r.y - m && y <= r.y + r.h + m; };
  const overlap = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  function segDist(px, py, a, b) {
    const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / l));
    return Math.hypot(px - a[0] - t * dx, py - a[1] - t * dy);
  }
  const nearWater = (city, x, y, m) => (city.water || []).some(w => w.points && w.points.some((p, i) => i && segDist(x, y, w.points[i - 1], p) < (w.width || 30) / 2 + m));
  function smoothPath(pts) {
    let d = `M${pts[0][0]} ${pts[0][1]}`;
    for (let i = 1; i < pts.length - 1; i++) {
      const mx = (pts[i][0] + pts[i + 1][0]) / 2, my = (pts[i][1] + pts[i + 1][1]) / 2;
      d += ` Q${pts[i][0]} ${pts[i][1]} ${mx} ${my}`;
    }
    const l = pts[pts.length - 1];
    return d + ` L${l[0]} ${l[1]}`;
  }

  const DECOR_SIZE = { townhall: [76, 64], windmill: [26, 26], church: [30, 48], fountain: [26, 26] };

  /* Shared geometry for the renderer and the walking system: plazas, footpaths, walkable area. */
  function layout(city) {
    const districts = city.districts || [];
    const clears = [], locs = [], blocks = [];
    (city.locations || []).forEach(l => {
      const d = districts.find(x => x.id === l.district && inRect(x, l.x, l.y)) || districts.find(x => inRect(x, l.x, l.y));
      const plaza = { x: l.x - 42, y: l.y - 42, w: 84, h: 84 };
      clears.push(plaza);
      let path = null;
      if (d) {
        const opts = [
          [l.x - d.x, { x: d.x - 8, y: l.y - 11, w: l.x - d.x + 8, h: 22 }],
          [d.x + d.w - l.x, { x: l.x, y: l.y - 11, w: d.x + d.w - l.x + 8, h: 22 }],
          [l.y - d.y, { x: l.x - 11, y: d.y - 8, w: 22, h: l.y - d.y + 8 }],
          [d.y + d.h - l.y, { x: l.x - 11, y: l.y, w: 22, h: d.y + d.h - l.y + 8 }]
        ].sort((a, b) => a[0] - b[0]);
        path = opts[0][1];
        clears.push(path);
      }
      locs.push({ id: l.id, loc: l, plaza, path, entry: { x: l.x + 24, y: l.y + 24 }, district: d });
    });
    (city.decor || []).forEach(o => { const [w, d] = DECOR_SIZE[o.type] || [30, 30]; blocks.push({ x: o.x, y: o.y, w, h: d }); });
    const walkable = (x, y) => {
      if (x < 6 || y < 6 || x > 994 || y > 614) return false;
      if (clears.some(c => inRect(c, x, y))) return true;
      return !districts.some(d => inRect(d, x, y, 3));
    };
    return { districts, clears, locs, blocks, walkable };
  }

  function decorSvg(o) {
    const x = o.x, y = o.y;
    switch (o.type) {
      case 'townhall': {
        let s = courtyard(x, y, 76, 64, 26, '#efe4cc', '#7fae9c');
        s += box(x + 30, y + 46, 16, 18, 56, '#e7d8b8', { windows: true, pyramid: 18, roof: '#5f8f7e' });
        const c = iso(x + 38, y + 64, 46); s += `<circle cx="${c[0]}" cy="${c[1]}" r="4.2" fill="#fff" stroke="#333" stroke-width="1"/><path d="M${c[0]} ${c[1]} v-3 M${c[0]} ${c[1]} l2 1" stroke="#333" stroke-width=".9"/>`;
        return { svg: s, depth: x + 38 + y + 40 };
      }
      case 'windmill': {
        let s = box(x, y, 26, 26, 10, '#8b6b4a');
        s += box(x + 4, y + 4, 18, 18, 30, '#3f5f4a', { z: 10, pyramid: 10, roof: '#5a4030' });
        const hub = iso(x + 13, y + 22, 36);
        s += `<g transform="translate(${hub[0].toFixed(1)},${hub[1].toFixed(1)})"><g class="mill-sails">` +
          [0, 90, 180, 270].map(a => `<g transform="rotate(${a})"><rect x="-1.4" y="-30" width="2.8" height="30" fill="#5a4030"/><rect x="1.4" y="-28" width="7" height="22" fill="#f4efe2" stroke="#8a7a60" stroke-width=".6"/></g>`).join('') +
          `</g><circle r="2.6" fill="#333"/></g>`;
        return { svg: s, depth: x + y + 26 };
      }
      case 'church': {
        let s = box(x, y + 14, 30, 34, 22, '#d9c7a6', { gable: 12, roof: '#5f6b73' });
        s += box(x + 8, y, 14, 14, 52, '#cdb894', { windows: true, pyramid: 26, roof: '#4e5a62' });
        return { svg: s, depth: x + y + 40 };
      }
      default: {
        const c = iso(x + 13, y + 13, 0);
        return { svg: `<ellipse cx="${c[0]}" cy="${c[1]}" rx="16" ry="8" fill="#d9d3ca" stroke="#a9a196"/><ellipse cx="${c[0]}" cy="${c[1] - 1}" rx="12" ry="6" fill="#6fb6d9"/>`, depth: x + y + 26 };
      }
    }
  }

  function landmark(l) {
    const cx = l.x - 14, cy = l.y - 14; // landmark sits behind (north of) the entry point
    let s = '', h = 14;
    switch (l.scene) {
      case 'market': {
        const cols = ['#e53935', '#1e88e5', '#43a047', '#fb8c00'];
        [[-28, -28], [4, -28], [-28, 4], [4, 4]].forEach(([dx, dy], i) => {
          s += box(cx + dx, cy + dy, 22, 16, 8, '#a8774f');
          s += box(cx + dx - 2, cy + dy - 2, 26, 20, 3, cols[i], { z: 13, roof: i % 2 ? '#ffffff' : cols[i] });
        });
        h = 18; break;
      }
      case 'station':
        s += box(cx - 40, cy - 20, 70, 32, 30, '#b5523b', { windows: true, gable: 12, roof: '#5d3a2c' });
        s += box(cx + 32, cy - 20, 15, 15, 64, '#c2654c', { windows: true, pyramid: 16, roof: '#5d3a2c' });
        { const c = iso(cx + 39.5, cy - 5, 52); s += `<circle cx="${c[0]}" cy="${c[1]}" r="4.6" fill="#fff" stroke="#333" stroke-width="1"/>`; }
        h = 74; break;
      case 'park':
        s += box(cx - 13, cy - 13, 26, 26, 12, '#f5f1e6', { pyramid: 15, roof: '#3f7f6a' });
        h = 30; break;
      case 'residential': {
        [['#3f6b35', -22], ['#1e5aa8', -6], ['#5d6670', 10]].forEach(([c, dx]) => { s += box(cx + dx, cy - 6, 13, 11, 13, c, { roof: shade(c, 18) }); });
        [[-16, 12], [-8, 14], [0, 11]].forEach(([dx, dy]) => { const p = iso(cx + dx, cy + dy, 3); s += `<ellipse cx="${p[0]}" cy="${p[1]}" rx="4" ry="3.4" fill="#222"/>`; });
        h = 20; break;
      }
      default:
        s += box(cx - 12, cy - 12, 24, 24, 18, '#e8e2d4', { windows: true, roof: '#7fae9c' });
        h = 24;
    }
    return { svg: s, h, depth: cx + cy };
  }

  let mapSeq = 0, sceneSeq = 0;
  function cityMap(city, opts) {
    opts = opts || {};
    const uid = 'm' + (++mapSeq);
    const t = opts.t || (x => (typeof x === 'string' ? x : (x && (x.nl || x.en)) || ''));
    const L = layout(city);
    const objs = [];
    let ground = '';
    const PATH = '#dcd5ca', GRASS = '#6faa4e';
    const visible = (x, y) => { const p = iso(x, y, 0); return p[0] > -560 && p[0] < 760 && p[1] > -140 && p[1] < 700; };

    // --- grass everywhere, outskirts roads, river ---
    ground += `<rect x="-900" y="-900" width="2800" height="2600" fill="${GRASS}"/>`;
    ground += `<rect x="-900" y="-900" width="2800" height="2600" fill="url(#${uid}grass)"/>`;
    const roadsX = [-230, -90, 315, 682, 1100, 1240], roadsY = [-200, -70, 182, 432, 760, 880];
    roadsX.forEach(x => { ground += `<rect x="${x - 9}" y="-900" width="18" height="2600" fill="#a8adab"/>`; });
    roadsY.forEach(y => { ground += `<rect x="-900" y="${y - 9}" width="2800" height="18" fill="#a8adab"/>`; });
    (city.water || []).forEach(w => {
      const d = w.points ? smoothPath(w.points) : w.path, wd = w.width || 30;
      ground += `<path d="${d}" stroke="#2f6f8c" stroke-width="${wd + 8}" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`;
      ground += `<path d="${d}" stroke="#3d86a6" stroke-width="${wd}" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`;
      ground += `<path d="${d}" stroke="#5aa3c2" stroke-width="${wd * 0.25}" fill="none" stroke-linecap="round" stroke-dasharray="26 40" opacity=".7"/>`;
      // bridges where outskirts roads cross the river
      if (w.points) {
        roadsX.forEach(rx => w.points.forEach((p, i) => {
          const a = w.points[i - 1]; if (!a || (a[0] - rx) * (p[0] - rx) > 0 || a[0] === p[0]) return;
          const ry = a[1] + (p[1] - a[1]) * (rx - a[0]) / (p[0] - a[0]);
          ground += `<rect x="${rx - 12}" y="${ry - wd / 2 - 8}" width="24" height="${wd + 16}" fill="#cfc8bc" stroke="#8f877b" stroke-width="2.5"/>`;
        }));
        roadsY.forEach(ry => w.points.forEach((p, i) => {
          const a = w.points[i - 1]; if (!a || (a[1] - ry) * (p[1] - ry) > 0 || a[1] === p[1]) return;
          const rx = a[0] + (p[0] - a[0]) * (ry - a[1]) / (p[1] - a[1]);
          ground += `<rect x="${rx - wd / 2 - 8}" y="${ry - 12}" width="${wd + 16}" height="24" fill="#cfc8bc" stroke="#8f877b" stroke-width="2.5"/>`;
        }));
      }
    });

    // --- the playable area: paved paths between lawns ---
    ground += `<rect x="-4" y="-4" width="1008" height="628" rx="18" fill="${PATH}" stroke="#bdb5a8" stroke-width="3"/>`;
    ground += `<rect x="-4" y="-4" width="1008" height="628" rx="18" fill="url(#${uid}pave)"/>`;
    L.districts.forEach(d => {
      ground += `<rect x="${d.x}" y="${d.y}" width="${d.w}" height="${d.h}" rx="8" fill="${d.locked ? '#7a9c6a' : '#78b656'}" stroke="#b3ab9e" stroke-width="4"/>`;
      ground += `<rect x="${d.x}" y="${d.y}" width="${d.w}" height="${d.h}" rx="8" fill="url(#${uid}grass)"/>`;
      if (d.kind === 'park') {
        ground += `<path d="M${d.x + 16} ${d.y + d.h - 20} Q ${d.x + d.w / 2} ${d.y + 26} ${d.x + d.w - 16} ${d.y + d.h - 46}" stroke="${PATH}" stroke-width="9" fill="none" stroke-linecap="round"/>`;
        const px = d.x + d.w * 0.3, py = d.y + d.h * 0.62;
        ground += `<rect x="${px - 30}" y="${py - 12}" width="60" height="24" rx="2" fill="#c9c2b6"/><rect x="${px - 26}" y="${py - 8}" width="52" height="16" fill="#25506a"/><rect x="${px - 26}" y="${py - 8}" width="52" height="5" fill="#3a7396"/>`;
      }
    });
    L.locs.forEach(o => {
      if (o.path) ground += `<rect x="${o.path.x}" y="${o.path.y}" width="${o.path.w}" height="${o.path.h}" fill="${PATH}" stroke="#bdb5a8" stroke-width="2"/>`;
      const p = o.plaza;
      ground += `<rect x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}" rx="10" fill="#e6e0d6" stroke="#bdb5a8" stroke-width="3"/>`;
      ground += `<rect x="${p.x + 6}" y="${p.y + 6}" width="${p.w - 12}" height="${p.h - 12}" rx="6" fill="url(#${uid}tile)"/>`;
    });

    // --- outskirts: muted blocks around the playable city ---
    const Ro = rng('outskirts');
    const onRoad = (x, y, w, d) => roadsX.some(r => x < r + 14 && x + w > r - 14) || roadsY.some(r => y < r + 14 && y + d > r - 14);
    for (let x = -880; x < 1880; x += 66) for (let y = -880; y < 1680; y += 66) {
      const w = 40 + Ro() * 14, d = 36 + Ro() * 14, hgt = 14 + Ro() * 20, kind = Ro();
      if (x + w > -40 && x < 1040 && y + d > -40 && y < 660) continue;
      if (!visible(x + w / 2, y + d / 2) || onRoad(x, y, w, d) || nearWater(city, x + w / 2, y + d / 2, 34)) continue;
      if (kind < 0.3) {
        const tx = x + Ro() * 40, ty = y + Ro() * 40;
        if (!nearWater(city, tx, ty, 14) && !onRoad(tx - 6, ty - 6, 12, 12)) objs.push({ d: tx + ty, svg: treeSvg(tx, ty, 6 + Ro() * 4, TREE_GREENS[Math.floor(Ro() * 4)]) });
        continue;
      }
      const col = ['#8f9e8c', '#9aa797', '#85958a', '#a3ad9e'][Math.floor(Ro() * 4)];
      ground += shadowPlan(x, y, w, d, hgt);
      objs.push({ d: x + w / 2 + y + d / 2, svg: box(x, y, w, d, hgt, col, { roof: shade(col, 12) }) });
    }

    // --- district buildings (sparse, one style per district kind) & trees ---
    const footprints = [];
    L.districts.forEach(d => {
      const Rn = rng(d.id), gray = d.locked, pad = 12;
      const blocked = r => L.clears.some(c => overlap(c, { x: r.x - 6, y: r.y - 6, w: r.w + 12, h: r.h + 12 })) || L.blocks.some(b => overlap(b, { x: r.x - 8, y: r.y - 8, w: r.w + 16, h: r.h + 16 }));
      if (d.kind !== 'park') {
        const cell = d.kind === 'residential' ? 58 : d.kind === 'industrial' ? 70 : 88;
        for (let x = d.x + pad; x + cell - 14 <= d.x + d.w - pad + 2; x += cell) {
          for (let y = d.y + pad; y + cell - 14 <= d.y + d.h - pad + 2; y += cell) {
            if (Rn() < (gray ? 0.1 : 0.28)) continue;
            let w, dd, hgt, svg, col;
            if (gray) {
              w = cell - 18; dd = cell - 20; hgt = 14 + Rn() * 18; col = ['#8f9e8c', '#9aa797', '#a3ad9e'][Math.floor(Rn() * 3)];
              if (blocked({ x, y, w, h: dd })) continue;
              svg = box(x, y, w, dd, hgt, col, { roof: shade(col, 12) });
            } else if (d.kind === 'residential') {
              w = 40 + Rn() * 6; dd = 24; hgt = 13 + Rn() * 5; col = ['#c4734f', '#d9a06b', '#b5654a', '#e8c9a0'][Math.floor(Rn() * 4)];
              if (blocked({ x, y, w, h: dd })) continue;
              svg = box(x, y, w, dd, hgt, col, { windows: true, gable: 10, roof: ['#8a3b2c', '#6d4033', '#9c4a3a'][Math.floor(Rn() * 3)] });
            } else if (d.kind === 'industrial') {
              w = cell - 16; dd = cell - 22; hgt = 16 + Rn() * 10; col = ['#c9cdd1', '#b8c0c6', '#d6d2c8'][Math.floor(Rn() * 3)];
              if (blocked({ x, y, w, h: dd })) continue;
              svg = box(x, y, w, dd, hgt, col, { roof: '#9aa3aa' });
            } else {
              w = 52 + Rn() * 12; dd = 44 + Rn() * 12; hgt = 22 + Rn() * 20; col = ['#efe6d3', '#e9dcc2', '#e3e7e8', '#f2ede4', '#e8d6b8'][Math.floor(Rn() * 5)];
              if (blocked({ x, y, w, h: dd })) continue;
              const roof = Rn() > 0.45 ? '#7fae9c' : '#b9c0c4';
              svg = Rn() < 0.4 ? courtyard(x, y, w, dd, hgt, col, roof) : box(x, y, w, dd, hgt, col, { windows: true, roof });
            }
            footprints.push({ x, y, w, h: dd });
            ground += shadowPlan(x, y, w, dd, hgt);
            objs.push({ d: x + w / 2 + y + dd / 2, svg });
          }
        }
      }
      const n = Math.round(d.w * d.h / (d.kind === 'park' ? 1300 : 2600));
      for (let i = 0; i < n; i++) {
        const x = d.x + 8 + Rn() * (d.w - 16), y = d.y + 8 + Rn() * (d.h - 16);
        const spot = { x: x - 7, y: y - 7, w: 14, h: 14 };
        if (L.clears.some(c => overlap(c, spot)) || footprints.some(f => overlap(f, spot)) || L.blocks.some(b => overlap(b, spot))) continue;
        if (d.kind === 'park' && x > d.x + d.w * 0.3 - 34 && x < d.x + d.w * 0.3 + 34 && y > d.y + d.h * 0.62 - 16 && y < d.y + d.h * 0.62 + 16) continue;
        const col = gray ? '#7f9a78' : Rn() < 0.28 ? BLOSSOM[Math.floor(Rn() * 3)] : TREE_GREENS[Math.floor(Rn() * 4)];
        objs.push({ d: x + y, svg: treeSvg(x, y, 5.5 + Rn() * 4, col) });
      }
    });
    (city.decor || []).forEach(o => { const m = decorSvg(o); objs.push({ d: m.depth, svg: m.svg }); const [w, dd] = DECOR_SIZE[o.type] || [30, 30]; ground += shadowPlan(o.x, o.y, w, dd, 30); });
    const marks = {};
    L.locs.forEach(o => { const m = landmark(o.loc); marks[o.id] = m; objs.push({ d: m.depth + 10, svg: m.svg }); });
    objs.sort((a, b) => a.d - b.d);

    // --- assemble ---
    let svg = `<svg class="city-svg" viewBox="-325 -15 845 525" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMidYMid meet">`;
    svg += `<defs><filter id="${uid}pin" x="-50%" y="-50%" width="200%" height="200%"><feDropShadow dx="0" dy="2" stdDeviation="2" flood-opacity=".4"/></filter>
      <pattern id="${uid}grass" width="40" height="40" patternUnits="userSpaceOnUse"><circle cx="8" cy="10" r="6" fill="#ffffff" opacity=".05"/><circle cx="28" cy="30" r="9" fill="#000" opacity=".04"/><circle cx="30" cy="8" r="3" fill="#fff" opacity=".06"/></pattern>
      <pattern id="${uid}pave" width="24" height="24" patternUnits="userSpaceOnUse"><path d="M0 0 H24 M0 0 V24" stroke="#c9c1b4" stroke-width="1" opacity=".6"/></pattern>
      <pattern id="${uid}tile" width="10" height="10" patternUnits="userSpaceOnUse"><rect width="10" height="10" fill="#ece6dc"/><path d="M0 0 H10 M0 0 V10" stroke="#d3cbbd" stroke-width="1"/></pattern></defs>`;
    svg += `<g class="ground" transform="matrix(${ISO_A} ${ISO_B} ${-ISO_A} ${ISO_B} 0 0)">${ground}<g class="ground-fx"></g></g>`;
    svg += `<g class="objs">${objs.map(o => `<g data-d="${o.d.toFixed(1)}">${o.svg}</g>`).join('')}</g>`;
    svg += `<g class="labels" pointer-events="none">`;
    L.districts.filter(d => d.locked).forEach(d => {
      const p = iso(d.x + d.w * 0.5, d.y + d.h * 0.5, 30), label = '🔒 ' + t(d.name), wpx = label.length * 6.4 + 16;
      svg += `<g transform="translate(${p[0].toFixed(1)},${p[1].toFixed(1)})"><rect x="${-wpx / 2}" y="-10" width="${wpx}" height="20" rx="10" fill="rgba(25,30,38,.82)"/>` +
        `<text y="4" text-anchor="middle" font-size="10.5" font-weight="800" fill="#fff" font-family="Nunito, sans-serif">${esc(label)}</text></g>`;
    });
    svg += `</g><g class="pins">`;
    (city.locations || []).forEach(l => {
      const st = (opts.locState && opts.locState(l)) || 'open';
      const ring = st === 'done' ? '#2fb36b' : st === 'locked' ? '#b4bac4' : '#ffc72c';
      const m = marks[l.id], p = iso(l.x - 14, l.y - 14, (m ? m.h : 14) + 10);
      const name = t(l.name), lw = name.length * 6.6 + 22;
      svg += `<g class="pin pin-${st}" data-loc="${esc(l.id)}" transform="translate(${p[0].toFixed(1)},${p[1].toFixed(1)})" tabindex="0" role="button" aria-label="${esc(name)}">`;
      svg += `<g class="pin-float">`;
      if (st === 'open') svg += `<circle class="pin-pulse" cy="-20" r="14" fill="${ring}" opacity=".55"/>`;
      svg += `<g filter="url(#${uid}pin)"><path d="M-6 -10 L0 0 L6 -10Z" fill="#3b4048"/><circle cy="-20" r="13" fill="${st === 'locked' ? '#7d838c' : '#4a5059'}" stroke="${ring}" stroke-width="2.6"/></g>`;
      svg += `<text class="pin-ico" y="-15.5" text-anchor="middle" font-size="13">${esc(l.icon || '📍')}</text>`;
      if (st === 'locked') svg += `<g class="pin-lock" transform="translate(10,-31)"><circle r="6.5" fill="#5f656e" stroke="#fff" stroke-width="1.5"/><text y="3" text-anchor="middle" font-size="7.5">🔒</text></g>`;
      if (st === 'done') svg += `<g transform="translate(10,-31)"><circle r="6" fill="#2fb36b" stroke="#fff" stroke-width="1.5"/><path d="M-2.6 0 l1.8 1.8 l3.4 -3.4" stroke="#fff" stroke-width="1.8" fill="none"/></g>`;
      svg += `<g class="pin-label" transform="translate(16,-20)"><rect x="0" y="-12" width="${lw}" height="24" rx="6" fill="rgba(25,30,38,.9)"/>` +
        `<path d="M0 -4 L-5 0 L0 4Z" fill="rgba(25,30,38,.9)"/><text x="11" y="4.5" font-size="11.5" font-weight="800" fill="#fff" font-family="Nunito, sans-serif">${esc(name)}</text></g>`;
      svg += `</g></g>`;
    });
    svg += `</g></svg>`;
    return svg;
  }

  // ---------- walker sprites (map characters) ----------
  function walkerSvg(look, opts) {
    look = look || {}; opts = opts || {};
    const boa = look.outfit === 'boa';
    const shirt = boa ? '#1b2a4a' : (look.shirt || '#3a7bd5'), pants = look.pants || '#2d3748', skin = look.skin || '#e8b48f';
    if (opts.player) {
      // big-head game token on a round base
      return `<g class="walker is-player">` +
        `<ellipse cy="1" rx="15" ry="7.5" fill="rgba(0,0,0,.25)"/><ellipse rx="14" ry="7" fill="#f4f1ea" stroke="#b9b2a6" stroke-width="1.5"/>` +
        `<ellipse class="wk-ring" rx="17" ry="8.5" fill="none" stroke="#ffc72c" stroke-width="2"/>` +
        `<g class="wk-flip"><g class="wk-bob">` +
        `<rect class="leg leg-l" x="-4.4" y="-12" width="3.8" height="11" rx="1.8" fill="${pants}"/>` +
        `<rect class="leg leg-r" x="0.6" y="-12" width="3.8" height="11" rx="1.8" fill="${shade(pants, -20)}"/>` +
        `<ellipse cx="-2.5" cy="-1" rx="3" ry="1.6" fill="#111"/><ellipse cx="2.5" cy="-1" rx="3" ry="1.6" fill="#111"/>` +
        `<rect class="arm arm-l" x="-9" y="-24" width="3.4" height="11" rx="1.7" fill="${shade(shirt, -15)}"/>` +
        `<path d="M-7 -12 L-7.5 -22 Q0 -27 7.5 -22 L7 -12Z" fill="${shirt}"/>` +
        (boa ? `<rect x="-7.3" y="-19" width="14.6" height="3" fill="#ffc72c"/><path d="M-2.5 -25 L0 -21 L2.5 -25Z" fill="#e8edf5"/>` : '') +
        `<rect class="arm arm-r" x="5.6" y="-24" width="3.4" height="11" rx="1.7" fill="${shirt}"/>` +
        `<circle cx="-7.5" cy="-12.5" r="1.9" fill="${skin}"/><circle cx="7.5" cy="-12.5" r="1.9" fill="${skin}"/>` +
        (boa && look.hair === 'long' ? `<path d="M-12.5 -42 Q-14 -27 -11 -22 L11 -22 Q14 -27 12.5 -42Z" fill="${look.hairColor || '#3b2a20'}"/>` : '') +
        (boa && look.hair === 'bun' ? `<path d="M8 -44 Q20 -38 16 -25 Q13 -22 12 -27 Q15 -34 6 -40Z" fill="${look.hairColor || '#3b2a20'}"/>` : '') +
        `<ellipse cx="0" cy="-37" rx="11.5" ry="12.5" fill="${skin}" stroke="${shade(skin, -60)}" stroke-width=".7"/>` +
        (boa && look.hair === 'curly' ? `<circle cx="-11" cy="-40" r="3.4" fill="${look.hairColor || '#3b2a20'}"/><circle cx="11" cy="-40" r="3.4" fill="${look.hairColor || '#3b2a20'}"/>` : '') +
        (look.glasses ? `<g fill="none" stroke="#222" stroke-width="1"><circle cx="-4" cy="-36" r="3.2"/><circle cx="4.5" cy="-36" r="3.2"/><path d="M-0.8 -36 h2"/></g>` : '') +
        (look.beard ? `<path d="M-10 -35 Q-9 -24 0 -23.5 Q9 -24 10 -35 Q7 -28 0 -28.5 Q-7 -28 -10 -35Z" fill="${look.hairColor || '#3b2a20'}"/>` : '') +
        `<ellipse cx="-11" cy="-36" rx="2.2" ry="3.2" fill="${skin}"/><ellipse cx="11" cy="-36" rx="2.2" ry="3.2" fill="${skin}"/>` +
        `<ellipse cx="-4" cy="-36" rx="1.5" ry="2" fill="#24180f"/><ellipse cx="4.5" cy="-36" rx="1.5" ry="2" fill="#24180f"/>` +
        `<path d="M-3.5 -30.5 Q0.5 -28 4.5 -30.5" stroke="#6b2a20" stroke-width="1.3" fill="none" stroke-linecap="round"/>` +
        (boa ? `<path d="M-12 -41 Q-11 -52 0 -52 Q11 -52 12 -41Z" fill="#1b2a4a"/><rect x="-13" y="-42.5" width="26" height="3" rx="1" fill="#0f1830"/><rect x="-11.5" y="-45" width="23" height="2.4" fill="#ffc72c"/><circle cy="-48" r="2" fill="#c9a227"/>`
          : `<path d="M-11.5 -38 Q-12 -51 0 -51 Q12 -51 11.5 -38 Q8 -46 0 -46 Q-8 -46 -11.5 -38Z" fill="${look.hairColor || '#3b2a20'}"/>`) +
        `</g></g>` +
        `<g class="wk-arrow"><path d="M-5 -64 L5 -64 L0 -58Z" fill="#ffc72c" stroke="#14203a" stroke-width="1"/></g>` +
        `</g>`;
    }
    let head = '';
    if (boa) head = `<path d="M-6 -29 Q-6 -36 0 -36 Q6 -36 6 -29Z" fill="#1b2a4a"/><rect x="-7" y="-30" width="14" height="2.2" fill="#ffc72c"/>`;
    else if (look.hair !== 'bald') head = `<path d="M-5.6 -27 Q-6 -35 0 -35 Q6 -35 5.6 -27 Q3 -31 0 -31 Q-3 -31 -5.6 -27Z" fill="${look.hair === 'cap' ? look.hairColor || '#c62828' : look.hairColor || '#3b2a20'}"/>` + (look.hair === 'long' ? `<rect x="-6" y="-29" width="3" height="9" rx="1.5" fill="${look.hairColor || '#3b2a20'}"/>` : '');
    return `<g class="walker">` +
      `<ellipse rx="6.5" ry="2.8" fill="rgba(0,0,0,.28)"/>` +
      `<g class="wk-flip"><g class="wk-bob">` +
      `<rect class="leg leg-l" x="-3.6" y="-10" width="3.2" height="10" rx="1.5" fill="${pants}"/>` +
      `<rect class="leg leg-r" x="0.4" y="-10" width="3.2" height="10" rx="1.5" fill="${shade(pants, -20)}"/>` +
      `<rect class="arm arm-l" x="-7.5" y="-21" width="2.8" height="10" rx="1.4" fill="${shade(shirt, -15)}"/>` +
      `<rect x="-5.5" y="-22" width="11" height="13" rx="4" fill="${shirt}"/>` +
      (boa ? `<rect x="-5.5" y="-17" width="11" height="2.6" fill="#ffc72c"/>` : '') +
      `<rect class="arm arm-r" x="4.7" y="-21" width="2.8" height="10" rx="1.4" fill="${shirt}"/>` +
      `<circle cy="-27.5" r="5.4" fill="${skin}"/><circle cx="2.4" cy="-28" r=".9" fill="#222"/>` + head +
      `</g></g></g>`;
  }

  // ---------- characters ----------
  const MOUTHS = {
    neutral: '<path d="M90 118 Q100 122 110 118" stroke="#5a2e22" stroke-width="3" fill="none" stroke-linecap="round"/>',
    happy: '<path d="M88 114 Q100 130 112 114 Z" fill="#7a2f25"/><path d="M91 115 Q100 120 109 115" fill="#fff"/>',
    angry: '<path d="M89 122 Q100 113 111 122" stroke="#5a2e22" stroke-width="3.5" fill="none" stroke-linecap="round"/>',
    worried: '<path d="M90 121 Q95 116 100 120 Q105 124 110 119" stroke="#5a2e22" stroke-width="3" fill="none" stroke-linecap="round"/>',
    surprised: '<ellipse cx="100" cy="120" rx="6" ry="8" fill="#5a2e22"/>'
  };
  const BROWS = {
    neutral: '<path d="M78 84 L92 83 M108 83 L122 84" stroke="#3b2a20" stroke-width="3.5" stroke-linecap="round"/>',
    happy: '<path d="M78 82 Q85 78 92 82 M108 82 Q115 78 122 82" stroke="#3b2a20" stroke-width="3.5" fill="none" stroke-linecap="round"/>',
    angry: '<path d="M78 79 L93 87 M107 87 L122 79" stroke="#3b2a20" stroke-width="4" stroke-linecap="round"/>',
    worried: '<path d="M78 86 L92 80 M108 80 L122 86" stroke="#3b2a20" stroke-width="3.5" stroke-linecap="round"/>',
    surprised: '<path d="M78 78 Q85 73 92 78 M108 78 Q115 73 122 78" stroke="#3b2a20" stroke-width="3.5" fill="none" stroke-linecap="round"/>'
  };

  function hairSvg(style, col) {
    switch (style) {
      case 'long': return { back: `<path d="M58 80 Q56 40 100 34 Q144 40 142 80 L148 170 Q100 182 52 170Z" fill="${col}"/>`, front: `<path d="M62 84 Q66 44 100 42 Q136 44 138 84 Q120 62 96 60 Q76 66 62 84Z" fill="${col}"/>` };
      case 'bun': return { back: `<circle cx="100" cy="30" r="18" fill="${col}"/>`, front: `<path d="M62 86 Q62 44 100 42 Q138 44 138 86 Q124 60 100 58 Q76 60 62 86Z" fill="${col}"/>` };
      case 'curly': return { back: '', front: [70, 85, 100, 115, 130, 64, 136, 78, 122].map((x, i) => `<circle cx="${x}" cy="${i < 5 ? 48 : i < 7 ? 66 : 40}" r="${i < 5 ? 15 : 12}" fill="${col}"/>`).join('') };
      case 'bald': return { back: '', front: `<path d="M64 82 Q62 70 66 64 M136 82 Q138 70 134 64" stroke="${col}" stroke-width="7" stroke-linecap="round"/>` };
      case 'cap': return { back: '', front: `<path d="M62 74 Q64 38 100 38 Q136 38 138 74Z" fill="${col}"/><path d="M60 74 L150 74 Q152 82 138 82 L62 80Z" fill="${shade(col, -30)}"/>` };
      default: return { back: '', front: `<path d="M63 82 Q60 42 100 40 Q140 42 137 82 Q132 64 118 60 Q100 56 82 62 Q68 66 63 82Z" fill="${col}"/>` };
    }
  }

  // hair that shows under a uniform cap
  function capHair(style, col) {
    switch (style) {
      case 'long': return { back: `<path d="M60 74 Q56 120 62 170 Q100 182 138 170 Q144 120 140 74Z" fill="${col}"/>`, front: `<path d="M62 72 Q58 100 64 124 L72 122 Q66 98 72 74Z M138 72 Q142 100 136 124 L128 122 Q134 98 128 74Z" fill="${col}"/>` };
      case 'bun': return { back: `<path d="M126 66 Q166 84 156 146 Q150 160 140 150 Q150 104 120 80Z" fill="${col}"/><circle cx="136" cy="72" r="6" fill="#ffc72c"/>`, front: `<path d="M63 72 Q60 90 64 100 L70 98 Q67 88 70 72Z" fill="${col}"/>` };
      case 'curly': return { back: '', front: [[62, 78], [138, 78], [60, 92], [140, 92], [64, 104], [136, 104]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="8" fill="${col}"/>`).join('') };
      case 'bald': return { back: '', front: '' };
      default: return { back: '', front: `<path d="M63 72 L62 94 L68 94 L70 72Z M137 72 L138 94 L132 94 L130 72Z" fill="${col}"/>` };
    }
  }

  function avatar(look, mood) {
    look = look || {};
    mood = MOUTHS[mood] ? mood : 'neutral';
    const skin = look.skin || '#e8b48f', shirt = look.shirt || '#3a7bd5', pants = look.pants || '#2d3748';
    const hairCol = look.hairColor || '#3b2a20';
    const uniform = look.outfit === 'boa';
    const hair = uniform ? capHair(look.hair, hairCol) : hairSvg(look.hair, hairCol);
    const top = uniform ? '#1b2a4a' : shirt;
    let s = `<svg viewBox="0 0 200 400" xmlns="http://www.w3.org/2000/svg" class="avatar mood-${mood}">`;
    s += `<ellipse cx="100" cy="392" rx="58" ry="8" fill="rgba(0,0,0,.18)"/>`;
    s += hair.back;
    // legs & shoes
    s += `<rect x="72" y="262" width="24" height="118" rx="10" fill="${pants}"/><rect x="104" y="262" width="24" height="118" rx="10" fill="${pants}"/>`;
    s += `<path d="M66 380 h32 v10 h-36 Q60 384 66 380Z M102 380 h32 Q140 384 138 390 h-36Z" fill="#1a1a1a"/>`;
    // arms
    s += `<path d="M58 160 Q40 210 46 262" stroke="${top}" stroke-width="22" fill="none" stroke-linecap="round"/>`;
    s += `<path d="M142 160 Q160 210 154 262" stroke="${top}" stroke-width="22" fill="none" stroke-linecap="round"/>`;
    s += `<circle cx="46" cy="268" r="11" fill="${skin}"/><circle cx="154" cy="268" r="11" fill="${skin}"/>`;
    // torso
    s += `<path d="M60 150 Q100 136 140 150 L146 272 Q100 282 54 272Z" fill="${top}"/>`;
    if (uniform) {
      s += `<path d="M86 146 L100 170 L114 146" fill="#e8edf5"/>`;
      s += `<rect x="54" y="232" width="92" height="12" fill="#111"/><rect x="94" y="231" width="12" height="14" rx="2" fill="#c9a227"/>`;
      s += `<rect x="62" y="186" width="76" height="16" rx="3" fill="#ffc72c"/><text x="100" y="198" font-size="10.5" font-weight="900" text-anchor="middle" fill="#1b2a4a" font-family="Nunito, sans-serif" letter-spacing="${LANG === 'nl' ? '.5' : '1.5'}">${LANG === 'nl' ? 'HANDHAVING' : 'OFFICER'}</text>`;
      s += `<path d="M58 156 L74 150 L72 168Z M142 156 L126 150 L128 168Z" fill="#ffc72c"/>`;
      s += `<rect x="110" y="208" width="16" height="20" rx="3" fill="#0f1830"/><circle cx="118" cy="214" r="2" fill="#5cf"/>`;
    } else if (look.accessory === 'apron') {
      s += `<path d="M70 178 L130 178 L134 270 Q100 276 66 270Z" fill="${look.accent || '#f5f5f5'}" opacity=".95"/>`;
    } else if (look.accessory === 'hoodie') {
      s += `<path d="M74 148 Q100 172 126 148" stroke="${shade(top, -35)}" stroke-width="6" fill="none"/><path d="M92 160 v40 M108 160 v40" stroke="#eee" stroke-width="3"/>`;
    } else if (look.accessory === 'vest') {
      s += `<path d="M60 152 L86 150 L92 272 L56 270Z M140 152 L114 150 L108 272 L144 270Z" fill="${look.accent || '#f28c28'}"/><rect x="58" y="210" width="34" height="6" fill="#dfe6ee"/><rect x="108" y="210" width="34" height="6" fill="#dfe6ee"/>`;
    } else {
      s += `<path d="M86 146 L100 164 L114 146" fill="${shade(top, 30)}"/>`;
    }
    // neck + head
    s += `<rect x="90" y="122" width="20" height="26" fill="${shade(skin, -18)}"/>`;
    s += `<ellipse cx="62" cy="96" rx="7" ry="11" fill="${skin}"/><ellipse cx="138" cy="96" rx="7" ry="11" fill="${skin}"/>`;
    s += `<ellipse cx="100" cy="92" rx="38" ry="44" fill="${skin}"/>`;
    s += `<circle cx="80" cy="108" r="7" fill="#f08a7a" opacity=".25"/><circle cx="120" cy="108" r="7" fill="#f08a7a" opacity=".25"/>`;
    // eyes
    s += `<ellipse cx="85" cy="95" rx="5" ry="${mood === 'surprised' ? 7 : 6}" fill="#24180f"/><ellipse cx="115" cy="95" rx="5" ry="${mood === 'surprised' ? 7 : 6}" fill="#24180f"/>`;
    s += `<circle cx="86.5" cy="93" r="1.8" fill="#fff"/><circle cx="116.5" cy="93" r="1.8" fill="#fff"/>`;
    s += BROWS[mood];
    s += `<path d="M100 98 Q96 108 101 110" stroke="${shade(skin, -45)}" stroke-width="2.5" fill="none" stroke-linecap="round"/>`;
    s += MOUTHS[mood];
    if (look.glasses) s += `<g fill="none" stroke="#222" stroke-width="2.5"><circle cx="85" cy="95" r="11"/><circle cx="115" cy="95" r="11"/><path d="M96 95 h8"/></g>`;
    if (look.beard) s += `<path d="M64 100 Q66 140 100 142 Q134 140 136 100 Q130 126 112 126 Q100 122 88 126 Q70 126 64 100Z" fill="${hairCol}"/>` + MOUTHS[mood];
    s += hair.front;
    if (uniform) {
      s += `<path d="M58 70 Q60 36 100 34 Q140 36 142 70Z" fill="#1b2a4a"/><path d="M56 70 L144 70 L150 80 L50 80Z" fill="#0f1830"/>`;
      s += `<rect x="58" y="62" width="84" height="7" fill="#ffc72c"/><circle cx="100" cy="50" r="7" fill="#c9a227"/>`;
    }
    s += `</svg>`;
    return s;
  }

  // ---------- scene backdrops ----------
  /* language for words drawn into the art (uniform badge, signs); set by the game and CMS */
  let LANG = 'en';
  function setLang(l) { LANG = l === 'nl' ? 'nl' : 'en'; }
  // words painted in the scenery follow the game language
  const SIGNS = { nl: { noAlcohol1: 'ALCOHOL', noAlcohol2: 'VERBODEN', waste: 'REST', paper: 'PAPIER' },
                  en: { noAlcohol1: 'NO', noAlcohol2: 'ALCOHOL', waste: 'WASTE', paper: 'PAPER' } };
  function sceneBackdrop(type, lang) {
    const W = SIGNS[lang || LANG] || SIGNS.en;
    const R = rng(type || 'street');
    const sky = 'sky' + (++sceneSeq);
    let s = `<svg viewBox="0 0 1600 900" preserveAspectRatio="xMidYMax slice" xmlns="http://www.w3.org/2000/svg" class="scene-svg">`;
    s += `<defs><linearGradient id="${sky}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7ec8f0"/><stop offset="1" stop-color="#d9f0fb"/></linearGradient></defs>`;
    s += `<rect width="1600" height="900" fill="url(#${sky})"/>`;
    s += `<g fill="#fff" opacity=".85"><ellipse cx="260" cy="120" rx="90" ry="28"/><ellipse cx="320" cy="104" rx="60" ry="30"/><ellipse cx="1220" cy="160" rx="110" ry="30"/><ellipse cx="1290" cy="140" rx="60" ry="28"/></g>`;
    // skyline
    let x = 0;
    while (x < 1600) {
      const w = 80 + R() * 90, h = 140 + R() * 200;
      s += `<rect x="${x}" y="${640 - h}" width="${w}" height="${h}" fill="#b9c7d6"/>`;
      x += w + 4;
    }
    const houseRow = (y, palette) => {
      let hx = -20, out = '';
      while (hx < 1600) {
        const w = 130 + R() * 60, h = 230 + R() * 80, col = palette[Math.floor(R() * palette.length)];
        out += `<rect x="${hx}" y="${y - h}" width="${w}" height="${h}" fill="${col}" stroke="${shade(col, -40)}" stroke-width="3"/>`;
        out += `<path d="M${hx - 4} ${y - h} L${hx + w / 2} ${y - h - 60} L${hx + w + 4} ${y - h}Z" fill="${shade(col, -50)}"/>`;
        for (let r = 0; r < 3; r++) for (let c = 0; c < 2; c++) out += `<rect x="${hx + 22 + c * (w / 2 - 6)}" y="${y - h + 30 + r * 66}" width="${w / 2 - 44}" height="44" fill="#d9eef9" stroke="#fff" stroke-width="5"/>`;
        hx += w;
      }
      return out;
    };
    if (type === 'park') {
      s += `<rect y="600" width="1600" height="300" fill="#7cc36a"/><rect y="600" width="1600" height="16" fill="#69b158"/>`;
      s += `<path d="M0 800 Q800 640 1600 780 L1600 840 Q800 700 0 860Z" fill="#e9dcb8"/>`;
      for (let i = 0; i < 9; i++) {
        const tx = 60 + i * 190 + R() * 60, ty = 560 + R() * 40;
        s += `<rect x="${tx - 12}" y="${ty}" width="24" height="90" fill="#7a5233"/><circle cx="${tx}" cy="${ty - 30}" r="${70 + R() * 30}" fill="${R() > 0.5 ? '#3f8f4d' : '#4fa35a'}"/>`;
      }
      s += `<g transform="translate(1180,700)"><rect width="200" height="16" rx="4" fill="#8b5a34"/><rect y="-50" width="200" height="14" rx="4" fill="#8b5a34"/><rect x="14" y="16" width="10" height="36" fill="#444"/><rect x="176" y="16" width="10" height="36" fill="#444"/></g>`;
      s += `<g transform="translate(300,620)"><rect x="-4" width="8" height="120" fill="#555"/><rect x="-70" y="-60" width="140" height="70" rx="6" fill="#fff" stroke="#c62828" stroke-width="6"/><text x="0" y="-30" text-anchor="middle" font-size="18" font-weight="900" fill="#c62828" font-family="Nunito">${W.noAlcohol1}</text><text x="0" y="-8" text-anchor="middle" font-size="15" font-weight="800" fill="#333" font-family="Nunito">${W.noAlcohol2}</text></g>`;
    } else if (type === 'market') {
      s += houseRow(640, ['#c97b63', '#e8a87c', '#9c5b4a', '#d9b48f']);
      s += `<rect y="640" width="1600" height="260" fill="#cfc6b8"/>`;
      for (let i = 0; i < 1600; i += 40) s += `<line x1="${i}" y1="640" x2="${i - 120}" y2="900" stroke="#bdb3a3" stroke-width="2"/>`;
      ['#e53935', '#1e88e5', '#43a047', '#fb8c00'].forEach((c, i) => {
        const sx = 80 + i * 400;
        s += `<g transform="translate(${sx},560)"><rect x="10" y="60" width="8" height="120" fill="#666"/><rect x="262" y="60" width="8" height="120" fill="#666"/>`;
        for (let k = 0; k < 7; k++) s += `<path d="M${k * 40} 20 h40 v50 q-20 16 -40 0Z" fill="${k % 2 ? '#fff' : c}"/>`;
        s += `<rect x="0" y="130" width="280" height="60" fill="#a8774f"/>`;
        for (let k = 0; k < 9; k++) s += `<circle cx="${20 + k * 30}" cy="126" r="12" fill="${['#e53935', '#fdd835', '#7cb342', '#fb8c00'][k % 4]}"/>`;
        s += `</g>`;
      });
    } else if (type === 'station') {
      s += `<rect x="300" y="250" width="1000" height="390" fill="#b5523b" stroke="#7a3323" stroke-width="5"/>`;
      s += `<path d="M260 250 L800 140 L1340 250Z" fill="#6d3b2c"/>`;
      s += `<circle cx="800" cy="210" r="40" fill="#fff" stroke="#333" stroke-width="6"/><path d="M800 210 V182 M800 210 L820 222" stroke="#333" stroke-width="5"/>`;
      for (let i = 0; i < 6; i++) s += `<path d="M${350 + i * 160} 620 v-200 a50 50 0 0 1 100 0 v200Z" fill="#cfe7f5" stroke="#f5e6c8" stroke-width="8"/>`;
      s += `<rect x="620" y="270" width="360" height="40" fill="#fff"/><text x="800" y="298" text-anchor="middle" font-size="28" font-weight="900" fill="#1b2a4a" font-family="Nunito">STATION</text>`;
      s += `<rect y="640" width="1600" height="260" fill="#a9aeb6"/>`;
      for (let i = 0; i < 14; i++) {
        const bx = 40 + i * 110;
        s += `<g transform="translate(${bx},700)" stroke="${['#333', '#1e88e5', '#c62828', '#2e7d32'][i % 4]}" stroke-width="6" fill="none"><circle cx="0" cy="40" r="26"/><circle cx="70" cy="40" r="26"/><path d="M0 40 L28 0 L60 0 L70 40 M28 0 L36 40 L0 40"/></g>`;
      }
    } else if (type === 'residential') {
      s += houseRow(640, ['#d9876a', '#e8a87c', '#f0c27b', '#c97b63']);
      s += `<rect y="640" width="1600" height="40" fill="#d6d2cb"/><rect y="680" width="1600" height="220" fill="#8d939b"/>`;
      s += `<g transform="translate(1020,520)"><rect width="150" height="150" rx="10" fill="#4a6b3a"/><rect y="-14" width="150" height="20" rx="6" fill="#3a5530"/><rect x="40" y="30" width="70" height="40" fill="#2a3b20"/><text x="75" y="110" text-anchor="middle" font-size="16" font-weight="900" fill="#fff" font-family="Nunito">${W.waste}</text></g>`;
      s += `<g transform="translate(1190,520)"><rect width="150" height="150" rx="10" fill="#1e5aa8"/><rect y="-14" width="150" height="20" rx="6" fill="#174785"/><rect x="40" y="30" width="70" height="40" fill="#0e2f5c"/><text x="75" y="110" text-anchor="middle" font-size="16" font-weight="900" fill="#fff" font-family="Nunito">${W.paper}</text></g>`;
    } else {
      s += houseRow(640, ['#e7dccb', '#cfd8dc', '#f2e2c4']);
      s += `<rect y="640" width="1600" height="260" fill="#9aa0a8"/>`;
    }
    s += `</svg>`;
    return s;
  }

  global.BOARender = { setLang, cityMap, avatar, sceneBackdrop, walkerSvg, layout, iso, esc, shade };
})(window);
