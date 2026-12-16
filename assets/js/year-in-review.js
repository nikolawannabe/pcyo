/*
  The year-in-review game at /game/ ("Snow Globe Season"). Draws everything from the JSON that
  layouts/year-in-review.html writes from data/year-in-review.yaml: words, events, tracks, stops, tunes.
  Needs assets/js/gamecode.js (PCYOGameCode) and assets/js/snow-globe.js (PCYOSnowGlobe) loaded first. Styles: assets/ananke/css/year-in-review.css.

  Screens: start (arrive by link with ?c=…, or pick a group) → your year (the stops) → a stop (its activity) → the globe.
  Progress is kept in this browser only (localStorage), under the code, or under the group without one.
  Sounds: short clips of our students (static/media) where a tune has one, else notes played with the Web Audio API.
  Videos: clips of our own concerts (static/media) and YouTube embeds (youtube-nocookie.com). Nothing is recorded or
  sent anywhere; progress stays in this browser.
*/
(function () {
  "use strict";

  var root = document.getElementById("yir");
  var dataEl = document.getElementById("yir-data");
  if (!root || !dataEl || !window.PCYOGameCode || !window.PCYOSnowGlobe) return;
  var D = JSON.parse(dataEl.textContent);
  // a stop written as `from: group/stop` is that group's stop, with the fields beside `from` used instead
  Object.keys(D.tracks).forEach(function (k) {
    var t = D.tracks[k];
    if (!t.stops) return;
    t.stops = t.stops.map(function (s) {
      if (!s.from) return s;
      var at = s.from.split("/"), src = D.tracks[at[0]], found = null;
      (src && src.stops || []).forEach(function (x) { if (x.key === at[1]) found = x; });
      var out = {};
      [found || {}, s].forEach(function (o) { for (var f in o) if (f !== "from") out[f] = o[f]; });
      return out;
    });
  });
  var L = D.labels;
  var GC = window.PCYOGameCode;

  var PLAYER_KEY = "pcyo-yir-player-" + D.edition; // the last player on this device
  var COUNT_TOLERANCE = 0.3; // how far from beat ONE (in beats) still counts as "right on"
  var COUNT_TICK_MS = 40;      // how often the count on screen updates
  var RHYTHM_SLACK = 1.25;    // the long notes must be this much longer than the short ones
  var ICICLE_NOTE_SECONDS = 1.4; // how long each open string sounds in the icicle game
  var CLIP_SAFETY_SECONDS = 45;  // a tune clip that hasn't ended by now (stalled download) counts as finished

  // ---------- small helpers ----------

  // h("p", {class: "x"}, "text", child…): an element; attributes starting with "on" become listeners
  function h(tag, attrs) {
    var el = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        var v = attrs[k];
        if (v === null || v === undefined || v === false) return;
        if (k.indexOf("on") === 0) el.addEventListener(k.slice(2), v);
        else if (k === "class") el.className = v;
        else el.setAttribute(k, v === true ? "" : v);
      });
    }
    for (var i = 2; i < arguments.length; i++) add(el, arguments[i]);
    return el;
  }
  function add(el, c) {
    if (c === null || c === undefined || c === false) return;
    if (Array.isArray(c)) c.forEach(function (x) { add(el, x); });
    else el.appendChild(typeof c === "string" || typeof c === "number" ? document.createTextNode(String(c)) : c);
  }
  function show() { // replace the screen, and move focus to its heading for screen readers and keyboards
    root.textContent = "";
    for (var i = 0; i < arguments.length; i++) add(root, arguments[i]);
    var head = root.querySelector("h1, h2");
    if (head) { head.setAttribute("tabindex", "-1"); head.focus(); }
    window.scrollTo(0, 0);
  }
  function load(key, fallback) {
    try { var v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; } catch (e) { return fallback; }
  }
  function save(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* private mode: no saving */ } }
  function forget(key) { try { localStorage.removeItem(key); } catch (e) { /* nothing saved */ } }

  // ---------- sound ----------

  var audio = null;
  function ctx() {
    if (!audio) {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      audio = new AC();
    }
    if (audio.state === "suspended") audio.resume();
    return audio;
  }
  var SEMITONE = { C: -9, D: -7, E: -5, F: -4, G: -2, A: 0, B: 2 };
  function freq(note) { // "F#5" → Hz, A4 = 440
    var m = /^([A-G])(#|b)?(\d)$/.exec(note);
    if (!m) return 440;
    var n = SEMITONE[m[1]] + (m[2] === "#" ? 1 : m[2] === "b" ? -1 : 0) + (Number(m[3]) - 4) * 12;
    return 440 * Math.pow(2, n / 12);
  }
  // a soft bowed-string-like tone at time `at` (seconds on the audio clock)
  function tone(hz, at, seconds, loud) {
    var a = ctx();
    if (!a) return;
    var osc = a.createOscillator(), filter = a.createBiquadFilter(), gain = a.createGain();
    osc.type = "sawtooth";
    osc.frequency.value = hz;
    filter.type = "lowpass";
    filter.frequency.value = Math.min(hz * 4, 3500);
    var peak = loud || 0.18;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(peak, at + 0.04);
    gain.gain.setValueAtTime(peak, at + Math.max(0.05, seconds - 0.08));
    gain.gain.exponentialRampToValueAtTime(0.0001, at + seconds);
    osc.connect(filter); filter.connect(gain); gain.connect(a.destination);
    osc.start(at); osc.stop(at + seconds + 0.02);
  }
  function click(at, accent) { tone(accent ? 1760 : 1175, at, 0.06, accent ? 0.3 : 0.18); }
  // play a tune from data/year-in-review.yaml: its `clip:` (a short recording of our students) when it has one,
  // else its typed `notes:`, which are also the fallback if the clip can't load or play; calls done() at the end
  function playTune(key, done, limit) {
    var t = D.tunes[key];
    if (t && t.clip && !limit) {
      var clip = new Audio(t.clip), finished = false;
      var finish = function () { if (!finished) { finished = true; if (done) done(); } };
      var fallBack = function () { if (!finished) { finished = true; playNotes(key, done, limit); } };
      clip.addEventListener("ended", finish);
      clip.addEventListener("error", fallBack);
      setTimeout(finish, CLIP_SAFETY_SECONDS * 1000); // a stalled clip mustn't leave its button on "Playing…"
      var playing = clip.play();
      if (playing && playing.catch) playing.catch(fallBack);
      return;
    }
    playNotes(key, done, limit);
  }
  function playNotes(key, done, limit) { // the typed notes, played by the browser
    var t = D.tunes[key], a = ctx();
    if (!t || !t.notes || !a) { if (done) done(); return; } // a clip may have no typed notes to fall back on
    var beat = 60 / t.tempo, at = a.currentTime + 0.08;
    var notes = t.notes.trim().split(/\s+/);
    if (limit) notes = notes.slice(0, limit);
    notes.forEach(function (n) {
      var parts = n.split(":"), len = parseFloat(parts[1]) * beat;
      tone(freq(parts[0]), at, len * 0.92);
      at += len;
    });
    if (done) setTimeout(done, (at - a.currentTime) * 1000);
  }
  function applause() { // a short burst of noise for the bow
    var a = ctx();
    if (!a) return;
    var len = a.sampleRate * 1.2, buf = a.createBuffer(1, len, a.sampleRate), d = buf.getChannelData(0);
    for (var i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2) * (Math.random() < 0.3 ? 1 : 0.2);
    var src = a.createBufferSource(), g = a.createGain();
    g.gain.value = 0.25;
    src.buffer = buf; src.connect(g); g.connect(a.destination); src.start();
  }
  function playButton(key, label) {
    var b = h("button", { type: "button", class: "yir-play", onclick: function () {
      b.disabled = true; b.textContent = L.playing;
      playTune(key, function () { b.disabled = false; b.textContent = label || L.play; });
    } }, label || L.play);
    return b;
  }

  // a "Watch ▶" button that loads a YouTube video into `slot` only when tapped (youtube-nocookie.com: nothing from
  // YouTube loads before the tap), then steps aside
  function watchButton(videoId, title, slot) {
    return h("button", { type: "button", class: "yir-link yir-video__watch", onclick: function (e) {
      slot.appendChild(videoFrame(videoId, title));
      e.currentTarget.remove();
    } }, L.watch);
  }
  // a short clip of our own concert (`clip_video: { src, poster, title }`), a file in static/media: nothing loads
  // until it's played (preload none, with a still picture first)
  function concertVideo(clip) {
    return h("video", { class: "yir-concert-video", src: clip.src, poster: clip.poster || null, controls: true,
      playsinline: true, preload: "none", "aria-label": clip.title || L.concert_video });
  }
  function videoFrame(videoId, title) { // a YouTube video, from youtube-nocookie.com
    return h("iframe", { class: "yir-video__frame", title: title, allowfullscreen: "", loading: "lazy",
      src: "https://www.youtube-nocookie.com/embed/" + encodeURIComponent(videoId) + "?rel=0",
      allow: "encrypted-media; picture-in-picture; fullscreen" });
  }

  // ---------- who is playing ----------

  // what a keepsake is called: "A sleigh bell", or "Your cello" for the player's own instrument
  function keepsakeName(key, player) {
    var name = (D.keepsakes || {})[key] || L.keepsake_unknown;
    var ins = player.instrument && D.instruments[player.instrument] ? D.instruments[player.instrument].name.toLowerCase() : L.instrument_unknown;
    return name.replace("{instrument}", ins);
  }
  function trackOf(key) { // a track's own stops, following same_as
    var t = D.tracks[key];
    return t && t.same_as ? D.tracks[t.same_as] : t;
  }
  // a stop or track with `towns: { Sequim: {…}, "Port Angeles": {…} }` uses that town's fields instead of the
  // shared ones, for a player whose code names the town (the towns' concerts had different music).
  // Without a town (no code), the shared fields are used.
  function forTown(item, town) {
    if (!item || !item.towns) return item;
    var out = {}, own = town && item.towns[town];
    [item, own || {}].forEach(function (o) { for (var f in o) if (f !== "towns") out[f] = o[f]; });
    return out;
  }
  function trackFor(player) { // the player's track: their town's stories and favorites, without stops from before
    // they joined or for optional sessions they didn't take part in
    var t = forTown(trackOf(player.track), player.town);
    var out = {};
    for (var f in t) out[f] = t[f];
    var joined = firstConcert(player);
    out.stops = t.stops.map(function (s) { return forTown(s, player.town); }).filter(function (s) {
      return !beforeJoining(s, joined) && !skippedOptional(s, player);
    });
    return out;
  }
  // where a student joined, as far as their code can tell: the place of their first concert in D.events (which
  // lists the year's events in date order), or -1 when we can't tell (no code, or no concerts in it)
  function firstConcert(player) {
    if (!player.code) return -1;
    for (var i = 0; i < D.events.length; i++) if (GC.tookPart(player, D.events[i].bit)) return i;
    return -1;
  }
  function eventPlace(key) {
    for (var i = 0; i < D.events.length; i++) if (D.events[i].key === key) return i;
    return -1;
  }
  // a stop only about optional events (the Holiday Session) that the student's code says they didn't join
  function skippedOptional(stop, player) {
    if (!player.code || !stop.events || !stop.events.length) return false;
    return stop.events.every(function (k) {
      var e = D.events[eventPlace(k)];
      return e && e.optional && !GC.tookPart(player, e.bit);
    });
  }
  // a stop about concerts that all happened before the student's first one (stops with no concerts always stay)
  function beforeJoining(stop, joined) {
    if (joined < 0 || !stop.events || !stop.events.length) return false;
    return stop.events.every(function (k) { var p = eventPlace(k); return p >= 0 && p < joined; });
  }
  function pickerTracks() { // one button per list of stops
    return Object.keys(D.tracks).filter(function (k) { return !D.tracks[k].same_as && !D.tracks[k].picker_hidden; });
  }
  function bitOf(eventKey) {
    for (var i = 0; i < D.events.length; i++) if (D.events[i].key === eventKey) return D.events[i].bit;
    return -1;
  }
  function tookPart(player, stop) { // true, false, or null when we can't know (no code)
    if (!stop.events || !player.code) return null;
    return stop.events.some(function (k) { var b = bitOf(k); return b >= 0 && GC.tookPart(player, b); });
  }
  function progressKey(player) { return "pcyo-yir-" + D.edition + "-" + (player.code || "group-" + player.track); }

  // ---------- screens ----------

  // Families normally arrive from the link in their email (?c=… opens their own year). Without one they
  // pick a group; typing a code is tucked away for anyone who has a code but no link.
  function startScreen(message) {
    var input = h("input", { id: "yir-code", class: "yir-input", type: "text", autocomplete: "off", autocapitalize: "characters",
      spellcheck: "false", placeholder: L.code_placeholder, "aria-describedby": message ? "yir-msg" : null });
    var form = h("form", { class: "yir-code-form", onsubmit: function (e) {
      e.preventDefault();
      openCode(input.value);
    } },
      h("label", { for: "yir-code", class: "yir-label" }, L.code_prompt),
      h("div", { class: "yir-code-row" }, input, h("button", { type: "submit", class: "yir-button" }, L.code_button)));
    var groups = h("div", { class: "yir-groups" }, pickerTracks().map(function (k) {
      return h("button", { type: "button", class: "yir-chip", onclick: function () { begin({ track: k }); } }, D.tracks[k].picker);
    }));
    show(h("section", { class: "yir-start" },
      h("p", { class: "yir-kicker" }, D.subtitle),
      h("h1", { class: "yir-title" }, D.title),
      h("p", { class: "yir-lede" }, D.lede),
      message ? h("p", { id: "yir-msg", class: "yir-msg", role: "alert" }, message) : null,
      h("h2", { class: "yir-subtitle" }, L.pick_group),
      groups,
      h("p", { class: "yir-note" }, L.link_note),
      h("details", { class: "yir-code-details", open: message ? true : null }, h("summary", null, L.code_details), form),
      h("p", { class: "yir-note" }, L.sound_note)));
  }

  function openCode(text) {
    var c;
    try { c = GC.decode(text); } catch (e) { startScreen(e.typo ? L.code_typo : L.code_bad); return; }
    if (c.edition !== D.edition) { startScreen(L.code_old); return; }
    c.code = String(text).toUpperCase().replace(/[^0-9A-Z]/g, "");
    if (!c.track || !trackOf(c.track)) { // the card doesn't say which group: ask, keeping the rest
      show(h("section", { class: "yir-start" }, h("h1", { class: "yir-title" }, L.pick_group),
        h("div", { class: "yir-groups" }, pickerTracks().map(function (k) {
          return h("button", { type: "button", class: "yir-chip", onclick: function () { c.track = k; begin(c); } }, D.tracks[k].picker);
        }))));
      return;
    }
    begin(c);
  }

  function begin(player) {
    save(PLAYER_KEY, player);
    mapScreen(player);
  }

  function badge(player, stop) {
    if (stop.upcoming) return h("span", { class: "yir-badge yir-badge--soon" }, L.coming_up);
    var took = tookPart(player, stop);
    if (took === true) return h("span", { class: "yir-badge yir-badge--played" }, L.you_played);
    if (took === false) return h("span", { class: "yir-badge" }, L.group_played);
    return null;
  }

  function mapScreen(player) {
    var track = trackFor(player), prog = load(progressKey(player), { done: {} });
    var lit = track.stops.filter(function (s) { return prog.done[s.key]; }).length;
    show(h("section", { class: "yir-map" },
      h("p", { class: "yir-kicker" }, D.title + " · " + track.name),
      h("h1", { class: "yir-title" }, L.map_title),
      h("p", { class: "yir-lede" }, L.map_intro),
      h("p", { class: "yir-progress" }, lit + " / " + track.stops.length + " " + L.progress),
      h("ol", { class: "yir-stops" }, track.stops.map(function (s, i) {
        var done = !!prog.done[s.key];
        return h("li", null, h("button", { type: "button", class: "yir-window" + (done ? " yir-window--lit" : ""),
          onclick: function () { stopScreen(player, i); } },
          h("span", { class: "yir-window__icon", "aria-hidden": "true" }, done ? window.PCYOSnowGlobe.icon(s.keepsake, 44, player.instrument) : "❄"),
          h("span", { class: "yir-window__text" },
            h("span", { class: "yir-window__when" }, s.when),
            h("span", { class: "yir-window__title" }, s.title),
            badge(player, s)),
          h("span", { class: "yir-window__state" }, done ? L.done : L.open_stop)));
      })),
      h("div", { class: "yir-actions" },
        h("button", { type: "button", class: "yir-button", onclick: function () { globeScreen(player); } }, L.globe_open),
        // Play again: forget this player's saved progress (lit windows, ticks, favorite, plate name; asks first)
        (lit || prog.favorite || prog.plate || (prog.ticks && Object.keys(prog.ticks).length)) ? h("button", { type: "button", class: "yir-link", onclick: function () {
          if (!window.confirm(L.play_again_confirm)) return;
          forget(progressKey(player)); mapScreen(player);
        } }, L.play_again) : null,
        h("button", { type: "button", class: "yir-link", onclick: function () { forget(PLAYER_KEY); startScreen(); } }, L.change_player))));
  }

  function stopScreen(player, index) {
    var track = trackFor(player), stop = track.stops[index];
    var after = h("div", { class: "yir-after", "aria-live": "polite" });
    function finished() {
      var prog = load(progressKey(player), { done: {} });
      prog.done[stop.key] = true;
      save(progressKey(player), prog);
      var oldRow = root.querySelector(".yir-window-row");
      if (oldRow) oldRow.replaceWith(windowRow(player, track, index)); // the new window lights up
      after.textContent = "";
      add(after, [
        h("p", { class: "yir-keepsake" }, h("span", { class: "yir-keepsake__icon", "aria-hidden": "true" },
          window.PCYOSnowGlobe.icon(stop.keepsake, 64, player.instrument)), h("span", null, L.keepsake.replace("{name}", keepsakeName(stop.keepsake, player)))),
        stop.activity.then ? h("p", { class: "yir-then" }, stop.activity.then) : null,
        h("div", { class: "yir-actions" },
          index + 1 < track.stops.length
            ? h("button", { type: "button", class: "yir-button", onclick: function () { stopScreen(player, index + 1); } }, L.next)
            : h("button", { type: "button", class: "yir-button", onclick: function () { globeScreen(player); } }, L.globe_open),
          h("button", { type: "button", class: "yir-link", onclick: function () { mapScreen(player); } }, L.back))]);
    }
    var make = ACTIVITIES[stop.activity.kind];
    show(h("section", { class: "yir-stop" },
      h("div", { class: "yir-stop__top" },
        h("button", { type: "button", class: "yir-link", onclick: function () { mapScreen(player); } }, "← " + L.back),
        windowRow(player, track, index)),
      h("p", { class: "yir-kicker" }, stop.when),
      h("h1", { class: "yir-title" }, stop.title),
      badge(player, stop),
      h("p", { class: "yir-lede" }, stop.story),
      stop.photo ? stopPhoto(stop.photo) : null,
      make ? make(stop.activity, player, finished) : null,
      after));
  }

  // the row of little windows at the top of a stop: one per stop, lit when done, this one outlined
  function windowRow(player, track, index) {
    var prog = load(progressKey(player), { done: {} });
    var lit = track.stops.filter(function (s) { return prog.done[s.key]; }).length;
    return h("div", { class: "yir-window-row", role: "img",
      "aria-label": L.window_row.replace("{lit}", lit).replace("{all}", track.stops.length) },
      track.stops.map(function (s, i) {
        return h("span", { class: "yir-window-row__pane" + (prog.done[s.key] ? " yir-window-row__pane--lit" : "") +
          (i === index ? " yir-window-row__pane--here" : "") });
      }));
  }

  // a concert photo under the story (`photo: { src, alt }`): a file in static/media, with words for screen readers
  function stopPhoto(photo) {
    return h("img", { class: "yir-stop__photo", src: photo.src, alt: photo.alt || "", loading: "lazy" });
  }

  function globeScreen(player) {
    var track = trackFor(player), key = progressKey(player), prog = load(key, { done: {} });
    var done = track.stops.filter(function (s) { return prog.done[s.key]; });
    var plate = function () {
      var name = (prog.plate || "").trim();
      return name || track.name;
    };
    var opts = { items: done.map(function (s) { return s.keepsake; }), instrument: player.instrument, windows: track.stops.length, lit: done.length,
      seed: player.code || "group-" + player.track, plate: plate() };
    var canvas = h("canvas", { class: "yir-globe-canvas", role: "img",
      "aria-label": L.globe_title + ": " + done.length + " / " + track.stops.length + " " + L.progress });
    var favLine = h("p", { class: "yir-card__fav" }, prog.favorite ? favText(prog.favorite) : "");
    var choices = (track.favorites || []).concat(D.favorites || []);
    function pickFavorite(f) {
      prog.favorite = f; save(key, prog);
      favs.querySelectorAll("button").forEach(function (b) { b.setAttribute("aria-pressed", b.textContent === f ? "true" : "false"); });
      favLine.textContent = f ? favText(f) : "";
    }
    var favs = h("div", { class: "yir-choices" }, choices.map(function (f) {
      return h("button", { type: "button", class: "yir-chip", "aria-pressed": prog.favorite === f ? "true" : "false", onclick: function () {
        favOwn.value = ""; pickFavorite(f);
      } }, f);
    }));
    var favOwn = h("input", { id: "yir-fav-own", class: "yir-input yir-input--words", maxlength: "40", autocomplete: "off",
      value: prog.favorite && choices.indexOf(prog.favorite) < 0 ? prog.favorite : "",
      oninput: function () { pickFavorite(favOwn.value.trim()); } });
    var plateInput = h("input", { id: "yir-plate", class: "yir-input yir-input--words", maxlength: "24", autocomplete: "off", value: prog.plate || "",
      oninput: function () { prog.plate = plateInput.value; save(key, prog); live.update({ plate: plate() }); } });
    var shared = h("div", { class: "yir-shared", "aria-live": "polite" });
    var shareBtn = h("button", { type: "button", class: "yir-button", onclick: function () { shareGlobe(); } }, L.share_globe);
    var sharedUrl = null; // the shared picture's temporary link, released when a new one is made

    function favText(f) { return L.favorite_line.replace("{fav}", f); }
    function cardOpts() {
      var name = (prog.plate || "").trim();
      return { items: opts.items, instrument: opts.instrument, windows: opts.windows, lit: opts.lit, seed: opts.seed, plate: plate(),
        kicker: D.subtitle, title: name ? L.card_title_named.replace("{name}", name) : L.card_title,
        lines: [L.card_stops.replace("{n}", done.length).replace("{m}", track.stops.length).replace("{group}", track.name)]
          .concat(prog.favorite ? [favText(prog.favorite)] : []),
        footer: L.card_footer };
    }
    function shareGlobe() {
      shareBtn.disabled = true;
      var ready = document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();
      ready.then(function () { return window.PCYOSnowGlobe.card(cardOpts()); }).then(function (blob) {
        shareBtn.disabled = false;
        if (!blob) return;
        var file = new File([blob], "pcyo-snow-globe-" + D.edition + ".png", { type: "image/png" });
        var data = { files: [file], title: L.card_title, text: L.share_text };
        if (navigator.canShare && navigator.canShare(data)) {
          navigator.share(data).catch(function () { /* closed without sharing */ });
          return;
        }
        // no share sheet (most computers): show the picture with a download link
        if (sharedUrl) URL.revokeObjectURL(sharedUrl); // the last picture's link isn't needed any more
        var url = sharedUrl = URL.createObjectURL(blob);
        shared.textContent = "";
        add(shared, [
          h("img", { class: "yir-shared__img", src: url, alt: L.card_title }),
          h("p", { class: "yir-note" }, L.share_hold),
          h("a", { class: "yir-button", href: url, download: file.name }, L.share_download)]);
      }).catch(function () { shareBtn.disabled = false; });
    }

    show(h("section", { class: "yir-end" },
      h("button", { type: "button", class: "yir-link", onclick: function () { live.stop(); mapScreen(player); } }, "← " + L.back),
      h("div", { class: "yir-card" },
        h("p", { class: "yir-kicker" }, D.subtitle + " · " + track.name),
        h("h1", { class: "yir-title" }, L.globe_title),
        canvas,
        h("p", { class: "yir-progress" }, done.length + " / " + track.stops.length + " " + L.progress),
        favLine,
        h("p", { class: "yir-note" }, D.looking_ahead)),
      h("div", { class: "yir-actions" },
        h("button", { type: "button", class: "yir-button", onclick: function () { window.PCYOSnowGlobe.chime(); live.shake(); } }, L.globe_shake),
        shareBtn),
      shared,
      h("h2", { class: "yir-subtitle" }, L.favorite_q),
      favs,
      h("label", { class: "yir-label", for: "yir-fav-own" }, L.favorite_own),
      favOwn,
      h("label", { class: "yir-label", for: "yir-plate" }, L.plate_label),
      plateInput,
      h("p", { class: "yir-note" }, L.plate_note),
      h("div", { class: "yir-actions" }, h("button", { type: "button", class: "yir-link", onclick: function () { window.print(); } }, L.print_card))));
    var live = window.PCYOSnowGlobe.mount(canvas, opts);
  }

  // ---------- activities: each takes its data, the player and done(), and returns its element ----------

  function feedback() { return h("p", { class: "yir-feedback", role: "status" }); }

  var ACTIVITIES = {
    quiz: function (a, player, done) {
      var fb = feedback(), videoSlot = h("div", { class: "yir-video__slot" });
      return h("div", { class: "yir-activity" },
        a.video ? watchButton(a.video, a.video_title || L.watch, videoSlot) : null, // a video to watch first, if any
        videoSlot,
        a.clip_video ? concertVideo(a.clip_video) : null, // or a clip of our own concert
        h("h2", { class: "yir-subtitle" }, a.question),
        h("div", { class: "yir-choices" }, a.choices.map(function (c) {
          // a choice may show a picture above its words (`picture:`, a file under static/images/game/)
          return h("button", { type: "button", class: "yir-choice" + (c.picture ? " yir-choice--picture" : ""), onclick: function (e) {
            fb.textContent = c.feedback || "";
            if (c.correct) {
              e.currentTarget.classList.add("yir-choice--right");
              disableAll(e.currentTarget.parentNode);
              if (c.sound === "applause") applause();
              done();
            } else e.currentTarget.classList.add("yir-choice--wrong");
          } }, c.picture ? h("img", { class: "yir-choice__picture", src: c.picture, alt: "" }) : null, c.label);
        })),
        fb);
    },

    // Pick your favorite: no wrong answers. Each piece is a choice, with a ♪ button for a bit of its tune if it has
    // `tune:`, and its YouTube video: shown open when the activity says `videos_open: true`, else behind Watch ▶.
    favorite: function (a, player, done) {
      var fb = feedback();
      var rows = a.choices.map(function (c) {
        var videoSlot = h("div", { class: "yir-video__slot" }), watch = null;
        var videoTitle = L.video_title.replace("{piece}", c.label).replace("{composer}", c.composer || "");
        if (c.video && a.videos_open) videoSlot.appendChild(videoFrame(c.video, videoTitle));
        else if (c.video) watch = watchButton(c.video, videoTitle, videoSlot);
        var play = c.tune ? playButton(c.tune, "") : null;
        if (play) play.setAttribute("aria-label", L.play_bit.replace("{piece}", c.label));
        var pick = h("button", { type: "button", class: "yir-choice", "aria-pressed": "false", onclick: function () {
          rows.forEach(function (r) { r.pick.setAttribute("aria-pressed", "false"); });
          pick.setAttribute("aria-pressed", "true");
          fb.textContent = L.favorite_picked.replace("{piece}", c.label);
          done();
        } }, c.label, c.composer ? h("span", { class: "yir-fav__composer" }, c.composer) : null);
        return { pick: pick, el: h("div", { class: "yir-fav__row" }, play, pick, watch, videoSlot) };
      });
      return h("div", { class: "yir-activity" },
        h("h2", { class: "yir-subtitle" }, a.question),
        h("div", { class: "yir-fav" }, rows.map(function (r) { return r.el; })),
        fb);
    },

    listen: function (a, player, done) {
      var fb = feedback();
      return h("div", { class: "yir-activity" },
        playButton(a.tune, L.listen),
        h("h2", { class: "yir-subtitle" }, a.question),
        h("div", { class: "yir-choices" }, a.choices.map(function (c) {
          return h("button", { type: "button", class: "yir-choice", onclick: function (e) {
            fb.textContent = c.feedback || "";
            if (c.correct) { e.currentTarget.classList.add("yir-choice--right"); disableAll(e.currentTarget.parentNode); done(); }
            else e.currentTarget.classList.add("yir-choice--wrong");
          } }, c.label);
        })),
        fb);
    },

    // Listen, then tap the rhythm: each tap wakes a snowman. The long notes have to be longer than the short ones.
    rhythm: function (a, player, done) {
      var fb = feedback(), taps = [];
      // each snowman's size is its note's length: little ones for "ta-ka", big ones for "stop"
      var shortest = Math.min.apply(null, a.beats || [1]);
      var men = a.syllables.map(function (s, i) {
        var long = a.beats && a.beats[i] > shortest;
        return h("span", { class: "yir-snowman" + (long ? " yir-snowman--long" : " yir-snowman--short") },
          h("span", { class: "yir-snowman__face", "aria-hidden": "true" }, "⛄"), h("span", null, s));
      });
      var pad = h("button", { type: "button", class: "yir-pad", onclick: tap }, L.tap_here);
      // right when the notes the YAML calls long (their `beats` over the shortest) were tapped longer, on average,
      // than the short ones, by RHYTHM_SLACK
      function rhythmIsRight(gaps) {
        var longGaps = [], shortGaps = [];
        gaps.forEach(function (gap, note) { (a.beats && a.beats[note] > shortest ? longGaps : shortGaps).push(gap); });
        if (!longGaps.length || !shortGaps.length) return true; // an even rhythm: any steady taps will do
        var average = function (list) { return list.reduce(function (sum, x) { return sum + x; }, 0) / list.length; };
        return average(longGaps) > average(shortGaps) * RHYTHM_SLACK;
      }
      var tapNote = a.tap_note || "A4"; // every tap plays one pitch, little and big snowmen alike (the activity's `tap_note`)
      function tap() {
        var a2 = ctx(), now = a2 ? a2.currentTime : performance.now() / 1000;
        if (a2) tone(freq(tapNote), now, 0.12);
        taps.push(now);
        men[taps.length - 1].classList.add("yir-snowman--awake");
        if (taps.length < men.length) return;
        var gaps = [];
        for (var i = 1; i < taps.length; i++) gaps.push(taps[i] - taps[i - 1]);
        // gaps[i] is how long note i was held (the time to the next tap); the last note has no gap
        if (rhythmIsRight(gaps)) { fb.textContent = L.celebrate; pad.disabled = true; done(); }
        else { fb.textContent = L.try_again + ": " + a.syllables.join(" "); taps = []; men.forEach(function (m) { m.classList.remove("yir-snowman--awake"); }); }
      }
      return h("div", { class: "yir-activity" },
        playButton(a.tune, L.listen),
        h("div", { class: "yir-snowmen" }, men),
        pad, fb);
    },

    // Hear each open string of the player's instrument (asked if the card didn't say), then answer.
    strings: function (a, player, done) {
      var box = h("div", { class: "yir-activity" });
      function draw(instrKey) {
        var ins = D.instruments[instrKey], fb = feedback();
        box.textContent = "";
        add(box, [
          h("p", { class: "yir-label" }, ins.name + ": " + L.tap_string),
          h("div", { class: "yir-strings" }, ins.strings.map(function (n) {
            return h("button", { type: "button", class: "yir-string", onclick: function () { var c = ctx(); if (c) tone(freq(n), c.currentTime, 1.2, 0.22); } },
              h("span", { class: "yir-string__name" }, n.replace(/\d$/, "")));
          })),
          h("h2", { class: "yir-subtitle" }, a.question),
          h("div", { class: "yir-choices" }, ins.strings.map(function (n, i) {
            return h("button", { type: "button", class: "yir-choice", onclick: function (e) {
              if (i === a.answer) { e.currentTarget.classList.add("yir-choice--right"); fb.textContent = L.celebrate + " " + n.replace(/\d$/, ""); disableAll(e.currentTarget.parentNode); done(); }
              else { e.currentTarget.classList.add("yir-choice--wrong"); fb.textContent = L.try_again; }
            } }, n.replace(/\d$/, ""));
          })),
          fb]);
      }
      if (player.instrument && D.instruments[player.instrument]) draw(player.instrument);
      else add(box, [h("h2", { class: "yir-subtitle" }, L.instrument_q), h("div", { class: "yir-choices" }, Object.keys(D.instruments).map(function (k) {
        return h("button", { type: "button", class: "yir-chip", onclick: function () { draw(k); } }, D.instruments[k].name);
      }))]);
      return box;
    },

    // Open-String Icicles: hear one open string of your instrument, then tap its icicle; light all of them.
    // The instrument comes from the code, or the player picks it. Icicles go thickest (lowest) to thinnest.
    icicles: function (a, player, done) {
      var box = h("div", { class: "yir-activity" });
      function play(note) { var c = ctx(); if (c) tone(freq(note), c.currentTime, ICICLE_NOTE_SECONDS, 0.22); }
      function start(instrumentKey) {
        var instrument = D.instruments[instrumentKey], fb = feedback(), found = {}, asked = null;
        var icicles = instrument.strings.map(function (note, place) {
          var icicle = h("button", { type: "button", class: "yir-icicle yir-icicle--" + place,
            "aria-label": L.icicle_label.replace("{note}", note.replace(/\d$/, "")), onclick: function () {
              play(note);
              if (!asked) { fb.textContent = L.icicle_first; return; }
              if (note !== asked) { fb.textContent = L.icicle_wrong; return; }
              found[note] = true; asked = null; icicle.classList.add("yir-icicle--lit"); icicle.disabled = true;
              var left = instrument.strings.filter(function (n) { return !found[n]; }).length;
              fb.textContent = left ? L.icicle_right : L.icicle_all;
              if (!left) { hear.disabled = true; done(); }
            } }, h("span", { class: "yir-icicle__name" }, note.replace(/\d$/, "")));
          return icicle;
        });
        var hear = h("button", { type: "button", class: "yir-play", onclick: function () {
          var left = instrument.strings.filter(function (n) { return !found[n]; });
          if (!asked) asked = left[Math.floor(Math.random() * left.length)];
          play(asked); fb.textContent = L.icicle_which;
        } }, L.icicle_hear);
        box.textContent = "";
        add(box, [h("p", { class: "yir-label" }, instrument.name + ": " + (a.question || L.icicle_intro)),
          hear, h("div", { class: "yir-icicles" }, icicles), fb]);
      }
      if (player.instrument && D.instruments[player.instrument]) start(player.instrument);
      else add(box, [h("h2", { class: "yir-subtitle" }, L.instrument_q), h("div", { class: "yir-choices" }, Object.keys(D.instruments).map(function (k) {
        return h("button", { type: "button", class: "yir-chip", onclick: function () { start(k); } }, D.instruments[k].name);
      }))]);
      return box;
    },

    // Tap a piece, then its composer.
    match: function (a, player, done) {
      var fb = feedback(), picked = null, matched = 0;
      var pieces = a.pairs.map(function (p) {
        var btn = h("button", { type: "button", class: "yir-choice", "aria-pressed": "false", onclick: function () {
          if (btn.disabled) return;
          pieces.forEach(function (x) { x.btn.setAttribute("aria-pressed", "false"); });
          btn.setAttribute("aria-pressed", "true"); picked = p;
        } }, p.piece);
        return { p: p, btn: btn, row: h("div", { class: "yir-match__row" }, p.tune ? playButton(p.tune) : null, btn) };
      });
      var names = a.pairs.map(function (p) { return p.composer; }).concat(a.extra || []).sort();
      var composers = h("div", { class: "yir-choices" }, names.map(function (n) {
        return h("button", { type: "button", class: "yir-chip", onclick: function (e) {
          if (!picked) return;
          if (picked.composer === n) {
            var row = pieces.filter(function (x) { return x.p === picked; })[0];
            row.btn.textContent = picked.piece + " · " + n; row.btn.disabled = true; row.btn.classList.add("yir-choice--right");
            e.currentTarget.disabled = true; picked = null; matched++; fb.textContent = L.match_right;
            if (matched === a.pairs.length) done();
          } else fb.textContent = L.try_again;
        } }, n);
      }));
      return h("div", { class: "yir-activity" },
        h("div", { class: "yir-match" }, pieces.map(function (x) { return x.row; })),
        composers, fb);
    },

    // An acrostic: type each clue's answer; the first letters, top to bottom, spell the hidden word. "Show a letter"
    // fills in the next letter, so nobody gets stuck.
    acrostic: function (a, player, done) {
      var fb = feedback(), solved = 0;
      var rows = a.clues.map(function (item, place) {
        var answer = item.answer.toUpperCase(), id = "yir-acrostic-" + place;
        var letter = h("span", { class: "yir-acrostic__letter", "aria-hidden": "true" }, "?");
        var input = h("input", { id: id, class: "yir-input yir-acrostic__input", type: "text", maxlength: String(answer.length),
          autocomplete: "off", autocapitalize: "characters", spellcheck: "false", oninput: check });
        var hint = h("button", { type: "button", class: "yir-link", "aria-label": L.acrostic_hint_for.replace("{clue}", item.clue),
          onclick: function () { input.value = answer.slice(0, lettersRight() + 1); check(); } }, L.acrostic_hint);
        function typed() { return input.value.trim().toUpperCase(); }
        function lettersRight() { // how many letters from the start are right so far
          var count = 0;
          while (count < answer.length && typed()[count] === answer[count]) count++;
          return count;
        }
        function check() {
          if (input.disabled) return; // already solved
          if (typed() !== answer) { fb.textContent = typed().length === answer.length ? L.acrostic_wrong : ""; return; }
          input.value = answer; input.disabled = true; hint.hidden = true;
          letter.textContent = answer[0]; letter.classList.add("yir-acrostic__letter--lit");
          solved++;
          if (solved < a.clues.length) fb.textContent = L.acrostic_right.replace("{letter}", answer[0]);
          else { fb.textContent = a.solved; done(); }
        }
        return h("li", { class: "yir-acrostic__row" }, letter,
          h("div", { class: "yir-acrostic__clue" },
            h("label", { for: id }, item.clue + " (" + L.acrostic_letters.replace("{n}", answer.length) + ")"),
            h("div", { class: "yir-acrostic__answer" }, input, hint)));
      });
      return h("div", { class: "yir-activity" }, h("h2", { class: "yir-subtitle" }, a.question),
        h("ol", { class: "yir-acrostic" }, rows), fb);
    },

    // Tick each practice step for each piece; remembered on this device.
    checklist: function (a, player, done) {
      var key = progressKey(player), prog = load(key, { done: {} });
      prog.ticks = prog.ticks || {};
      var boxes = [];
      function check() { if (boxes.every(function (b) { return b.checked; })) done(); }
      var lists = a.pieces.map(function (piece, i) {
        return h("fieldset", { class: "yir-checklist" }, h("legend", null, piece), a.steps.map(function (step, j) {
          var id = "yir-tick-" + i + "-" + j, k = i + "-" + j;
          var cb = h("input", { type: "checkbox", id: id, checked: !!prog.ticks[k], onchange: function () {
            prog = load(key, { done: {} }); prog.ticks = prog.ticks || {}; prog.ticks[k] = cb.checked; save(key, prog); check();
          } });
          boxes.push(cb);
          return h("div", { class: "yir-check" }, cb, h("label", { for: id }, step));
        }));
      });
      setTimeout(check, 0);
      return h("div", { class: "yir-activity" }, lists, a.note ? h("p", { class: "yir-note" }, a.note) : null);
    },

    // The intro: `measures` measures of clicks (ONE is louder), then tap "Come in!" on the next beat ONE.
    count_in: function (a, player, done) {
      var fb = feedback(), countEl = h("p", { class: "yir-count", "aria-live": "off" }, "");
      var showCount = h("input", { type: "checkbox", id: "yir-show-count", checked: true });
      var target = 0, running = false, timer = null, beat = 60 / a.tempo;
      var come = h("button", { type: "button", class: "yir-pad", disabled: true, onclick: function () {
        var c = ctx(); if (!c || !running) return;
        // Judge the tap against when the beat is heard, not when it was scheduled: speakers and
        // Bluetooth play the clicks a little after the audio clock's time (outputLatency, in seconds).
        var heardTarget = target + (c.outputLatency || 0);
        var off = (c.currentTime - heardTarget) / beat;
        running = false; clearTimeout(timer); come.disabled = true; countEl.textContent = "";
        if (Math.abs(off) <= COUNT_TOLERANCE) { fb.textContent = L.right_on; tone(freq("D4"), c.currentTime, 1, 0.25); done(); }
        else fb.textContent = missText(off);
        startBtn.textContent = L.restart;
      } }, L.come_in);
      // what to say after a miss: near misses get the short line; a whole beat or more says by how much,
      // because the usual miss is coming in on a ONE that is still part of the count-in
      function missText(offBeats) {
        var wholeBeats = Math.round(Math.abs(offBeats));
        if (wholeBeats < 1) return offBeats < 0 ? L.too_early : L.too_late;
        return (offBeats < 0 ? L.early_by : L.late_by).replace("{beats}", wholeBeats).replace("{measures}", a.measures);
      }
      var startBtn = h("button", { type: "button", class: "yir-button", onclick: function () {
        var c = ctx(); if (!c) return;
        var t0 = c.currentTime + 0.3, n = a.beats_per_measure * a.measures;
        for (var i = 0; i < n; i++) click(t0 + i * beat, i % a.beats_per_measure === 0);
        target = t0 + n * beat; running = true; come.disabled = false; fb.textContent = "";
        (function tick() { // show the count as it goes (only when wanted)
          var b = Math.floor((c.currentTime - t0) / beat);
          countEl.textContent = !showCount.checked || b < 0 ? "" : b < n ? String(b % a.beats_per_measure + 1) : "!";
          if (running && c.currentTime < target + beat + (c.outputLatency || 0)) timer = setTimeout(tick, COUNT_TICK_MS);
          else if (running) { running = false; come.disabled = true; fb.textContent = L.too_late; startBtn.textContent = L.restart; }
        })();
      } }, L.start);
      return h("div", { class: "yir-activity" },
        h("p", { class: "yir-note" }, L.count_how.replace("{measures}", a.measures)),
        countEl,
        h("div", { class: "yir-actions" }, startBtn, come),
        h("div", { class: "yir-check" }, showCount, h("label", { for: "yir-show-count" }, L.show_count)),
        fb);
    }
  };

  function disableAll(container) { container.querySelectorAll("button").forEach(function (b) { b.disabled = true; }); }

  // ---------- start ----------

  var fromLink = GC.codeFromPage();
  if (fromLink) openCode(fromLink);
  else {
    var last = load(PLAYER_KEY, null);
    if (last && last.track && trackOf(last.track)) mapScreen(last);
    else startScreen();
  }
})();
