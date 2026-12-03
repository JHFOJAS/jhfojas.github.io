/* Alderwick village theme — burger menu + gallery lightbox, shared by the themed pages. */
(function () {
  "use strict";

  /* "Back to Portfolio" and the crest link to "/", which is the 3D village homepage:
     the village and these pages are published together as one site. */

  /* ---------- Burger menu (click, Escape or click outside to close) ---------- */
  var toggle = document.querySelector(".menu-toggle");
  var menu = document.getElementById("nav-menu");
  if (toggle && menu) {
    var setOpen = function (open) {
      menu.classList.toggle("open", open);
      toggle.setAttribute("aria-expanded", String(open));
      toggle.setAttribute("aria-label", open ? "Close navigation menu" : "Open navigation menu");
    };
    toggle.addEventListener("click", function (e) {
      e.stopPropagation();
      setOpen(!menu.classList.contains("open"));
    });
    document.addEventListener("click", function (e) {
      if (!menu.contains(e.target)) setOpen(false);
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && menu.classList.contains("open")) {
        setOpen(false);
        toggle.focus();
      }
    });
  }

  /* ---------- Lightbox ----------
     Any element with [data-lightbox="group"] opens it. Reads data-src (or the inner
     img's src), data-title and data-caption. Arrow keys / buttons move within the group. */
  var triggers = Array.prototype.slice.call(document.querySelectorAll("[data-lightbox]"));
  if (!triggers.length) return;

  var icon = function (d) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + d + '"/></svg>';
  };
  var box = document.createElement("div");
  box.className = "lightbox";
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-modal", "true");
  box.setAttribute("aria-label", "Image viewer");
  box.innerHTML =
    '<button class="lb-btn lb-close" type="button" aria-label="Close image viewer">' + icon("M18 6 6 18M6 6l12 12") + "</button>" +
    '<button class="lb-btn lb-prev" type="button" aria-label="Previous image">' + icon("M15 18l-6-6 6-6") + "</button>" +
    '<figure class="lightbox-figure">' +
    '<img class="lightbox-img" alt="" />' +
    '<figcaption class="lightbox-caption"></figcaption>' +
    '<span class="lightbox-count" aria-live="polite"></span>' +
    "</figure>" +
    '<button class="lb-btn lb-next" type="button" aria-label="Next image">' + icon("M9 18l6-6-6-6") + "</button>";
  document.body.appendChild(box);

  var imgEl = box.querySelector(".lightbox-img");
  var capEl = box.querySelector(".lightbox-caption");
  var countEl = box.querySelector(".lightbox-count");
  var group = [];
  var index = 0;
  var lastFocus = null;

  var srcOf = function (el) {
    if (el.dataset.src) return el.dataset.src;
    var inner = el.querySelector("img");
    return inner ? inner.currentSrc || inner.src : "";
  };
  var altOf = function (el) {
    var inner = el.querySelector("img");
    return el.dataset.title || (inner && inner.alt) || "";
  };

  var show = function (i) {
    index = (i + group.length) % group.length;
    var el = group[index];
    imgEl.src = srcOf(el);
    imgEl.alt = altOf(el);
    var title = el.dataset.title || "";
    var caption = el.dataset.caption || "";
    capEl.innerHTML = "";
    if (title) {
      var strong = document.createElement("strong");
      strong.textContent = title;
      capEl.appendChild(strong);
    }
    if (caption) capEl.appendChild(document.createTextNode(caption));
    capEl.style.display = title || caption ? "" : "none";
    countEl.textContent = String(index + 1).padStart(2, "0") + " / " + String(group.length).padStart(2, "0");
    var multi = group.length > 1;
    box.querySelector(".lb-prev").style.display = multi ? "" : "none";
    box.querySelector(".lb-next").style.display = multi ? "" : "none";
  };

  var open = function (el) {
    var name = el.getAttribute("data-lightbox");
    group = triggers.filter(function (t) { return t.getAttribute("data-lightbox") === name; });
    lastFocus = el;
    show(group.indexOf(el));
    box.classList.add("open");
    document.documentElement.style.overflow = "hidden";
    box.querySelector(".lb-close").focus();
  };
  var close = function () {
    box.classList.remove("open");
    document.documentElement.style.overflow = "";
    if (lastFocus) lastFocus.focus();
  };

  triggers.forEach(function (t) {
    t.addEventListener("click", function (e) {
      e.preventDefault();
      open(t);
    });
  });
  box.querySelector(".lb-close").addEventListener("click", close);
  box.querySelector(".lb-prev").addEventListener("click", function () { show(index - 1); });
  box.querySelector(".lb-next").addEventListener("click", function () { show(index + 1); });
  box.addEventListener("click", function (e) {
    if (e.target === box) close();
  });
  document.addEventListener("keydown", function (e) {
    if (!box.classList.contains("open")) return;
    if (e.key === "Escape") close();
    else if (e.key === "ArrowLeft") show(index - 1);
    else if (e.key === "ArrowRight") show(index + 1);
    else if (e.key === "Tab") {
      // keep focus inside the viewer
      var f = Array.prototype.filter.call(box.querySelectorAll("button"), function (b) { return b.style.display !== "none"; });
      var first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });
})();
