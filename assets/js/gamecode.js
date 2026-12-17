// Reads PCYO game codes for the year-in-review game (/current-students/year-in-review/, assets/js/year-in-review.js).
// A copy of roster's static/gamecode.js (~/src/roster), which makes the codes: change it there first,
// run roster's `node scripts/gamecode-check.mjs`, then copy it here. No server and no login: the code
// says which game year, town, track, instrument and events, and a number for the avatar.
(function (root) {
  "use strict";
  var VERSION = 1, FIRST_EDITION = 2024;
  var ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"; // Crockford: no I, L, O or U
  var TOWNS = ["", "Sequim", "Port Angeles"];
  // Never reorder: printed codes hold the index (internal/gamecode Tracks).
  var TRACKS = ["", "sound-sprouts", "suzuki-sprouts", "beginners", "intermediate", "youth-orchestra", "adult-strings", "viola-lab",
    "sprouts-to-beginners-fall", "sprouts-to-beginners-holiday"]; // append only; never reorder
  var INSTRUMENTS = ["", "violin", "viola", "cello", "bass"];
  var B27 = 134217728; // 2^27

  function mask(seed) { // 27 bits from the seed, as gamecode.mask
    var h = Math.imul(seed + 1, 2654435761) >>> 0;
    return Math.floor(h / 32) % B27;
  }
  function check(sym) {
    var sum = 0;
    for (var i = 0; i < 8; i++) sum += (i + 1) * sym[i];
    return sum % 1021;
  }
  function xor27(a, b) { // both under 2^27, so 32-bit xor is safe
    return (a ^ b) >>> 0;
  }

  // decode("7mcaw 22fcs") → {edition, town, track, instrument, events, seed} or throws an Error
  // whose .typo is true when the check characters don't match.
  function decode(text) {
    var sym = [];
    var s = String(text).toUpperCase();
    for (var i = 0; i < s.length; i++) {
      var ch = s[i];
      if (ch === "-" || ch === " ") continue;
      if (ch === "O") ch = "0";
      if (ch === "I" || ch === "L") ch = "1";
      var v = ALPHABET.indexOf(ch);
      if (v < 0) throw new Error("“" + s[i] + "” isn't used in codes");
      sym.push(v);
    }
    if (sym.length !== 10) throw new Error("A code has 10 letters and numbers");
    if (check(sym) !== sym[8] * 32 + sym[9]) {
      var e = new Error("That code has a typo");
      e.typo = true;
      throw e;
    }
    var n = 0; // 40 bits fit in a double exactly
    for (var j = 0; j < 8; j++) n = n * 32 + sym[j];
    var version = Math.floor(n / Math.pow(2, 37));
    if (version !== VERSION) throw new Error("This game doesn't know code version " + version);
    var seed = Math.floor(n / B27) % 1024;
    var rest = xor27(n % B27, mask(seed));
    var events = rest % 4096; rest = Math.floor(rest / 4096);
    var instr = rest % 8; rest = Math.floor(rest / 8);
    var track = rest % 32; rest = Math.floor(rest / 32);
    var town = rest % 4; rest = Math.floor(rest / 4);
    var edition = FIRST_EDITION + rest;
    if (town >= TOWNS.length || track >= TRACKS.length || instr >= INSTRUMENTS.length) {
      throw new Error("That code names something this game doesn't know");
    }
    return { edition: edition, town: TOWNS[town], track: TRACKS[track], instrument: INSTRUMENTS[instr], events: events, seed: seed };
  }

  // tookPart(code, bit): whether the student took part in the year's event with that bit.
  function tookPart(code, bit) { return Math.floor(code.events / Math.pow(2, bit)) % 2 === 1; }

  // encode({...}) → "7MCAW-22FCS", for tests and for a "try it" code on the game's front page.
  function encode(c) {
    var town = TOWNS.indexOf(c.town || ""), track = TRACKS.indexOf(c.track || ""), instr = INSTRUMENTS.indexOf(c.instrument || "");
    if (town < 0 || track < 0 || instr < 0) throw new Error("Unknown town, track or instrument");
    var rest = ((((c.edition - FIRST_EDITION) * 4 + town) * 32 + track) * 8 + instr) * 4096 + (c.events || 0);
    var n = VERSION * Math.pow(2, 37) + c.seed * B27 + xor27(rest, mask(c.seed));
    var sym = [];
    for (var i = 7; i >= 0; i--) { sym[i] = n % 32; n = Math.floor(n / 32); }
    var ck = check(sym);
    sym.push(Math.floor(ck / 32), ck % 32);
    var out = "";
    for (var k = 0; k < 10; k++) out += (k === 5 ? "-" : "") + ALPHABET[sym[k]];
    return out;
  }

  // codeFromPage(): the code in the page's address (?c=...), or "" when there is none.
  function codeFromPage() {
    try { return new URLSearchParams(location.search).get("c") || ""; } catch (e) { return ""; }
  }

  var api = { decode: decode, encode: encode, tookPart: tookPart, codeFromPage: codeFromPage, TRACKS: TRACKS, INSTRUMENTS: INSTRUMENTS, TOWNS: TOWNS };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.PCYOGameCode = api;
})(this);
