/*
  The year-in-review game at /current-students/year-in-review/ ("Snow Globe Season"). Draws everything from the JSON that
  layouts/year-in-review.html writes from data/year-in-review.yaml: words, events, tracks, stops, tunes.
  Needs assets/js/gamecode.js (PCYOGameCode) and assets/js/snow-globe.js (PCYOSnowGlobe) loaded first. Styles: assets/ananke/css/year-in-review.css.

  Screens: start (arrive by link with ?c=…, or pick a group) → your year (the stops) → a stop (its activity) → the globe.
  More Games (moreScreen) has every class's games; it opens once all the windows are lit, or at
  /current-students/year-in-review/?more, and each
  game has its own link (?more=snowman-rhythm).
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
  var CHIME_GAP_SECONDS = 0.11, CHIME_RING_SECONDS = 0.9, CHIME_LOUDNESS = 0.25; // the sound for coming in right on ONE
  var PHONE_SHAKE_FORCE = 14, PHONE_SHAKE_PAUSE_MS = 1200; // a real shake in m/s², gravity left out; walking is gentler
  var COUNT_TICK_MS = 40;      // how often the count on screen updates
  var RHYTHM_SLACK = 1.25;    // the long notes must be this much longer than the short ones
  var STRING_NOTE_SECONDS = 1.2; // how long an open string sounds when it's tapped
  var ICICLE_NOTE_SECONDS = 1.4; // how long each open string sounds in the icicle game
  var BIRD_NOTE_SECONDS = 0.7, BIRD_NOTE_BRIGHTEST = 700; // Bird Prints: how long a note sounds, and its filter's floor in Hz
  var SURPRISE_PIN_PX = 128;  // the pin on the surprise window (shown at this size by .yir-surprise__pin)
  var YOUTUBE = "https://www.youtube-nocookie.com";
  var PLUCK_WAIT_MS = 4000, PLUCK_RING_SECONDS = 0.5; // a plucked tune: how long to wait for its notes, and let the last one ring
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
    stopSound();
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
  // `brightest`: the least the tone's filter lets through, so a phone's small speaker can play very low notes
  function tone(hz, at, seconds, loud, brightest) {
    var a = ctx();
    if (!a) return;
    var osc = a.createOscillator(), filter = a.createBiquadFilter(), gain = a.createGain();
    osc.type = "sawtooth";
    osc.frequency.value = hz;
    filter.type = "lowpass";
    filter.frequency.value = Math.max(brightest || 0, Math.min(hz * 4, 3500));
    var peak = loud || 0.18;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(peak, at + 0.04);
    gain.gain.setValueAtTime(peak, at + Math.max(0.05, seconds - 0.08));
    gain.gain.exponentialRampToValueAtTime(0.0001, at + seconds);
    osc.connect(filter); filter.connect(gain); gain.connect(output());
    osc.start(at); osc.stop(at + seconds + 0.02);
  }
  // one note of an instrument: a real plucked string where we have recordings (violin_notes in the data), else our own tone
  function hasRecordings(kind) { return D.violin_notes.instruments.indexOf(kind) >= 0; }
  function readyNotes(kind) { if (hasRecordings(kind)) window.PCYOViolinNotes.prepare(D.violin_notes); }
  function playNote(kind, hz, seconds, loud, brightest) {
    var a = ctx();
    if (!a || (hasRecordings(kind) && window.PCYOViolinNotes.play(a, hz, output()))) return;
    tone(hz, a.currentTime, seconds, loud, brightest);
  }
  // "You got it!": quick notes going up (violin_notes.win in the data), so it can't be taken for a buzzer. They're Case's
  // plucked violin notes, or computer bells when the recordings haven't loaded.
  function chime(at) {
    var a = ctx();
    if (!a) return;
    D.violin_notes.win.forEach(function (note, i) {
      var starts = at + i * CHIME_GAP_SECONDS;
      if (window.PCYOViolinNotes.play(a, freq(note), output(), starts, true)) return;
      var bell = a.createOscillator(), gain = a.createGain();
      bell.type = "sine";
      bell.frequency.value = freq(note);
      gain.gain.setValueAtTime(0.0001, starts);
      gain.gain.exponentialRampToValueAtTime(CHIME_LOUDNESS, starts + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, starts + CHIME_RING_SECONDS); // rings and fades, like a bell
      bell.connect(gain); gain.connect(output());
      bell.start(starts); bell.stop(starts + CHIME_RING_SECONDS);
    });
  }
  function click(at, accent) { tone(accent ? 1760 : 1175, at, 0.06, accent ? 0.3 : 0.18); }
  // ---------- one thing plays at a time, and everything can be stopped ----------
  // All the game's sounds go through output(). Music (a tune, the count-in, Bird Prints' Show me) starts with
  // startSound(whenStopped); stopSound() silences everything and calls whenStopped, whether the music ended by itself,
  // its Stop button was pressed, other music started, or the family went to another screen (show() calls it).
  var outlet = null, onStop = null;
  var STOP_FADE_SECONDS = 0.015, STOP_CLEANUP_MS = 150; // a very quick fade, so stopping doesn't click
  function output() {
    if (!outlet) { outlet = ctx().createGain(); outlet.connect(audio.destination); }
    return outlet;
  }
  function stopSound() {
    var last = outlet, after = onStop;
    outlet = null; onStop = null;
    if (last) {
      last.gain.setTargetAtTime(0, audio.currentTime, STOP_FADE_SECONDS);
      setTimeout(function () { last.disconnect(); }, STOP_CLEANUP_MS);
    }
    if (after) after();
  }
  function startSound(whenStopped) { stopSound(); pauseVideos(); onStop = whenStopped; }
  function pauseVideos(except) { // our concert clips, and any YouTube video that's open (`except`: one that may go on)
    root.querySelectorAll("video").forEach(function (video) { if (video !== except) video.pause(); });
    root.querySelectorAll(".yir-video__frame").forEach(function (frame) {
      if (frame !== except) tellYouTube(frame, { event: "command", func: "pauseVideo", args: [] });
    });
  }
  // YouTube's players say when they start, once asked to ("listening"); then whatever else is playing makes way
  var YOUTUBE_PLAYING = 1;
  function tellYouTube(frame, message) { if (frame.contentWindow) frame.contentWindow.postMessage(JSON.stringify(message), YOUTUBE); }
  window.addEventListener("message", function (e) {
    if (e.origin !== YOUTUBE) return;
    var news;
    try { news = JSON.parse(e.data); } catch (err) { return; }
    if (!news || !news.info || news.info.playerState === undefined) return;
    root.querySelectorAll(".yir-video__frame").forEach(function (frame) {
      if (frame.contentWindow !== e.source) return;
      var plays = news.info.playerState === YOUTUBE_PLAYING, started = plays && !frame.dataset.plays;
      frame.dataset.plays = plays ? "yes" : "";
      if (started) videoStarted(frame);
    });
  });
  function videoStarted(video) { stopSound(); pauseVideos(video); }

  // play a tune from data/year-in-review.yaml: its `clip:` (a short recording) when it has one, else its typed
  // `notes:`, which are also the fallback if the clip can't load or play; calls done() when it ends or is stopped
  function playTune(key, done) {
    var t = D.tunes[key], clip = null, timer = null, stopped = false;
    startSound(function () {
      stopped = true; clearTimeout(timer);
      if (clip) clip.pause();
      done();
    });
    function playNotes() { // the typed notes, played by the browser
      var a = ctx();
      if (stopped) return;
      clearTimeout(timer); timer = clip = null;
      if (!t || !t.notes || !a) { stopSound(); return; } // a clip may have no typed notes to fall back on
      var beat = 60 / t.tempo, at = a.currentTime + 0.08;
      t.notes.trim().split(/\s+/).forEach(function (n) {
        var parts = n.split(":"), len = parseFloat(parts[1]) * beat;
        if (!t.plucked || !window.PCYOViolinNotes.play(a, freq(parts[0]), output(), at)) tone(freq(parts[0]), at, len * 0.92);
        at += len;
      });
      timer = setTimeout(stopSound, (at - a.currentTime + (t.plucked ? PLUCK_RING_SECONDS : 0)) * 1000);
    }
    if (t && t.plucked) { // wait for the recorded notes, but not for long: without them it plays the computer's tones
      ctx(); // wakes the sound while we're still inside the tap
      timer = setTimeout(playNotes, PLUCK_WAIT_MS);
      var asked = timer;
      window.PCYOViolinNotes.prepare(D.violin_notes).then(function () { if (timer === asked) playNotes(); });
      return;
    }
    if (!t || !t.clip) { playNotes(); return; }
    clip = new Audio(t.clip);
    clip.addEventListener("ended", function () { if (!stopped) stopSound(); });
    var failed = false, fallBack = function () { if (!failed) { failed = true; playNotes(); } };
    clip.addEventListener("error", fallBack);
    timer = setTimeout(stopSound, CLIP_SAFETY_SECONDS * 1000); // a stalled clip mustn't leave its button on Stop
    var starting = clip.play();
    if (starting && starting.catch) starting.catch(fallBack);
  }
  function applause() { // a short burst of noise for the bow
    var a = ctx();
    if (!a) return;
    var len = a.sampleRate * 1.2, buf = a.createBuffer(1, len, a.sampleRate), d = buf.getChannelData(0);
    for (var i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2) * (Math.random() < 0.3 ? 1 : 0.2);
    var src = a.createBufferSource(), g = a.createGain();
    g.gain.value = 0.25;
    src.buffer = buf; src.connect(g); g.connect(output()); src.start();
  }
  // ♪ Play, which turns into ■ Stop while its tune plays. `spoken`: what a screen reader calls it, when the label isn't enough
  function playButton(key, label, spoken) {
    var playing = false;
    if (D.tunes[key] && D.tunes[key].plucked) window.PCYOViolinNotes.prepare(D.violin_notes); // so it can start right away
    var b = h("button", { type: "button", class: "yir-play", onclick: function () {
      if (playing) { stopSound(); return; }
      look(true);
      playTune(key, function () { look(false); });
    } });
    function look(on) {
      playing = on;
      b.classList.toggle("yir-play--playing", on);
      b.textContent = on ? L.stop : label || L.play;
      if (spoken) b.setAttribute("aria-label", on ? L.stop : spoken);
    }
    look(false);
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
      playsinline: true, preload: "none", onplay: function (e) { videoStarted(e.currentTarget); }, "aria-label": clip.title || L.concert_video });
  }
  function videoFrame(videoId, title) { // a YouTube video, from youtube-nocookie.com
    return h("iframe", { class: "yir-video__frame", title: title, allowfullscreen: "", loading: "lazy",
      onload: function (e) { tellYouTube(e.currentTarget, { event: "listening" }); },
      src: YOUTUBE + "/embed/" + encodeURIComponent(videoId) + "?rel=0&enablejsapi=1", // enablejsapi: so the page can pause it
      allow: "encrypted-media; picture-in-picture; fullscreen" });
  }

  // ---------- who is playing ----------

  // what a keepsake is called: "A sleigh bell", or "Your cello" for the player's own instrument
  function keepsakeName(key, player) {
    var name = (D.keepsakes || {})[key] || L.keepsake_unknown;
    var own = instrumentOf(player), ins = D.instruments[own] ? D.instruments[own].name.toLowerCase() : L.instrument_unknown;
    return name.replace("{instrument}", ins);
  }
  // the player's instrument: from their code, their track (`plays:`), or the one they picked in Bird Prints (kept
  // with their progress)
  function instrumentOf(player) { return player.instrument || trackPlays(player) || load(progressKey(player), {}).instrument || ""; }
  function trackPlays(player) { var t = trackOf(player.track); return (t && t.plays) || ""; }
  // Bird Prints: the scales an activity offers on an instrument, the ones this player finished on it, and whether
  // that's all of them (which puts a Star of David in the globe)
  function scalesFor(activity, kind) {
    return activity.scales.filter(function (scale) { return D.bird_prints.instruments[kind].scales[scale]; });
  }
  function scalesPlayed(player, kind) { return (load(progressKey(player), {}).scales || {})[kind] || []; }
  function playedEveryScale(player, activity, kind) {
    var played = scalesPlayed(player, kind);
    return scalesFor(activity, kind).every(function (scale) { return played.indexOf(scale) >= 0; });
  }
  function hasStar(player, track) { // for the globe, which doesn't know which stop Bird Prints is
    var kind = instrumentOf(player);
    return track.stops.some(function (s) {
      var a = s.activity, plays = a.instruments && a.instruments.length === 1 ? a.instruments[0] : kind;
      return a.kind === "bird_prints" && !!D.bird_prints.instruments[plays] && playedEveryScale(player, a, plays);
    });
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
      return !beforeJoining(s, joined) && !skippedOptional(s, player) && !needsStringsTheyLack(s, player);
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
  // a game for string players, for a student whose code names no instrument: they may play wind or percussion,
  // which codes can't say (Case, Dec 18, 2026). Concert stops stay (the student earned them), and so do tracks
  // whose players all play one instrument (`plays:`). Players with no code choose their instrument, as before.
  function needsStringsTheyLack(stop, player) {
    if (!player.code || player.instrument || trackPlays(player) || (stop.events && stop.events.length)) return false;
    return !!stop.activity && D.string_activities.indexOf(stop.activity.kind) >= 0;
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
  // ---------- More Games: every class's games, whose keepsakes go on a shelf beside the globe ----------
  // Progress is kept apart from the player's own year, so nothing here changes their windows, globe or instrument: the
  // activities get a stand-in player, with a code of its own and no instrument (so every game asks which one to play).
  // The address follows along (?more, ?more=snowman-rhythm), so any game's link can be copied from the address bar;
  // it never holds the player's code. Bird Prints adds the instrument and scale (&instrument=cello&scale=D).
  // Leaving More Games puts the address the family came with back.
  var MORE_LINK = /[?&]more(?:=([\w-]*))?(?:&|$)/;
  var ownAddress = MORE_LINK.test(window.location.search) ? "" : window.location.search;
  function showAddress(search) { window.history.replaceState(null, "", window.location.pathname + search); }
  function gameAddress(game, choice) { // `choice`: what the player picked inside the game, { instrument, scale }
    return "?more=" + game.key + Object.keys(choice || {}).map(function (name) { return "&" + name + "=" + encodeURIComponent(choice[name]); }).join("");
  }
  function morePlayer(player) { return { code: (player.code || "group-" + (player.track || "guest")) + "-more", track: player.track, instrument: "" }; }
  function moreGames() { return D.more_games.groups.reduce(function (all, group) { return all.concat(group.games); }, []); }
  function wonGames(player) {
    var done = load(progressKey(morePlayer(player)), { done: {} }).done;
    return moreGames().filter(function (game) { return done[game.key]; });
  }
  function moreIsOpen(player) { // once every window is lit, or a game has been won (from the link)
    var prog = load(progressKey(player), { done: {} });
    return wonGames(player).length > 0 || trackFor(player).stops.every(function (s) { return prog.done[s.key]; });
  }
  function activityOf(game) { // the stop's activity it borrows, in that town's version, with this game's own words on top
    var out = {}, source = {};
    if (game.from) {
      var at = game.from.split("/");
      D.tracks[at[0]].stops.forEach(function (s) { if (s.key === at[1]) source = forTown(s, game.town).activity; });
    }
    [source, game.activity || {}].forEach(function (o) { for (var f in o) out[f] = o[f]; });
    return out;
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

  // ---------- the surprise: one extra window, only for codes with its bit (surprise: in the data) ----------
  function hasSurprise(player) { return !!(D.surprise && player.code && GC.tookPart(player, D.surprise.bit)); }
  function surpriseIsOpen(player, track, prog) { // once every other window is lit
    return hasSurprise(player) && track.stops.every(function (s) { return prog.done[s.key]; });
  }
  function surpriseRow(player, prog) { // its window in the list
    return h("li", null, h("button", { type: "button", class: "yir-window yir-window--surprise", onclick: function () { surpriseScreen(player); } },
      h("span", { class: "yir-window__icon", "aria-hidden": "true" }, window.PCYOSnowGlobe.icon("pin", 44)),
      h("span", { class: "yir-window__text" },
        h("span", { class: "yir-window__when" }, D.surprise.when),
        h("span", { class: "yir-window__title" }, prog.pinned ? D.surprise.title : D.surprise.row_title)),
      h("span", { class: "yir-window__state" }, prog.pinned ? L.done : L.open_stop)));
  }
  function surpriseFound(player) { // under the last window's win
    return h("div", { class: "yir-surprise__found" }, h("span", { "aria-hidden": "true" }, window.PCYOSnowGlobe.icon("pin", 64)), h("p", null, D.surprise.found),
      h("button", { type: "button", class: "yir-button", onclick: function () { surpriseScreen(player); } }, D.surprise.look));
  }
  function surpriseScreen(player) {
    var surprise = D.surprise, prog = load(progressKey(player), { done: {} });
    var instrument = D.instruments[instrumentOf(player)];
    var after = h("div", { class: "yir-after", "aria-live": "polite" });
    function toGlobe() { globeScreen(player); }
    function pinIt() {
      prog.pinned = true; save(progressKey(player), prog);
      var audio = ctx();
      if (audio) chime(audio.currentTime);
      pinButton.remove();
      add(after, [h("p", { class: "yir-then" }, surprise.pinned),
        h("div", { class: "yir-actions" }, h("button", { type: "button", class: "yir-button", onclick: toGlobe }, L.globe_open))]);
    }
    var pinButton = h("button", { type: "button", class: "yir-button", onclick: pinIt }, surprise.pin_it);
    show(h("section", { class: "yir-stop" },
      h("div", { class: "yir-stop__top" }, h("button", { type: "button", class: "yir-link", onclick: function () { mapScreen(player); } }, "← " + L.back)),
      h("div", { class: "yir-surprise__pin", "aria-hidden": "true" }, window.PCYOSnowGlobe.icon("pin", SURPRISE_PIN_PX)),
      h("p", { class: "yir-kicker" }, surprise.when),
      h("h1", { class: "yir-title" }, surprise.title),
      h("p", { class: "yir-lede" }, surprise.story.replace("{instrument}", instrument ? instrument.name.toLowerCase() : L.your_instrument)),
      h("div", { class: "yir-surprise__concerts" }, surprise.concerts.map(function (concert) {
        return h("section", { class: "yir-surprise__concert" },
          h("p", { class: "yir-window__when" }, concert.when),
          h("h2", { class: "yir-surprise__name" }, concert.name),
          h("ul", { class: "yir-surprise__pieces" }, concert.pieces.map(function (piece) {
            return h("li", null, piece.title, h("span", { class: "yir-surprise__by" }, piece.by));
          })));
      })),
      prog.pinned ? null : h("div", { class: "yir-actions" }, pinButton),
      after));
    if (prog.pinned) add(after, h("div", { class: "yir-actions" }, h("button", { type: "button", class: "yir-button", onclick: toGlobe }, L.globe_open)));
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
          h("span", { class: "yir-window__icon", "aria-hidden": "true" }, done ? window.PCYOSnowGlobe.icon(s.keepsake, 44, instrumentOf(player)) : snowflake()),
          h("span", { class: "yir-window__text" },
            h("span", { class: "yir-window__when" }, s.when),
            h("span", { class: "yir-window__title" }, s.title),
            badge(player, s)),
          h("span", { class: "yir-window__state" }, done ? L.done : L.open_stop)));
      }), surpriseIsOpen(player, track, prog) ? surpriseRow(player, prog) : null),
      h("div", { class: "yir-actions" },
        h("button", { type: "button", class: "yir-button", onclick: function () { globeScreen(player); } }, L.globe_open),
        moreIsOpen(player) ? h("button", { type: "button", class: "yir-button", onclick: function () { moreScreen(player); } }, L.more_open) : null,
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
        wonLine(stop.keepsake, L.keepsake, player),
        stop.activity.then ? h("p", { class: "yir-then" }, stop.activity.then) : null,
        surpriseIsOpen(player, track, prog) && !prog.pinned ? surpriseFound(player) : null,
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

  function wonLine(keepsake, words, player) { // "A sleigh bell goes in your globe!", with its picture
    return h("p", { class: "yir-keepsake" }, h("span", { class: "yir-keepsake__icon", "aria-hidden": "true" },
      window.PCYOSnowGlobe.icon(keepsake, 64, instrumentOf(player))), h("span", null, words.replace("{name}", keepsakeName(keepsake, player))));
  }

  // the More Games page: every game under its heading, and the shelf so far
  function moreScreen(player) {
    var won = wonGames(player), games = moreGames();
    showAddress("?more");
    show(h("section", { class: "yir-map" },
      moreBack(player),
      h("p", { class: "yir-kicker" }, D.title),
      h("h1", { class: "yir-title" }, L.more_title),
      h("p", { class: "yir-lede" }, L.more_intro),
      h("p", { class: "yir-progress" }, moreCount(won)),
      shelf(player, true),
      D.more_games.groups.map(function (group) {
        return [h("h2", { class: "yir-subtitle" }, group.name),
          h("ul", { class: "yir-stops yir-stops--more" }, group.games.map(function (game) {
            var done = won.indexOf(game) >= 0;
            return h("li", null, h("button", { type: "button", class: "yir-window" + (done ? " yir-window--lit" : ""),
              onclick: function () { moreGameScreen(player, games.indexOf(game)); } },
              h("span", { class: "yir-window__icon", "aria-hidden": "true" }, done ? window.PCYOSnowGlobe.icon(game.keepsake, 44) : snowflake()),
              h("span", { class: "yir-window__text" }, h("span", { class: "yir-window__title" }, game.title)),
              h("span", { class: "yir-window__state" }, done ? L.done : L.open_stop)));
          }))];
      })));
  }
  function moreBack(player) { // back to the globe, or for a visitor who came by the link, to the start
    return h("button", { type: "button", class: "yir-link", onclick: function () {
      showAddress(ownAddress);
      if (player.track) globeScreen(player); else startScreen();
    } }, "← " + (player.track ? L.more_globe : L.more_start));
  }
  // Shaking the phone calls shaken(), for as long as `onScreen` is on the page. iPhones only allow it after a tap and a
  // yes from the person, so allow() asks from the Shake button. `words` tells phone users about it ("" on computers).
  function onPhoneShake(onScreen, shaken) {
    var Motion = window.DeviceMotionEvent, isPhone = window.matchMedia("(pointer: coarse)").matches;
    if (!Motion || !isPhone) return { words: "", allow: function () {} };
    var asksFirst = typeof Motion.requestPermission === "function", asked = false, lastShake = 0, wasShown = false;
    function moved(e) {
      if (onScreen.isConnected) wasShown = true;
      else if (wasShown) { window.removeEventListener("devicemotion", moved); return; } // the globe's screen was left
      var push = e.acceleration, now = Date.now();
      if (!push || push.x === null || now - lastShake < PHONE_SHAKE_PAUSE_MS) return;
      if (Math.sqrt(push.x * push.x + push.y * push.y + push.z * push.z) < PHONE_SHAKE_FORCE) return;
      lastShake = now; shaken();
    }
    if (!asksFirst) window.addEventListener("devicemotion", moved);
    return {
      words: asksFirst ? L.globe_phone_ask : L.globe_phone,
      allow: function () {
        if (!asksFirst || asked) return;
        asked = true;
        Motion.requestPermission().then(function (answer) {
          if (answer === "granted") window.addEventListener("devicemotion", moved);
        }).catch(function () { asked = false; }); // the button still shakes the globe
      }
    };
  }
  function snowflake() { return h("img", { src: "/images/game/snowflake-lace.webp", alt: "" }); } // on a window still to open
  function moreCount(won) { return L.more_won.replace("{n}", won.length).replace("{m}", moreGames().length); }

  // `choice`: the instrument and scale a Bird Prints link asks for
  function moreGameScreen(player, index, choice) {
    var games = moreGames(), game = games[index], activity = activityOf(game), standIn = morePlayer(player);
    var after = h("div", { class: "yir-after", "aria-live": "polite" });
    var share = shareGame(game);
    showAddress(gameAddress(game));
    activity.choice = choice || {};
    activity.chose = function (now, words) { showAddress(gameAddress(game, now)); share.update(now, words); };
    function finished() {
      var key = progressKey(standIn), prog = load(key, { done: {} });
      prog.done[game.key] = true;
      save(key, prog);
      var all = wonGames(player).length === games.length;
      after.textContent = "";
      add(after, [
        wonLine(game.keepsake, L.shelf_keepsake, standIn),
        all ? wonLine(D.more_games.finale, L.shelf_keepsake, standIn) : null,
        activity.then ? h("p", { class: "yir-then" }, activity.then) : null,
        h("div", { class: "yir-actions" },
          index + 1 < games.length ? h("button", { type: "button", class: "yir-button", onclick: function () { moreGameScreen(player, index + 1); } }, L.more_next) : null,
          h("button", { type: "button", class: "yir-link", onclick: function () { moreScreen(player); } }, L.more_back))]);
    }
    show(h("section", { class: "yir-stop" },
      h("div", { class: "yir-stop__top" },
        h("button", { type: "button", class: "yir-link", onclick: function () { moreScreen(player); } }, "← " + L.more_back)),
      h("p", { class: "yir-kicker" }, L.more_title),
      h("h1", { class: "yir-title" }, game.title),
      h("p", { class: "yir-lede" }, game.story),
      ACTIVITIES[activity.kind](activity, standIn, finished),
      after,
      share.element));
  }

  // Share this game: a link to it for a friend, with a few words. Phones open their share menu; where there's none
  // (most computers) the link is copied. The link is made from the game alone, so it never holds a student's code or name.
  function shareGame(game) {
    var search = gameAddress(game), words = (game.share || L.share_game_text).replace("{game}", game.title);
    var said = h("p", { class: "yir-feedback", role: "status" }), slot = h("div");
    function address() { return window.location.origin + window.location.pathname + search; }
    function copied() { said.textContent = L.share_game_copied; }
    function showLink() { // copying isn't allowed here: show the link, selected, to copy by hand
      var field = h("input", { class: "yir-input yir-share__link", readonly: true, value: address(), "aria-label": L.share_game_link });
      slot.textContent = ""; add(slot, field); field.select();
      said.textContent = L.share_game_by_hand;
    }
    function copy() {
      if (!navigator.clipboard) { showLink(); return; }
      navigator.clipboard.writeText(words + " " + address()).then(copied, showLink);
    }
    var button = h("button", { type: "button", class: "yir-share__button", onclick: function () {
      stopSound(); said.textContent = ""; slot.textContent = "";
      if (!navigator.share) { copy(); return; }
      navigator.share({ title: game.title, text: words, url: address() }).catch(function (problem) {
        if (problem.name !== "AbortError") copy(); // AbortError: closed without sharing
      });
    } }, L.share_game);
    return {
      element: h("div", { class: "yir-share" }, button, said, slot),
      update: function (choice, newWords) { search = gameAddress(game, choice); words = newWords; said.textContent = ""; slot.textContent = ""; }
    };
  }

  // the shelf: each keepsake won in More Games, so many to a board, with some boards still to fill. Tall beside the
  // globe; long and low on the More Games page, so the games stay in view.
  var SHELF_TALL = { across: 4, boards: 3 }, SHELF_LONG = { across: 8, boards: 1 };
  function shelf(player, long) {
    var size = long ? SHELF_LONG : SHELF_TALL;
    var won = wonGames(player), things = won.map(function (game) { return game.keepsake; }), boards = [];
    if (won.length === moreGames().length) things.push(D.more_games.finale);
    for (var i = 0; i < Math.max(Math.ceil(things.length / size.across), size.boards); i++) {
      boards.push(h("div", { class: "yir-shelf__board" }, things.slice(i * size.across, (i + 1) * size.across).map(function (key) {
        var name = keepsakeName(key, morePlayer(player));
        return h("span", { class: "yir-shelf__thing", role: "img", "aria-label": name, title: name }, window.PCYOSnowGlobe.icon(key, 48));
      })));
    }
    return h("div", { class: "yir-shelf" + (long ? " yir-shelf--long" : "") },
      h("p", { class: "yir-shelf__name" }, L.shelf), boards,
      things.length ? null : h("p", { class: "yir-note" }, L.shelf_empty));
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
    var opts = { items: done.map(function (s) { return s.keepsake; }), instrument: instrumentOf(player), windows: track.stops.length, lit: done.length,
      star: hasStar(player, track), seed: player.code || "group-" + player.track, plate: plate(),
      pin: hasSurprise(player) && !!prog.pinned };
    var canvas = h("canvas", { class: "yir-globe-canvas", role: "img",
      "aria-label": L.globe_title + ": " + done.length + " / " + track.stops.length + " " + L.progress + (opts.star ? ". " + keepsakeName("star-of-david", player) : "") +
        (opts.pin ? ". " + keepsakeName("pin", player) : "") });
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
      return { items: opts.items, instrument: opts.instrument, windows: opts.windows, lit: opts.lit, star: opts.star, pin: opts.pin, seed: opts.seed, plate: plate(),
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

    function shakeGlobe() { if (ctx()) window.PCYOSnowGlobe.chime(audio, output()); live.shake(); }
    var phoneShake = onPhoneShake(canvas, shakeGlobe);

    show(h("section", { class: "yir-end" },
      h("button", { type: "button", class: "yir-link", onclick: function () { live.stop(); mapScreen(player); } }, "← " + L.back),
      h("div", { class: "yir-card" },
        h("p", { class: "yir-kicker" }, D.subtitle + " · " + track.name),
        h("h1", { class: "yir-title" }, L.globe_title),
        h("div", { class: "yir-globe-row" },
          h("div", { class: "yir-globe-holder" }, canvas,
            h("div", { class: "yir-actions" }, h("button", { type: "button", class: "yir-button", onclick: function () { phoneShake.allow(); shakeGlobe(); } }, L.globe_shake)),
            phoneShake.words ? h("p", { class: "yir-note" }, phoneShake.words) : null),
          moreIsOpen(player) ? shelf(player) : null),
        h("p", { class: "yir-note" }, L.globe_look),
        h("p", { class: "yir-progress" }, done.length + " / " + track.stops.length + " " + L.progress),
        favLine,
        h("p", { class: "yir-note" }, D.looking_ahead)),
      h("div", { class: "yir-actions" },
        shareBtn,
        moreIsOpen(player) ? h("button", { type: "button", class: "yir-button", onclick: function () { live.stop(); moreScreen(player); } }, L.more_open) : null),
      moreIsOpen(player) ? null : h("p", { class: "yir-note" }, L.more_locked),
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
        var play = c.tune ? playButton(c.tune, "", L.play_bit.replace("{piece}", c.label)) : null;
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
        if (onStop) stopSound(); // tapping takes over from the tune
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
        readyNotes(instrKey);
        box.textContent = "";
        add(box, [
          h("p", { class: "yir-label" }, ins.name + ": " + L.tap_string),
          h("div", { class: "yir-strings" }, ins.strings.map(function (n) {
            return h("button", { type: "button", class: "yir-string", onclick: function () { playNote(instrKey, freq(n), STRING_NOTE_SECONDS, 0.22); } },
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
      function start(instrumentKey) {
        var instrument = D.instruments[instrumentKey], fb = feedback(), found = {}, asked = null;
        function play(note) { playNote(instrumentKey, freq(note), ICICLE_NOTE_SECONDS, 0.22); }
        readyNotes(instrumentKey);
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

    // Tap a piece, then its composer. After each match it says which pieces are left; one without a tune says so.
    match: function (a, player, done) {
      var fb = feedback(), picked = null;
      function progress() {
        var left = pieces.filter(function (x) { return !x.btn.disabled; }).map(function (x) { return x.p.piece; });
        return (left.length ? L.match_progress : L.match_all).replace("{done}", pieces.length - left.length)
          .replace("{n}", pieces.length).replace("{pieces}", left.join(", "));
      }
      var pieces = a.pairs.map(function (p) {
        var btn = h("button", { type: "button", class: "yir-choice", "aria-pressed": "false", onclick: function () {
          if (btn.disabled) return;
          pieces.forEach(function (x) { x.btn.setAttribute("aria-pressed", "false"); });
          btn.setAttribute("aria-pressed", "true"); picked = p;
        } }, p.piece);
        return { p: p, btn: btn, row: h("div", { class: "yir-match__row" }, p.tune ? playButton(p.tune) : h("span", { class: "yir-note" }, L.match_no_tune), btn) };
      });
      var names = a.pairs.map(function (p) { return p.composer; }).concat(a.extra || []).sort();
      var composers = h("div", { class: "yir-choices" }, names.map(function (n) {
        return h("button", { type: "button", class: "yir-chip", onclick: function (e) {
          if (!picked) return;
          if (picked.composer === n) {
            var row = pieces.filter(function (x) { return x.p === picked; })[0];
            row.btn.textContent = "✓ " + picked.piece + " · " + n; row.btn.disabled = true; row.btn.classList.add("yir-choice--right");
            e.currentTarget.disabled = true; picked = null; fb.textContent = progress();
            if (pieces.every(function (x) { return x.btn.disabled; })) done();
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

    // Bird Prints: a bird plays a scale up a snowy fingerboard (bird-prints.js). The instrument comes from the code, or
    // the player picks it; an activity may be for some instruments only (`instruments:`). In More Games
    // (`any_instrument:`) it's everyInstrument, below.
    bird_prints: function (a, player, done) {
      if (a.any_instrument) return everyInstrument(a, player, done);
      var kinds = a.instruments || Object.keys(D.bird_prints.instruments), known = instrumentOf(player);
      var board = h("div"), star = h("div", { "aria-live": "polite" }), box = h("div", null, board, star);
      function startBird(kind) {
        board.textContent = "";
        add(board, birdBoard(a, player, kind, { done: function () { done(); showStar(kind); } })); // any scale finishes the stop and earns the bird; all of them earn the star
        showStar(kind);
      }
      function showStar(kind) {
        star.textContent = "";
        if (playedEveryScale(player, a, kind)) add(star, h("p", { class: "yir-keepsake" },
          h("span", { class: "yir-keepsake__icon", "aria-hidden": "true" }, window.PCYOSnowGlobe.icon("star-of-david", 64)),
          h("span", null, L.keepsake.replace("{name}", keepsakeName("star-of-david", player)))));
      }
      function pick(kind) { // remembered, so the same bird and instrument stand in the globe
        var key = progressKey(player), prog = load(key, { done: {} });
        prog.instrument = kind; save(key, prog);
        startBird(kind);
      }
      if (kinds.length === 1) startBird(kinds[0]);
      else if (kinds.indexOf(known) >= 0) startBird(known);
      else ask();
      function ask() { board.textContent = ""; add(board, h("div", { class: "yir-activity" }, h("h2", { class: "yir-subtitle" }, L.instrument_q), h("div", { class: "yir-choices" }, kinds.map(function (kind) {
        return h("button", { type: "button", class: "yir-chip", onclick: function () { pick(kind); } }, D.instruments[kind].name);
      })))); }
      return box;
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
      readyNotes("violin"); // for the chime
      var come = h("button", { type: "button", class: "yir-pad", disabled: true, onclick: function () {
        var c = ctx(); if (!c || !running) return;
        // Judge the tap against when the beat is heard, not when it was scheduled: speakers and
        // Bluetooth play the clicks a little after the audio clock's time (outputLatency, in seconds).
        var heardTarget = target + (c.outputLatency || 0);
        var off = (c.currentTime - heardTarget) / beat;
        stopSound(); // an early tap silences the clicks still to come
        if (Math.abs(off) <= COUNT_TOLERANCE) { fb.textContent = L.right_on; chime(c.currentTime); done(); }
        else fb.textContent = missText(off);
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
        if (running) { stopSound(); return; }
        startSound(function () {
          running = false; clearTimeout(timer); come.disabled = true; countEl.textContent = ""; startBtn.textContent = L.restart;
        });
        startBtn.textContent = L.stop;
        var t0 = c.currentTime + 0.3, n = a.beats_per_measure * a.measures;
        for (var i = 0; i < n; i++) click(t0 + i * beat, i % a.beats_per_measure === 0);
        target = t0 + n * beat; running = true; come.disabled = false; fb.textContent = "";
        (function tick() { // show the count as it goes (only when wanted)
          var b = Math.floor((c.currentTime - t0) / beat);
          countEl.textContent = !showCount.checked || b < 0 ? "" : b < n ? String(b % a.beats_per_measure + 1) : "!";
          if (running && c.currentTime < target + beat + (c.outputLatency || 0)) timer = setTimeout(tick, COUNT_TICK_MS);
          else if (running) { stopSound(); fb.textContent = L.too_late; }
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

  // a Bird Prints board for one instrument, which remembers each scale finished. options: done(scale), and, all
  // optional, scale (the one to open on), picked(scale) and labels
  function birdBoard(a, player, kind, options) {
    var instrument = { strings: D.instruments[kind].strings }, fields = D.bird_prints.instruments[kind];
    Object.keys(fields).forEach(function (field) { instrument[field] = fields[field]; });
    readyNotes(kind);
    return window.PCYOBirdPrints.mount({ activity: a, instrument: instrument, labels: options.labels || L,
      scales: scalesFor(a, kind), scale: options.scale, picked: options.picked, names: D.bird_prints.scale_names, played: scalesPlayed(player, kind),
      startSound: startSound, stopSound: stopSound,
      done: function (scale) {
        var key = progressKey(player), prog = load(key, { done: {} }), played = scalesPlayed(player, kind);
        prog.scales = prog.scales || {};
        prog.scales[kind] = played.indexOf(scale) < 0 ? played.concat(scale) : played;
        save(key, prog); options.done(scale);
      },
      play: function (hz) { playNote(kind, hz, BIRD_NOTE_SECONDS, 0.2, BIRD_NOTE_BRIGHTEST); } });
  }

  // Bird Prints in More Games: every instrument, one tap apart. The instruments stay above the board, ticked once all
  // their scales are played; changing instrument keeps the scale when the new one has it; and after each scale there's
  // a button for the next scale and one for the next instrument.
  function everyInstrument(a, player, done) {
    var kinds = a.instruments, names = D.bird_prints.scale_names, words = {}; // no star to win here, and the finch goes on the shelf
    for (var label in L) words[label] = L[label];
    words.bird_goal = L.bird_goal_more; words.bird_star_left = "";
    var kind = kinds.indexOf(a.choice.instrument) >= 0 ? a.choice.instrument : kinds[0], scale = a.choice.scale;
    var board = h("div"), next = h("div", { class: "yir-actions" });
    var tabs = kinds.map(function (one) { return h("button", { type: "button", class: "yir-chip", onclick: function () { open(one, scale); } }); });
    function chose(picked) { // the address and the Share button follow along
      scale = picked; next.textContent = "";
      var said = names[scale].replace(", ", " in "); // "D major, two octaves" inside a sentence
      a.chose({ instrument: kind, scale: scale }, L.share_bird_text.replace("{scale}", said).replace("{instrument}", D.instruments[kind].name.toLowerCase()));
    }
    function showTabs() {
      tabs.forEach(function (tab, i) {
        tab.textContent = D.instruments[kinds[i]].name + (playedEveryScale(player, a, kinds[i]) ? " ✓" : "");
        tab.setAttribute("aria-pressed", String(kinds[i] === kind));
      });
    }
    function open(newKind, wanted) {
      stopSound();
      kind = newKind;
      var scales = scalesFor(a, kind);
      chose(scales.indexOf(wanted) >= 0 ? wanted : scales[0]);
      showTabs();
      board.textContent = "";
      add(board, birdBoard(a, player, kind, { labels: words, scale: scale, picked: chose, done: function () { done(); showTabs(); offerNext(); } }));
    }
    function go(newKind, wanted) { // from a button under the board: back up to the top of the game
      open(newKind, wanted);
      box.scrollIntoView({ block: "start" });
      tabs[kinds.indexOf(newKind)].focus({ preventScroll: true });
    }
    function offerNext() {
      var played = scalesPlayed(player, kind), left = scalesFor(a, kind).filter(function (one) { return played.indexOf(one) < 0; });
      var nextKind = kinds[(kinds.indexOf(kind) + 1) % kinds.length];
      next.textContent = "";
      add(next, [
        left.length ? h("button", { type: "button", class: "yir-button", onclick: function () { go(kind, left[0]); } }, L.bird_next_scale.replace("{scale}", names[left[0]])) : null,
        h("button", { type: "button", class: "yir-button", onclick: function () { go(nextKind, scale); } }, L.bird_next_instrument.replace("{instrument}", D.instruments[nextKind].name))]);
    }
    var box = h("div", { class: "yir-bird-all" }, h("div", { class: "yir-choices", role: "group", "aria-label": L.instrument_q }, tabs), board, next);
    open(kind, scale);
    return box;
  }

  function disableAll(container) { container.querySelectorAll("button").forEach(function (b) { b.disabled = true; }); }

  // ---------- start ----------

  var fromLink = GC.codeFromPage();
  var moreLink = MORE_LINK.exec(window.location.search);
  if (moreLink) { // straight to More Games, or to one of its games (a name we don't know shows them all)
    var visitor = load(PLAYER_KEY, null) || {}, linked = moreGames().map(function (game) { return game.key; }).indexOf(moreLink[1]);
    var asked = new URLSearchParams(window.location.search), choice = { instrument: asked.get("instrument"), scale: asked.get("scale") };
    if (linked >= 0) moreGameScreen(visitor, linked, choice); else moreScreen(visitor);
  }
  else if (fromLink) openCode(fromLink);
  else {
    var last = load(PLAYER_KEY, null);
    if (last && last.track && trackOf(last.track)) mapScreen(last);
    else startScreen();
  }
})();
