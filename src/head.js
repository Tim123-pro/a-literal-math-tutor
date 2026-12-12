// the chosen theme, before the page paints (no flash of the other theme)
try { const t = localStorage.getItem("mpt-theme"); if (t === "light" || t === "dark") document.documentElement.dataset.theme = t; } catch (e) {}
  window.__mjReady = false;
  window.__mjQueue = [];
  window.__mjChain = Promise.resolve();
  // Math inside hidden tabs, steps or folded sections is typeset when it becomes visible.
  window.__mjHidden = new Set();
  function isHiddenEl(el) {
    return !el.isConnected || !!el.closest("[hidden]") || !!el.closest("details:not([open]) > :not(summary)");
  }
  function flushHiddenTypeset() {
    window.__mjHidden.forEach(function (el) {
      if (!el.isConnected) { window.__mjHidden.delete(el); return; }
      if (!isHiddenEl(el)) { window.__mjHidden.delete(el); typesetEl(el); }
    });
  }
  var __mjFlushPending = false;
  new MutationObserver(function () {
    if (__mjFlushPending || !window.__mjHidden.size) return;
    __mjFlushPending = true;
    requestAnimationFrame(function () { __mjFlushPending = false; flushHiddenTypeset(); });
  }).observe(document.documentElement, { attributes: true, childList: true, subtree: true, attributeFilter: ["hidden", "open"] });
  function typesetEl(el) {
    if (!el) return;
    if (!window.__mjReady) { window.__mjQueue.push(el); return; }
    if (isHiddenEl(el)) { window.__mjHidden.add(el); return; }
    window.__mjChain = window.__mjChain
      .then(function () { return MathJax.typesetPromise([el]); })
      .then(function () {
        // Remember each formula's TeX source so highlighted math can be quoted exactly.
        try {
          MathJax.startup.document.getMathItemsWithin(el).forEach(function (it) {
            if (it.typesetRoot && it.typesetRoot.setAttribute) {
              it.typesetRoot.setAttribute("data-tex", it.math);
              it.typesetRoot.setAttribute("data-display", it.display ? "1" : "0");
            }
          });
        } catch (e) {}
        fitAll(el);
      })
      .catch(function () {});
  }
  // Shrink formulas that are wider than their line (down to 65%); anything still too wide scrolls in its own box.
  function fitWideMath(root) {
    var list = (root || document).querySelectorAll("mjx-container");
    list.forEach(function (c) { c.classList.remove("mjx-wide"); c.style.fontSize = ""; });
    list.forEach(function (c) {
      var host = c.parentElement;
      if (!host) return;
      var avail = host.clientWidth;
      if (!avail) return;
      var svg = c.querySelector("svg");
      var natural = svg ? svg.getBoundingClientRect().width : c.getBoundingClientRect().width;
      if (natural > avail + 1) {
        var ratio = Math.max(0.65, (avail - 4) / natural);
        c.style.fontSize = (ratio * 100).toFixed(1) + "%";
        if (c.getAttribute("display") !== "true") c.classList.add("mjx-wide");
      }
    });
  }
  // Tables shrink their text (down to about 70%) before they are allowed to scroll.
  function fitTables(root) {
    (root || document).querySelectorAll(".md table").forEach(function (t) {
      t.style.fontSize = "";
      var steps = [0.9, 0.8, 0.72];
      for (var i = 0; i < steps.length && t.scrollWidth > t.clientWidth + 1; i++) t.style.fontSize = steps[i] + "em";
    });
  }
  // Anything still wider than its box scrolls sideways, with a faded right edge until you reach the end.
  function markScrollers(root) {
    (root || document).querySelectorAll('.md table, .gw-class-scroll, mjx-container[display="true"], mjx-container.mjx-wide').forEach(function (b) {
      var over = b.scrollWidth > b.clientWidth + 1;
      b.classList.toggle("scrolls", over);
      var update = function () { b.classList.toggle("at-end", b.scrollLeft + b.clientWidth >= b.scrollWidth - 2); };
      if (over) update();
      if (over && !b.__scrollHooked) { b.__scrollHooked = true; b.addEventListener("scroll", update, { passive: true }); }
    });
  }
  function fitAll(root) { fitTables(root); fitWideMath(root); markScrollers(root); }
  var __fitTimer = null;
  window.addEventListener("resize", function () {
    clearTimeout(__fitTimer);
    __fitTimer = setTimeout(function () { fitAll(document); }, 200);
  });
  function clearTypeset(el) {
    if (window.__mjReady && MathJax.typesetClear) { try { MathJax.typesetClear([el]); } catch (e) {} }
  }
  window.MathJax = {
    tex: { inlineMath: [["$", "$"]], displayMath: [["$$", "$$"]], processEscapes: true },
    svg: { fontCache: "global" },
    options: { skipHtmlTags: ["script", "noscript", "style", "textarea", "pre", "code"] },
    startup: {
      typeset: false,
      ready: function () {
        MathJax.startup.defaultReady();
        window.__mjReady = true;
        var q = window.__mjQueue.splice(0);
        q.forEach(function (el) { if (el.isConnected) typesetEl(el); });
      }
    }
  };
