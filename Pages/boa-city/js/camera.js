/* BOA City — map camera: drag to pan, wheel / pinch / buttons / keys to zoom.
   Works by animating the SVG viewBox, so pins, walking and clicks keep working. */
(function (global) {
  'use strict';

  function mount(svg, opts) {
    opts = opts || {};
    const vb = svg.viewBox.baseVal;
    const B = { x: vb.x, y: vb.y, w: vb.width, h: vb.height };
    const MIN = opts.minZoom || 0.85, MAX = opts.maxZoom || 4;
    let z = opts.zoom || 1, cx = opts.cx != null ? opts.cx : B.x + B.w / 2, cy = opts.cy != null ? opts.cy : B.y + B.h / 2;
    let tween = 0, lastUser = 0, alive = true;

    function clamp() {
      z = Math.max(MIN, Math.min(MAX, z));
      const w = B.w / z, h = B.h / z, mx = B.w * 0.22, my = B.h * 0.22;
      const loX = B.x - mx + w / 2, hiX = B.x + B.w + mx - w / 2, loY = B.y - my + h / 2, hiY = B.y + B.h + my - h / 2;
      cx = loX > hiX ? B.x + B.w / 2 : Math.max(loX, Math.min(hiX, cx));
      cy = loY > hiY ? B.y + B.h / 2 : Math.max(loY, Math.min(hiY, cy));
    }
    function apply() {
      clamp();
      const w = B.w / z, h = B.h / z;
      svg.setAttribute('viewBox', `${(cx - w / 2).toFixed(2)} ${(cy - h / 2).toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)}`);
      svg.style.setProperty('--zoom', z.toFixed(2));
      opts.onChange && opts.onChange({ z, cx, cy });
    }
    const ctm = () => svg.getScreenCTM();
    const unitsPerPx = () => { const m = ctm(); return m ? 1 / m.a : 1; };
    function toSvg(clientX, clientY) {
      const pt = svg.createSVGPoint(); pt.x = clientX; pt.y = clientY;
      return pt.matrixTransform(ctm().inverse());
    }
    function zoomAt(factor, clientX, clientY) {
      cancelTween();
      const before = toSvg(clientX, clientY);
      z *= factor; apply();
      const after = toSvg(clientX, clientY);
      cx += before.x - after.x; cy += before.y - after.y; apply();
    }
    function cancelTween() { if (tween) { cancelAnimationFrame(tween); tween = 0; } }
    function animateTo(z2, cx2, cy2, ms) {
      cancelTween();
      const z1 = z, x1 = cx, y1 = cy, t0 = performance.now(); ms = ms || 450;
      const step = now => {
        const k = Math.min(1, (now - t0) / ms), e = 1 - Math.pow(1 - k, 3);
        z = z1 + (z2 - z1) * e; cx = x1 + (cx2 - x1) * e; cy = y1 + (cy2 - y1) * e; apply();
        tween = k < 1 && alive ? requestAnimationFrame(step) : 0;
      };
      tween = requestAnimationFrame(step);
    }
    const rectCenter = () => { const r = svg.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };

    // ---------- pointer: drag + pinch ----------
    const ptrs = new Map();
    let dragged = false, moved = 0, pinchD = 0;
    const dist = () => { const [a, b] = [...ptrs.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
    const mid = () => { const [a, b] = [...ptrs.values()]; return [(a.x + b.x) / 2, (a.y + b.y) / 2]; };

    function onDown(e) {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (ptrs.size === 1) { moved = 0; dragged = false; }
      if (ptrs.size === 2) { pinchD = dist(); dragged = true; }
      cancelTween();
    }
    function onMove(e) {
      const p = ptrs.get(e.pointerId); if (!p) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX; p.y = e.clientY;
      lastUser = performance.now();
      if (ptrs.size === 1) {
        moved += Math.abs(dx) + Math.abs(dy);
        if (!dragged && moved > 6) {
          dragged = true; svg.classList.add('dragging');
          try { svg.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
        }
        if (dragged) { const u = unitsPerPx(); cx -= dx * u; cy -= dy * u; apply(); }
      } else if (ptrs.size === 2) {
        const d = dist(), [mx, my] = mid();
        if (pinchD) zoomAt(d / pinchD, mx, my);
        pinchD = d;
      }
    }
    function onUp(e) {
      ptrs.delete(e.pointerId);
      if (ptrs.size < 2) pinchD = 0;
      if (!ptrs.size) svg.classList.remove('dragging');
    }
    // a drag must not count as a click on a pin or the ground
    function onClickCapture(e) { if (dragged) { e.stopPropagation(); e.preventDefault(); dragged = false; } }
    function onWheel(e) {
      e.preventDefault();
      lastUser = performance.now();
      const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      if (e.ctrlKey || Math.abs(dy) >= Math.abs(e.deltaX)) zoomAt(Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.0016)), e.clientX, e.clientY);
      else { const u = unitsPerPx(); cx += e.deltaX * u; apply(); }
    }
    function onKey(e) {
      if (!svg.isConnected || svg.closest('[hidden]') || /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
      if (document.querySelector('.modal:not([hidden])')) return;
      const [mx, my] = rectCenter(), u = 60 / z;
      const map = { '+': () => zoomAt(1.25, mx, my), '=': () => zoomAt(1.25, mx, my), '-': () => zoomAt(0.8, mx, my),
        ArrowLeft: () => { cx -= u; apply(); }, ArrowRight: () => { cx += u; apply(); }, ArrowUp: () => { cy -= u; apply(); }, ArrowDown: () => { cy += u; apply(); } };
      if (map[e.key]) { e.preventDefault(); lastUser = performance.now(); map[e.key](); }
    }

    svg.addEventListener('pointerdown', onDown);
    svg.addEventListener('pointermove', onMove);
    svg.addEventListener('pointerup', onUp);
    svg.addEventListener('pointercancel', onUp);
    svg.addEventListener('pointerleave', e => { if (!svg.hasPointerCapture || !svg.hasPointerCapture(e.pointerId)) onUp(e); });
    svg.addEventListener('click', onClickCapture, true);
    svg.addEventListener('wheel', onWheel, { passive: false });
    document.addEventListener('keydown', onKey);
    apply();

    return {
      zoomIn() { const [x, y] = rectCenter(); animateTo(Math.min(MAX, z * 1.5), cx, cy, 280); void x; void y; },
      zoomOut() { animateTo(Math.max(MIN, z / 1.5), cx, cy, 280); },
      showAll() { animateTo(1, B.x + B.w / 2, B.y + B.h / 2, 500); },
      centerOn(x, y, zoom) { lastUser = 0; animateTo(zoom || Math.max(z, 1.6), x, y, 550); },
      /* keep the walking officer in view, unless the user is busy moving the map */
      follow(x, y) {
        if (ptrs.size || tween || performance.now() - lastUser < 1500) return;
        const w = B.w / z, h = B.h / z;
        if (Math.abs(x - cx) > w * 0.32 || Math.abs(y - cy) > h * 0.3) { cx += (x - cx) * 0.06; cy += (y - cy) * 0.06; apply(); }
      },
      get state() { return { z, cx, cy }; },
      destroy() { alive = false; cancelTween(); document.removeEventListener('keydown', onKey); }
    };
  }

  global.BOACamera = { mount };
})(window);
