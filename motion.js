/* OMF Booking Reader — motion + mobile layer.
   Loaded after app.js. It never replaces app logic: it reacts to the DOM that
   app.js already produces (active tab, KPI text, theme toggle) and enhances it.
   If this file fails to load, the app still works — nothing is hidden by default. */
(function () {
  "use strict";

  var doc = document;
  var root = doc.documentElement;
  var $ = function (s, c) { return (c || doc).querySelector(s); };
  var $$ = function (s, c) { return Array.prototype.slice.call((c || doc).querySelectorAll(s)); };
  var reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var finePointer = window.matchMedia && window.matchMedia("(hover: hover) and (pointer: fine)").matches;
  var isMobile = function () { return window.matchMedia("(max-width: 760px)").matches; };

  function stagger(nodes) { nodes.forEach(function (n, i) { n.style.setProperty("--i", i); }); }

  /* ---------- 1. Live clock ---------- */
  var clock = $("#live-clock");
  function tick() {
    if (!clock) return;
    var d = new Date();
    clock.textContent = String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
  }
  tick();
  setInterval(tick, 20000);

  /* ---------- 2. Boot + panel entrances ---------- */
  function playEntrance(panel) {
    if (reduced || !panel) return;
    var targets = $$(":scope > *", panel);
    var bento = $(".bento", panel);
    var groups = [targets];
    if (bento) groups.push($$(":scope > *", bento));
    stagger(targets);
    if (bento) stagger($$(":scope > *", bento));
    // Replay-safe: remove then re-add on next frame so animations restart.
    var els = [panel].concat(bento ? [bento] : []);
    els.forEach(function (el) { el.classList.remove("enter"); });
    void panel.offsetWidth;
    els.forEach(function (el) { el.classList.add("enter"); });
    clearTimeout(panel.__enterT);
    panel.__enterT = setTimeout(function () { els.forEach(function (el) { el.classList.remove("enter"); }); }, 2200);
  }

  if (!reduced) {
    root.classList.add("boot");
    stagger($$(".sidebar .nav-btn"));
    stagger($$(".topbar .welcome-copy > *"));
    var ha = $(".topbar .header-actions");
    if (ha) ha.style.setProperty("--i", 4);
    setTimeout(function () { root.classList.remove("boot"); }, 2200);
  }
  playEntrance($("#tab-dashboard"));

  var panelState = new WeakMap();
  var main = $(".main-container");
  if (main) {
    var po = new MutationObserver(function (list) {
      list.forEach(function (m) {
        var t = m.target;
        if (!t.classList || !t.classList.contains("tab-panel")) return;
        var visible = t.style.display !== "none" && !t.classList.contains("hidden");
        var was = panelState.get(t);
        panelState.set(t, visible);
        if (visible && was === false) {
          playEntrance(t);
          if (isMobile()) window.scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" });
        }
      });
    });
    $$(".tab-panel").forEach(function (p) {
      panelState.set(p, p.style.display !== "none" && !p.classList.contains("hidden"));
    });
    po.observe(main, { attributes: true, attributeFilter: ["style", "class"], subtree: true });
  }

  /* ---------- 3. KPI count-up + readiness checklist ---------- */
  var KPI_IDS = ["kpi-revenue", "kpi-bookings", "kpi-units", "kpi-avg", "kpi-lines", "kpi-files", "kpi-customers", "kpi-products"];
  var NUM = /^(\D*?)(-?\d[\d,]*(?:\.\d+)?)(\D*)$/;

  function parseKpi(text) {
    var m = NUM.exec((text || "").trim());
    if (!m) return null;
    var raw = m[2];
    return { prefix: m[1], suffix: m[3], value: parseFloat(raw.replace(/,/g, "")), decimals: (raw.split(".")[1] || "").length };
  }
  function fmt(p, v) {
    return p.prefix + v.toLocaleString("en-US", { minimumFractionDigits: p.decimals, maximumFractionDigits: p.decimals }) + p.suffix;
  }
  function easeOutExpo(t) { return t === 1 ? 1 : 1 - Math.pow(2, -10 * t); }

  function animateKpi(el) {
    var text = el.textContent;
    if (text === el.__written) return;           // our own write
    var p = parseKpi(text);
    if (!p) { el.__target = null; return; }
    var from = typeof el.__current === "number" ? el.__current : 0;
    el.__target = p.value;
    updateReadiness();
    cancelAnimationFrame(el.__raf);
    if (reduced || from === p.value) { el.__current = p.value; return; }
    var start = performance.now();
    var dur = Math.min(1400, 700 + Math.abs(p.value - from) * 0.0004);
    (function step(now) {
      var t = Math.min(1, (now - start) / dur);
      var v = from + (p.value - from) * easeOutExpo(t);
      var out = t === 1 ? text : fmt(p, p.decimals ? v : Math.round(v));
      el.__written = out;
      el.textContent = out;
      el.__current = v;
      if (t < 1) el.__raf = requestAnimationFrame(step); else el.__current = p.value;
    })(start);
  }

  function kpiTarget(id) {
    var el = doc.getElementById(id);
    if (!el) return 0;
    if (typeof el.__target === "number") return el.__target;
    var p = parseKpi(el.textContent);
    return p ? p.value : 0;
  }

  function updateReadiness() {
    var master = kpiTarget("kpi-customers") > 0 && kpiTarget("kpi-products") > 0;
    var files = kpiTarget("kpi-files") > 0;
    var review = kpiTarget("kpi-bookings") > 0;
    var map = { master: master, files: files, review: review };
    var done = 0;
    $$(".steps li").forEach(function (li) {
      var ok = !!map[li.getAttribute("data-step")];
      li.classList.toggle("done", ok);
      if (ok) done++;
    });
    var count = $("#steps-count");
    if (count) count.textContent = done + " / 3";
    var rule = $(".hero-rule span");
    if (rule) rule.style.setProperty("--p", String(done / 3));
    var wrap = $(".hero-rule");
    if (wrap) wrap.setAttribute("title", "Workspace readiness: " + done + " of 3 steps complete");
  }

  var kpiObserver = new MutationObserver(function (list) {
    var seen = new Set();
    list.forEach(function (m) {
      var el = m.target.nodeType === 1 ? m.target : m.target.parentElement;
      if (el && !seen.has(el)) { seen.add(el); animateKpi(el); }
    });
  });
  KPI_IDS.forEach(function (id) {
    var el = doc.getElementById(id);
    if (!el) return;
    kpiObserver.observe(el, { childList: true, characterData: true, subtree: true });
    var p = parseKpi(el.textContent);
    el.__target = p ? p.value : null;
    el.__current = p ? p.value : 0;
  });
  updateReadiness();

  /* ---------- 4. Sidebar sliding indicator ---------- */
  var navStrip = $("#top-nav");
  var indicator = $(".nav-indicator");
  function placeIndicator() {
    if (!navStrip || !indicator) return;
    var active = $(".nav-btn.active", navStrip);
    if (!active || active.offsetParent === null) { if (indicator.classList.contains("is-ready")) indicator.classList.remove("is-ready"); return; }
    indicator.style.height = active.offsetHeight + "px";
    indicator.style.width = active.offsetWidth + "px";
    indicator.style.transform = "translate3d(" + active.offsetLeft + "px," + active.offsetTop + "px,0)";
    if (!indicator.classList.contains("is-ready")) indicator.classList.add("is-ready");
  }

  /* ---------- 5. Tab routing for dock / sheet / CTA buttons ---------- */
  function goTo(tab) {
    var src = $('.sidebar .nav-btn[data-tab="' + tab + '"]');
    if (src) src.click();
  }
  doc.addEventListener("click", function (e) {
    var go = e.target.closest && e.target.closest("[data-go]");
    if (!go) return;
    e.preventDefault();
    goTo(go.getAttribute("data-go"));
    if (go.classList.contains("sheet-item")) closeSheet();
  });

  /* ---------- 6. Dock + sheet sync ---------- */
  var dock = $("#mobile-dock");
  var dockBtns = dock ? $$(".dock-btn[data-go]", dock) : [];
  var dockIndicator = dock ? $(".dock-indicator", dock) : null;
  var more = $("#dock-more");
  var sheet = $("#more-sheet");
  var backdrop = $("#sheet-backdrop");

  function activeTab() {
    var a = $(".sidebar .nav-btn.active");
    return a ? a.getAttribute("data-tab") : "dashboard";
  }
  function syncChrome() {
    var tab = activeTab();
    var idx = -1;
    dockBtns.forEach(function (b, i) {
      var on = b.getAttribute("data-go") === tab;
      b.classList.toggle("active", on);
      if (on) { idx = i; b.setAttribute("aria-current", "page"); } else { b.removeAttribute("aria-current"); }
    });
    if (dock) dock.classList.toggle("more-active", idx === -1);
    if (dockIndicator) dockIndicator.style.transform = "translateX(" + (idx === -1 ? 400 : idx * 100) + "%)";
    $$(".sheet-item").forEach(function (b) { b.classList.toggle("active", b.getAttribute("data-go") === tab); });
    placeIndicator();
  }
  var sidebarEl = $(".sidebar");
  if (sidebarEl) {
    // Only react to the nav buttons changing — never to our own indicator (would loop).
    new MutationObserver(function (list) {
      for (var i = 0; i < list.length; i++) {
        if (list[i].target.classList && list[i].target.classList.contains("nav-btn")) { syncChrome(); return; }
      }
    }).observe(sidebarEl, { attributes: true, attributeFilter: ["class"], subtree: true });
    sidebarEl.addEventListener("transitionend", function (e) { if (e.propertyName === "width" || e.propertyName === "flex-basis") placeIndicator(); });
  }
  if (window.ResizeObserver && navStrip) new ResizeObserver(placeIndicator).observe(navStrip);
  window.addEventListener("resize", placeIndicator);
  if (doc.fonts && doc.fonts.ready) doc.fonts.ready.then(placeIndicator);
  syncChrome();
  setTimeout(placeIndicator, 120);

  var lastFocus = null;
  function openSheet() {
    if (!sheet || !sheet.hidden) return;
    lastFocus = doc.activeElement;
    stagger($$(".sheet-item", sheet));
    sheet.hidden = false; backdrop.hidden = false;
    void sheet.offsetWidth;
    doc.body.classList.add("sheet-open");
    more.setAttribute("aria-expanded", "true");
    doc.body.style.overflow = "hidden";
    var first = $(".sheet-item", sheet);
    if (first) setTimeout(function () { first.focus({ preventScroll: true }); }, 60);
  }
  function closeSheet() {
    if (!sheet || sheet.hidden) return;
    doc.body.classList.remove("sheet-open");
    more.setAttribute("aria-expanded", "false");
    doc.body.style.overflow = "";
    setTimeout(function () { if (!doc.body.classList.contains("sheet-open")) { sheet.hidden = true; backdrop.hidden = true; } }, reduced ? 0 : 560);
    if (lastFocus && lastFocus.focus) lastFocus.focus({ preventScroll: true });
  }
  if (more) more.addEventListener("click", function () { sheet.hidden ? openSheet() : closeSheet(); });
  if (backdrop) backdrop.addEventListener("click", closeSheet);
  doc.addEventListener("keydown", function (e) {
    if (e.key === "Escape") closeSheet();
    if (e.key === "Tab" && sheet && !sheet.hidden) {          // keep focus inside the open sheet
      var items = $$(".sheet-item", sheet);
      if (!items.length) return;
      var first = items[0], last = items[items.length - 1];
      if (e.shiftKey && doc.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && doc.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });
  window.addEventListener("resize", function () { if (!isMobile()) closeSheet(); });

  // swipe-down to dismiss
  if (sheet) {
    var sy = null;
    sheet.addEventListener("touchstart", function (e) { sy = e.touches[0].clientY; }, { passive: true });
    sheet.addEventListener("touchend", function (e) {
      if (sy !== null && e.changedTouches[0].clientY - sy > 60) closeSheet();
      sy = null;
    }, { passive: true });
  }

  /* ---------- 7. Filters toggle (mobile) ---------- */
  var ft = $("#btn-filters-toggle");
  var fp = $("#invoice-filter-panel");
  if (ft && fp) ft.addEventListener("click", function () {
    var open = fp.classList.toggle("filters-open");
    ft.setAttribute("aria-expanded", String(open));
  });

  /* ---------- 8. Cursor-follow edge light on surfaces ---------- */
  if (finePointer && !reduced) {
    var glowRaf = 0, glow = null;
    doc.addEventListener("pointermove", function (e) {
      if (e.pointerType !== "mouse") return;
      var s = e.target.closest && e.target.closest(".surface");
      if (!s) return;
      glow = { s: s, x: e.clientX, y: e.clientY };
      if (glowRaf) return;
      glowRaf = requestAnimationFrame(function () {
        glowRaf = 0;
        if (!glow) return;
        var r = glow.s.getBoundingClientRect();
        glow.s.style.setProperty("--mx", (glow.x - r.left) + "px");
        glow.s.style.setProperty("--my", (glow.y - r.top) + "px");
      });
    }, { passive: true });
  }

  /* ---------- 9. Theme change: circular reveal from the switch ---------- */
  var toggle = $("#btn-theme-toggle");
  if (toggle) {
    var canVT = typeof doc.startViewTransition === "function" && !reduced;
    toggle.addEventListener("click", function (e) {
      if (!canVT) return;
      e.preventDefault();                          // let the transition own the state change
      var next = toggle.checked;   // during a click the checkbox already holds its new state
      var r = toggle.getBoundingClientRect();
      var x = r.left + r.width / 2, y = r.top + r.height / 2;
      var radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
      var t = doc.startViewTransition(function () {
        toggle.checked = next;
        toggle.dispatchEvent(new Event("change", { bubbles: true }));
      });
      t.ready.then(function () {
        root.animate(
          { clipPath: ["circle(0px at " + x + "px " + y + "px)", "circle(" + radius + "px at " + x + "px " + y + "px)"] },
          { duration: 750, easing: "cubic-bezier(.22,1,.36,1)", pseudoElement: "::view-transition-new(root)" }
        );
      }).catch(function () {});
    });
    toggle.addEventListener("change", function () {
      if (canVT) return;
      root.classList.add("theme-fading");
      setTimeout(function () { root.classList.remove("theme-fading"); }, 520);
    });
  }

  /* ---------- 10. Magnetic primary buttons (desktop) ---------- */
  if (finePointer && !reduced) {
    doc.addEventListener("pointermove", function (e) {
      var b = e.target.closest && e.target.closest(".dash-cta, .btn-primary");
      if (!b || e.pointerType !== "mouse") return;
      var r = b.getBoundingClientRect();
      var dx = ((e.clientX - r.left) / r.width - 0.5) * 6;
      var dy = ((e.clientY - r.top) / r.height - 0.5) * 4;
      b.style.translate = dx.toFixed(1) + "px " + dy.toFixed(1) + "px";
    }, { passive: true });
    doc.addEventListener("pointerout", function (e) {
      var b = e.target.closest && e.target.closest(".dash-cta, .btn-primary");
      if (b) b.style.translate = "";
    }, { passive: true });
  }

  /* ---------- 11. Order map as a popup ---------- */
  var mapPanel = $("#order-map-panel");
  if (mapPanel) {
    var mapBackdrop = null;
    var syncMapPopup = function () {
      var open = !mapPanel.classList.contains("hidden");
      doc.body.classList.toggle("map-open", open);
      if (open && !mapBackdrop) {
        mapBackdrop = doc.createElement("div");
        mapBackdrop.className = "map-backdrop";
        mapBackdrop.addEventListener("click", function () { var c = $("#btn-close-order-map"); if (c) c.click(); });
        mapPanel.parentNode.insertBefore(mapBackdrop, mapPanel);
      } else if (!open && mapBackdrop) {
        mapBackdrop.remove(); mapBackdrop = null;
      }
    };
    new MutationObserver(syncMapPopup).observe(mapPanel, { attributes: true, attributeFilter: ["class"] });
    doc.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && !mapPanel.classList.contains("hidden")) { var c = $("#btn-close-order-map"); if (c) c.click(); }
    });
    syncMapPopup();
  }
})();
