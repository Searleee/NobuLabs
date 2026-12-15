/* Pitch tracking (Nobu Labs DEC-014): which parts of the audit a creator reads,
   and where they stop. Copy verbatim; configure only in PITCH_CONFIG.analytics.

     analytics: { umami: "<website-id>", domains: "nobulabs.org" }

   Empty or missing = no tracking (nothing loads, nothing is sent).
   Add ?track-debug to the URL to log every event to the console.
   Your own visits: open the live page once, run
     localStorage.setItem("umami.disabled", 1)
   in the console, and that browser stops counting.

   Events (each "once" event fires at most once per visit):
     section        { id }        a page section reached the middle of the screen (once per section)
     scroll         { depth }     25 / 50 / 75 / 100 % of the page (once each)
     engaged        { seconds }   30 / 120 / 300 s with the tab visible (once each)
     video_click    { }           clicked into the hero video (Tella/Loom iframe, or native play) (once)
     deliverable    { card }      opened a deliverable preview
     book_click     { from }      clicked a "Book a call" button
     calendar_click { }           clicked into the booking calendar (once)
     booked         { }           cal.com / Calendly reported a completed booking (once)
     <data-track>   { from }      any element with data-track="name" sends "name" on click
                                  (for the smaller next-step CTA, step 2 of DEC-014)

   Video watch time and % watched come from Tella's own analytics, not from here. */
(function () {
  "use strict";
  var CFG = (window.PITCH_CONFIG && window.PITCH_CONFIG.analytics) || {};
  var debug = /[?&]track-debug\b/.test(location.search);
  if (!CFG.umami && !debug) return;

  /* ---- transport: Umami, with a queue until its script has loaded ---- */
  var queue = [];
  function flush() {
    if (!(window.umami && window.umami.track)) return;
    while (queue.length) { var e = queue.shift(); window.umami.track(e[0], e[1]); }
  }
  if (CFG.umami) {
    var s = document.createElement("script");
    s.defer = true;
    s.src = CFG.src || "https://cloud.umami.is/script.js";
    s.setAttribute("data-website-id", CFG.umami);
    s.setAttribute("data-domains", CFG.domains || "nobulabs.org"); // local tests never count
    s.setAttribute("data-do-not-track", "true");
    s.addEventListener("load", flush);
    document.head.appendChild(s);
  }
  var fired = {};
  function send(name, data, onceKey) {
    if (onceKey) { if (fired[onceKey]) return; fired[onceKey] = 1; }
    if (debug) console.log("[track]", name, data || {});
    queue.push([name, data || {}]);
    flush();
  }

  function ready(fn) {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", fn);
    else fn();
  }

  ready(function () {
    /* ---- sections reached ---- */
    if ("IntersectionObserver" in window) {
      var io = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) {
          if (en.isIntersecting && !en.target.hidden) {
            send("section", { id: en.target.id }, "section:" + en.target.id);
            io.unobserve(en.target);
          }
        });
      }, { rootMargin: "0px 0px -50% 0px" }); // reached = its top passed the middle of the screen
      document.querySelectorAll("main section[id]").forEach(function (sec) { io.observe(sec); });
    }

    /* ---- scroll depth ---- */
    var marks = [25, 50, 75, 100];
    function onScroll() {
      var doc = document.documentElement;
      var max = doc.scrollHeight - window.innerHeight;
      var pct = max > 0 ? (window.scrollY / max) * 100 : 100;
      marks.forEach(function (m) { if (pct >= m - 2) send("scroll", { depth: m }, "scroll:" + m); });
    }
    window.addEventListener("scroll", onScroll, { passive: true });

    /* ---- engaged time (tab visible) ---- */
    var seen = 0, last = Date.now();
    setInterval(function () {
      var now = Date.now();
      if (document.visibilityState === "visible") seen += (now - last) / 1000;
      last = now;
      [30, 120, 300].forEach(function (t) { if (seen >= t) send("engaged", { seconds: t }, "engaged:" + t); });
    }, 5000);

    /* ---- clicks: booking buttons, deliverables, data-track ---- */
    document.addEventListener("click", function (e) {
      var el = e.target.closest ? e.target.closest("[data-track], [data-calendly], a[href='#cta'], a[href*='cal.com'], a[href*='calendly.com'], .pcard") : null;
      if (!el) return;
      var from = el.id || (el.closest("section[id]") || {}).id || "page";
      if (el.hasAttribute("data-track")) send(el.getAttribute("data-track"), { from: from });
      else if (el.classList.contains("pcard")) send("deliverable", { card: el.getAttribute("data-title") || "untitled" });
      else send("book_click", { from: from });
    }, true);

    /* ---- native hero player ---- */
    var vid = document.getElementById("hp-video");
    if (vid) vid.addEventListener("play", function () { if (!vid.muted) send("video_click", {}, "video"); });
    var big = document.getElementById("hp-big");
    if (big) big.addEventListener("click", function () { send("video_click", {}, "video"); });
  });

  /* ---- clicks inside iframes (hero video, calendar): the page loses focus to the iframe ---- */
  window.addEventListener("blur", function () {
    setTimeout(function () {
      var a = document.activeElement;
      if (!a || a.tagName !== "IFRAME") return;
      if (a.closest(".hplayer")) send("video_click", {}, "video");
      else if (a.closest("#cal-inline, #cal-frame, #cta, #cal-modal")) send("calendar_click", {}, "calendar");
    }, 0);
  });

  /* ---- completed booking, reported by the cal.com / Calendly embed ---- */
  window.addEventListener("message", function (e) {
    if (!/(^|\.)(cal\.com|calendly\.com)$/.test((e.origin || "").replace(/^https?:\/\//, ""))) return;
    var d;
    try { d = typeof e.data === "string" ? e.data : JSON.stringify(e.data); } catch (_) { return; }
    if (/bookingSuccessful|calendly\.event_scheduled/.test(d || "")) send("booked", {}, "booked");
  });
})();
