/*
  The snow globe at the end of the year-in-review game (/current-students/year-in-review/), drawn on a <canvas>.

  Each family's globe is generated from their own year: one lit window in the little church per
  stop they finished, their keepsakes standing in the snow, and a seed (their code, or their group)
  that places the trees, stars and northern lights. Snow falls; "shake" swirls it. Everything inside is in
  layers that shift as you drag across the globe or tilt the phone, so it looks deep. With the "bird" keepsake, the
  house finch sits on a birdhouse and flies around the church. Every third shake, somebody waddles by.

  PCYOSnowGlobe.mount(canvas, opts) draws it live and returns { update(opts), shake(), stop() }.
  PCYOSnowGlobe.card(opts) resolves to a PNG Blob (1080×1350) to share with friends and family.
  PCYOSnowGlobe.icon(key, px, instrument) is one keepsake as a small canvas; .chime(audio, output) rings a shake chime.
  Keepsakes are pictures (game-art.js, sizes in PICTURES below), except those drawn here: star, shaker, drum, rosin and the
  songbook's holly. "instrument" is the player's own (violin, viola, cello or bass); "bird" is the finch (finch.js).
  "star-of-david" shines in the sky instead (opts.star).
  opts: { items: ["ticket", "instrument", …], instrument: "cello", windows: 5, lit: 3, star: true, seed: "…", plate: "2026 · Beginners",
          title, kicker, lines: ["…"], footer, fonts: { title, body } }
  No libraries; nothing is sent anywhere. The picture holds no student's name unless the family
  types one on the plate themselves.
*/
(function () {
  "use strict";

  var C = {
    night: "#0a1633", deep: "#050b1f", ice: "#eef6ff", frost: "#ffdf9e",
    teal: "#4fe3c1", violet: "#9b8cff", rose: "#ff9ccf",
    gold: "#e0a526", goldHi: "#fff0c2", goldInk: "#5a3a00", pine: "#173d3a", pineHi: "#245a52"
  };

  // a small seeded random-number generator, so the same family always gets the same globe
  function rng(seed) {
    var h = 2166136261;
    for (var i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
    return function () {
      h += 0x6D2B79F5;
      var t = h;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // the scene's fixed parts, worked out once from the seed (positions are fractions of the radius)
  function layout(opts) {
    var r = rng(String(opts.seed || "pcyo"));
    var stars = [], trees = [], flakes = [];
    for (var i = 0; i < 26; i++) stars.push({ x: r() * 1.6 - 0.8, y: -0.85 + r() * 0.75, s: 0.006 + r() * 0.01, tw: r() * 6 });
    var nTrees = 3 + Math.floor(r() * 3);
    for (i = 0; i < nTrees; i++) {
      var side = i % 2 ? 1 : -1;
      trees.push({ x: side * (0.38 + r() * 0.4), y: 0.36 + r() * 0.12, s: 0.13 + r() * 0.1 });
    }
    trees.sort(function (a, b) { return a.y - b.y; });
    for (i = 0; i < 90; i++) flakes.push({ x: r() * 2 - 1, y: r() * 2 - 1, s: 0.006 + r() * 0.012, vx: 0, vy: 0, drift: r() * 6 });
    return { hue: r(), wave: r() * 6, stars: stars, trees: trees, flakes: flakes };
  }

  // ---------- keepsakes: small drawn objects, one per stop finished ----------
  // Each draws itself standing on (0, 0), about 100 units tall and wide, in units of u (y goes up as it
  // gets more negative). The same drawings everywhere, so a shared picture looks the same on every phone.
  function poly(g, u, pts) {
    g.beginPath(); g.moveTo(pts[0] * u, pts[1] * u);
    for (var i = 2; i < pts.length; i += 2) g.lineTo(pts[i] * u, pts[i + 1] * u);
    g.closePath();
  }
  function circle(g, u, x, y, r) { g.beginPath(); g.arc(x * u, y * u, r * u, 0, Math.PI * 2); }
  function ell(g, u, x, y, rx, ry, rot) { g.beginPath(); g.ellipse(x * u, y * u, rx * u, ry * u, rot || 0, 0, Math.PI * 2); }
  var WOOD = "#b5622e", WOOD_DK = "#7a3a17", WOOD_HI = "#d88a4e", INK = "#1b1440";

  // ---------- pictures ----------
  var Art = window.PCYOGameArt, Finch = window.PCYOFinch;
  // keepsake: how tall it stands, in units (100 is an ordinary one), and its picture when that has another name
  var PICTURES = {
    ticket: { tall: 74 }, snowman: { tall: 118 }, bell: { tall: 88 }, stand: { tall: 108 }, bouquet: { tall: 112 }, metronome: { tall: 104 },
    trumpet: { tall: 62 }, bust: { tall: 96 }, campfire: { tall: 78 }, ornament: { tall: 88 }, ant: { tall: 84 }, scarf: { tall: 76 }, songbook: { tall: 66 },
    violin: { tall: 104 }, viola: { tall: 114, picture: "violin" }, cello: { tall: 142 }, bass: { tall: 158 },
    "star-of-david": { tall: 100 }, birdhouse: { tall: 150 }, penguin: { tall: 104 },
    triangle: { tall: 100 }, "tuning-fork": { tall: 104 }, marimba: { tall: 70 }, icicle: { tall: 104 }, tree: { tall: 130, picture: "tree-slim" }
  };
  var SNOWFLAKES = ["snowflake-lace", "snowflake-star", "snowflake-fern"];
  var BIG_FLAKE = 0.0125, FLAKE_PICTURE = 7; // flakes bigger than this are drawn as pictures, this many times their size
  var SCENERY = ["church", "tree-wide", "tree-slim", "globe-base", "penguin"].concat(SNOWFLAKES);
  function pictureOf(key) { return PICTURES[key] && (PICTURES[key].picture || key); }
  function picture(key) { return function (g, u) { Art.draw(g, pictureOf(key), 0, 0, PICTURES[key].tall * u); }; }

  // the heart pin: red enamel edged in gold, a white staff waving across it, a treble clef and notes. Not a keepsake in
  // the snow: it's pinned to the globe's base (PIN below).
  var ENAMEL = "#c8202c", ENAMEL_HI = "#e8505a", ENAMEL_DK = "#96121d", PIN_GOLD = "#d9a441", PIN_GOLD_HI = "#ffe9a8", PIN_INK = "#1a1208";
  var STAFF_LINES = [-11, -5.5, 0, 5.5, 11]; // from the middle of the staff
  function staffWave(x) { return -60 - 5 * Math.sin((x + 8) / 17); } // how high the middle of the staff is at x
  function heartShape(g, u) {
    g.beginPath(); g.moveTo(0, -3 * u);
    g.bezierCurveTo(-16 * u, -20 * u, -50 * u, -42 * u, -50 * u, -70 * u);
    g.bezierCurveTo(-50 * u, -101 * u, -11 * u, -106 * u, 0, -80 * u);
    g.bezierCurveTo(11 * u, -106 * u, 50 * u, -101 * u, 50 * u, -70 * u);
    g.bezierCurveTo(50 * u, -42 * u, 16 * u, -20 * u, 0, -3 * u);
    g.closePath();
  }
  function waveLine(g, u, offset, from, to) { // along the staff, `offset` from its middle
    var step = from < to ? 2 : -2;
    for (var x = from; step > 0 ? x <= to : x >= to; x += step) g.lineTo(x * u, (staffWave(x) + offset) * u);
  }
  function trebleClef(g, u, x, y) { // (x, y) is the middle of its curl
    g.beginPath(); g.moveTo((x + 0.5) * u, (y + 3) * u);
    g.bezierCurveTo((x - 5) * u, (y + 2) * u, (x - 4) * u, (y - 6) * u, (x + 2) * u, (y - 5) * u);
    g.bezierCurveTo((x + 9) * u, (y - 4) * u, (x + 8) * u, (y + 8) * u, x * u, (y + 8) * u);
    g.bezierCurveTo((x - 11) * u, (y + 7) * u, (x - 10) * u, (y - 6) * u, (x - 2) * u, (y - 12) * u);
    g.bezierCurveTo((x + 6) * u, (y - 18) * u, (x + 5) * u, (y - 27) * u, (x + 1) * u, (y - 26) * u);
    g.bezierCurveTo((x - 4) * u, (y - 24) * u, (x - 2) * u, (y - 14) * u, (x + 2.5) * u, (y + 13) * u);
    g.bezierCurveTo((x + 3) * u, (y + 18) * u, (x - 5) * u, (y + 18) * u, (x - 4.5) * u, (y + 14) * u);
    g.stroke();
  }
  function notes(g, u, heads, beam) { // heads: [x, offset from the staff's middle]; beamed together, or one with a flag
    var STEM = 18;
    var tops = heads.map(function (head) {
      var y = staffWave(head[0]) + head[1];
      ell(g, u, head[0], y, 4, 3, -0.35); g.fill();
      g.beginPath(); g.moveTo((head[0] + 3.4) * u, y * u); g.lineTo((head[0] + 3.4) * u, (y - STEM) * u); g.stroke();
      return [head[0] + 3.4, y - STEM];
    });
    if (beam) { poly(g, u, [tops[0][0] - 0.8, tops[0][1], tops[1][0] + 0.8, tops[1][1], tops[1][0] + 0.8, tops[1][1] + 4, tops[0][0] - 0.8, tops[0][1] + 4]); g.fill(); }
  }
  function heartPin(g, u) {
    g.save(); g.lineJoin = g.lineCap = "round";
    var enamel = g.createLinearGradient(-40 * u, -95 * u, 30 * u, -10 * u);
    enamel.addColorStop(0, ENAMEL_HI); enamel.addColorStop(0.35, ENAMEL); enamel.addColorStop(1, ENAMEL_DK);
    heartShape(g, u); g.fillStyle = enamel; g.fill();
    g.save(); g.shadowColor = "transparent"; heartShape(g, u); g.clip();
    g.beginPath(); waveLine(g, u, STAFF_LINES[0] - 4, -52, 52); waveLine(g, u, STAFF_LINES[4] + 4, 52, -52); g.closePath();
    g.fillStyle = "#fffdf6"; g.fill();
    g.strokeStyle = PIN_GOLD; g.lineWidth = 2 * u; g.stroke();
    g.lineWidth = 1.1 * u;
    STAFF_LINES.forEach(function (offset) { g.beginPath(); waveLine(g, u, offset, -52, 52); g.stroke(); });
    g.strokeStyle = g.fillStyle = PIN_INK; g.lineWidth = 2.6 * u;
    trebleClef(g, u, -30, staffWave(-30) + 4);
    g.lineWidth = 1.8 * u;
    notes(g, u, [[-10, 4]]); notes(g, u, [[6, 8], [19, 5]], true); notes(g, u, [[33, 1]]);
    g.restore();
    heartShape(g, u);
    var gold = g.createLinearGradient(-50 * u, -100 * u, 50 * u, 0);
    gold.addColorStop(0, PIN_GOLD_HI); gold.addColorStop(0.5, PIN_GOLD); gold.addColorStop(1, PIN_GOLD_HI);
    g.strokeStyle = gold; g.lineWidth = 4.5 * u; g.stroke();
    g.restore();
  }

  // the keepsakes drawn here
  var HOLLY_UP = 16; // the holly was drawn for a taller book
  var DRAWN = {
    pin: heartPin,
    star: function (g, u) {
      g.save(); g.shadowColor = "#ffdf9e"; g.shadowBlur = 18 * u;
      g.fillStyle = "#ffd54a"; star(g, u, 0, -62, 34, 14); g.fill(); g.restore();
      g.fillStyle = "#fff0c2"; star(g, u, -6, -68, 10, 4); g.fill();
      g.fillStyle = WOOD_DK; g.fillRect(-2.5 * u, -30 * u, 5 * u, 30 * u);
    },
    shaker: function (g, u) {
      g.save(); g.translate(0, -34 * u); g.rotate(-0.35);
      var gr = g.createRadialGradient(-8 * u, -12 * u, 2 * u, 0, 0, 34 * u);
      gr.addColorStop(0, "#fff4b8"); gr.addColorStop(0.6, "#ffd54a"); gr.addColorStop(1, "#c98f10");
      g.fillStyle = gr; ell(g, u, 0, 0, 22, 30, 0); g.fill();
      g.strokeStyle = "#e0484d"; g.lineWidth = 3 * u; g.beginPath(); g.moveTo(-21 * u, 4 * u); g.quadraticCurveTo(0, 14 * u, 21 * u, 4 * u); g.stroke();
      g.restore();
      g.strokeStyle = "#eef6ff"; g.lineWidth = 2 * u; g.lineCap = "round"; // little "shake" lines
      [[-34, -50, -42, -56], [-36, -36, -46, -36], [30, -58, 38, -66]].forEach(function (l) { g.beginPath(); g.moveTo(l[0] * u, l[1] * u); g.lineTo(l[2] * u, l[3] * u); g.stroke(); });
    },
    drum: function (g, u) {
      g.fillStyle = "#c0392b"; poly(g, u, [-32, -50, 32, -50, 28, -6, -28, -6]); g.fill();
      g.strokeStyle = "#ffdf9e"; g.lineWidth = 2.5 * u; g.beginPath(); // zig-zag lacing
      for (var i = 0; i <= 8; i++) { var x = -30 + i * 7.5, y = i % 2 ? -10 : -46; if (i) g.lineTo(x * u, y * u); else g.moveTo(x * u, y * u); }
      g.stroke();
      g.fillStyle = "#fbf7ec"; ell(g, u, 0, -50, 32, 9, 0); g.fill();
      g.strokeStyle = "#8a5a10"; g.lineWidth = 2 * u; ell(g, u, 0, -50, 32, 9, 0); g.stroke();
      g.strokeStyle = WOOD_DK; g.lineWidth = 4 * u; g.lineCap = "round"; // a drumstick resting on top
      g.beginPath(); g.moveTo(-8 * u, -62 * u); g.lineTo(36 * u, -86 * u); g.stroke();
      g.fillStyle = WOOD_DK; circle(g, u, -9, -61, 5); g.fill();
    },
    rosin: function (g, u) {
      g.fillStyle = WOOD_DK; roundRect(g, -30 * u, -22 * u, 60 * u, 22 * u, 4 * u); g.fill();
      g.fillStyle = WOOD; roundRect(g, -30 * u, -26 * u, 60 * u, 8 * u, 3 * u); g.fill();
      var gr = g.createRadialGradient(-6 * u, -34 * u, 1, 0, -30 * u, 22 * u);
      gr.addColorStop(0, "#ffe39a"); gr.addColorStop(1, "#c98a1a");
      g.fillStyle = gr; ell(g, u, 0, -30, 22, 9); g.fill();
      g.fillStyle = "rgba(255,255,255,0.45)"; ell(g, u, -8, -32, 6, 2); g.fill();
    },
    songbook: function (g, u) { // the picture, with holly on top
      picture("songbook")(g, u);
      g.save(); g.translate(0, HOLLY_UP * u);
      [-1, 1].forEach(function (side) { // holly over the fold: two leaves and three berries
        g.save(); g.translate(side * 4 * u, -72 * u); g.rotate(side * -0.35); g.fillStyle = "#2f7a4f"; g.strokeStyle = "#1d5136"; g.lineWidth = 1.2 * u;
        g.beginPath(); g.moveTo(0, 0);
        g.quadraticCurveTo(side * 6 * u, -3 * u, side * 8 * u, -10 * u); g.quadraticCurveTo(side * 13 * u, -5 * u, side * 18 * u, -9 * u); g.quadraticCurveTo(side * 21 * u, -3 * u, side * 29 * u, -2 * u);
        g.quadraticCurveTo(side * 21 * u, 1 * u, side * 18 * u, 7 * u); g.quadraticCurveTo(side * 13 * u, 3 * u, side * 8 * u, 8 * u); g.quadraticCurveTo(side * 6 * u, 2 * u, 0, 0);
        g.closePath(); g.fill(); g.stroke(); g.restore();
      });
      g.fillStyle = "#d8303a"; [[-4, -70], [4, -70], [0, -77]].forEach(function (berry) { circle(g, u, berry[0], berry[1], 4.2); g.fill(); });
      g.fillStyle = "rgba(255,255,255,0.7)"; [[-5, -71.5], [3, -71.5], [-1, -78.5]].forEach(function (shine) { circle(g, u, shine[0], shine[1], 1.1); g.fill(); });
      g.restore();
    }
  };
  var FINCH_UNITS = 1.9; // keepsake units per finch.js unit, for the finch on its own
  // "instrument" means the player's own; old emoji keepsakes still work
  var EMOJI = { "🎟️": "ticket", "⛄": "snowman", "⭐": "star", "🔔": "bell", "🎻": "instrument", "🎼": "stand",
    "👏": "bouquet", "🗓️": "metronome", "🎺": "trumpet", "🔥": "campfire", "❄️": "ornament" };
  function keepsakeOf(key, instr) {
    key = EMOJI[key] || key;
    if (key === "instrument") key = PICTURES[instr] ? instr : "violin";
    if (key === "bird") return function (g, u) { Finch.draw(g, "fluffed", FINCH_UNITS * u, 1); };
    return DRAWN[key] || (PICTURES[key] ? picture(key) : null);
  }

  // the pictures these keepsakes need
  function picturesFor(keys, instr) {
    var names = [];
    keys.forEach(function (key) {
      key = EMOJI[key] || key;
      if (key === "instrument") key = PICTURES[instr] ? instr : "violin";
      if (key === "bird") names = names.concat(Finch.PICTURES, "birdhouse");
      else if (PICTURES[key]) names.push(pictureOf(key));
    });
    return names;
  }

  function star(g, u, x, y, r, r2) {
    g.beginPath();
    for (var i = 0; i < 10; i++) {
      var a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r2 : r;
      g.lineTo((x + Math.cos(a) * rr) * u, (y + Math.sin(a) * rr) * u);
    }
    g.closePath();
  }

  // where keepsakes stand in the snow (x, y as fractions of the radius, and a scale), best spots first.
  // The longest year has 8 stops (Sprouts -> Beginners, Holiday Session); 9 spots leave room to grow.
  var SPOTS = [[-0.36, 0.72, 1], [0.38, 0.72, 1], [0.01, 0.79, 0.92], [-0.66, 0.6, 0.8], [0.67, 0.62, 0.8], [-0.12, 0.62, 0.7],
    [0.2, 0.6, 0.7], [-0.5, 0.5, 0.6], [0.52, 0.5, 0.6]];
  var BIRDHOUSE_SPOT = 4;                 // the birdhouse always stands here, on the right, with room to fly
  var BIRDHOUSE_SCALE = 0.95;
  var SKY_STAR = { x: -0.42, y: -0.47, tall: 0.34 }; // the Star of David, beside the church tower (fractions of the radius)
  var TREE_TALL = 3.4;      // a tree picture's height for its size in layout()
  var EXTRA_SCALE = 0.55;   // a keepsake beyond the spots is drawn this much smaller...
  var EXTRA_SHIFT = 0.14;   // ...and this far (fraction of the radius) to the side of a spot, so none hides another

  // look: where the layers are shifted to. Returns where the finch perches, on top of the birdhouse, if there is one.
  function drawKeepsakes(g, cx, cy, R, items, instr, t, r, look) {
    var hasBird = items.indexOf("bird") >= 0, perch = null;
    var spots = SPOTS.filter(function (s, i) { return !hasBird || i !== BIRDHOUSE_SPOT; }).slice(0, Math.max(items.length - (hasBird ? 1 : 0), 1));
    if (hasBird) items = items.filter(function (it) { return it !== "bird"; });
    for (var i = spots.length - 1; i > 0; i--) { var j = Math.floor(r() * (i + 1)), tmp = spots[i]; spots[i] = spots[j]; spots[j] = tmp; }
    var placed = items.map(function (it, k) {
      if (spots[k]) return { it: it, at: spots[k] };
      var base = SPOTS[k % SPOTS.length], side = Math.floor(k / SPOTS.length) % 2 ? -1 : 1; // more than 9: squeeze in
      return { it: it, at: [base[0] + side * EXTRA_SHIFT, base[1] + 0.04, base[2] * EXTRA_SCALE] };
    });
    if (hasBird) placed.push({ it: "birdhouse", at: [SPOTS[BIRDHOUSE_SPOT][0], SPOTS[BIRDHOUSE_SPOT][1], BIRDHOUSE_SCALE] });
    placed.sort(function (a, b) { return a.at[1] - b.at[1]; });
    placed.forEach(function (p, k) {
      var fn = keepsakeOf(p.it, instr);
      if (!fn) return;
      var u = R * 0.0040 * p.at[2], near = nearness(p.at[1]), x = cx + (p.at[0] - look.x * near) * R, y = cy + (p.at[1] - look.y * near * LOOK_UP_SHARE) * R;
      g.save();
      g.fillStyle = "rgba(40,60,110,0.25)"; g.beginPath(); g.ellipse(x, y + 2 * u, 36 * u, 8 * u, 0, 0, Math.PI * 2); g.fill();
      g.translate(x, y + (p.it === "birdhouse" ? 0 : Math.sin(t * 1.4 + k) * 0.8 * u));
      fn(g, u);
      g.restore();
      if (p.it === "birdhouse") perch = { x: x, y: y - PICTURES.birdhouse.tall * ROOF_SHARE * u };
    });
    return perch;
  }

  var ICON_GLOW = "rgba(255,236,200,0.6)";
  // a keepsake on its own, for the game's lists: a canvas css px square
  function icon(key, px, instr) {
    var c = document.createElement("canvas"), dpr = Math.min(window.devicePixelRatio || 1, 3);
    c.width = c.height = Math.round(px * dpr); // shown at px by the page's CSS (.yir-window__icon, .yir-keepsake__icon, .yir-shelf__thing)
    c.setAttribute("aria-hidden", "true"); c.className = "yir-icon";
    var fn = keepsakeOf(key, instr), g = c.getContext("2d");
    if (!fn) return c;
    g.scale(dpr, dpr);
    var size = PICTURES[key === "instrument" ? instr : key], u = px / Math.max(120, size ? size.tall * 1.12 : 0); // the tall ones are shrunk to fit
    g.translate(px / 2, px * 0.94);
    g.shadowColor = ICON_GLOW; g.shadowBlur = px * dpr * 0.035; // dark pictures stay clear of the dark page
    Art.load(picturesFor([key], instr)).then(function () { fn(g, u); });
    return c;
  }

  // ---------- depth: layers shift sideways as you look around, near ones more than far ones ----------
  var HALO = 1.08;               // the glow around the glass reaches this far (the canvas ends at 1.087)
  var GLOBE_HEIGHT = 1.23;       // the canvas is this much taller than wide (also in .yir-globe-canvas)
  var DEPTH = { sky: -0.05, lights: -0.035, star: -0.02, hills: 0.005, trees: 0.02, church: 0.035, ground: 0.05 }; // fractions of the radius
  var LOOK_UP_SHARE = 0.35;      // looking up and down moves things less than looking sideways
  function nearness(y) { return 0.05 + Math.max(0, y - 0.45) * 0.25; } // for something standing at y: lower is nearer
  function layer(g, R, look, depth, work) {
    g.save(); g.translate(-look.x * depth * R, -look.y * depth * LOOK_UP_SHARE * R); work(); g.restore();
  }

  // ---------- the church: one window per stop, lit for each one done ----------
  // The picture's own windows are painted over with stone (art-source/cut_pictures.py); these are its measurements, 770 wide.
  var CHURCH = { wide: 1.2, foot: 0.56, units: 770, side: { x: 172, y: 478, wide: 128, tall: 72 }, front: { x: 461, y: 396, wide: 79, tall: 170 } };
  var ROOF_SHARE = 0.93;         // how far up the birdhouse the finch sits
  // a window with a pointed top, at (x, y), in the church's units
  function pane(g, x, y, wide, tall, lit, flicker) {
    g.beginPath(); g.moveTo(x, y + tall); g.lineTo(x, y + wide * 0.7);
    g.quadraticCurveTo(x + wide * 0.08, y + wide * 0.2, x + wide / 2, y); g.quadraticCurveTo(x + wide * 0.92, y + wide * 0.2, x + wide, y + wide * 0.7);
    g.lineTo(x + wide, y + tall); g.closePath();
    g.save();
    if (lit) {
      var light = g.createLinearGradient(0, y, 0, y + tall);
      light.addColorStop(0, "#ffb84a"); light.addColorStop(0.6, C.goldHi); light.addColorStop(1, "#ffd678");
      g.shadowColor = "#ffc860"; g.shadowBlur = 26 * flicker; g.fillStyle = light;
    } else g.fillStyle = "#262340";
    g.fill(); g.restore();
    g.strokeStyle = lit ? "#7a4a1c" : "#57506e"; g.lineWidth = 1.6; g.stroke();
    g.beginPath(); g.moveTo(x + wide / 2, y + wide * 0.1); g.lineTo(x + wide / 2, y + tall); g.moveTo(x, y + tall * 0.58); g.lineTo(x + wide, y + tall * 0.58); g.stroke();
  }
  // where each of `count` windows goes: a third of them (up to 3) along the side, the rest in the big arch in front
  function windowPlaces(count) {
    var along = Math.min(3, Math.floor(count / 3)), inArch = count - along, places = [], i;
    var side = CHURCH.side, front = CHURCH.front, sideWide = 25;
    for (i = 0; i < along; i++) places.push([side.x + side.wide * (i + 0.5) / along - sideWide / 2, side.y, sideWide, side.tall]);
    var below = inArch > 3 ? Math.ceil(inArch / 2) : inArch, above = inArch - below;
    [[above, front.y + 12, front.tall * 0.42], [below, above ? front.y + front.tall * 0.55 : front.y + front.tall * 0.22, above ? front.tall * 0.45 : front.tall * 0.78]].forEach(function (row) {
      for (i = 0; i < row[0]; i++) {
        var each = front.wide / row[0], edge = row[0] === 3 && i !== 1 && above ? (row[1] < front.y + 20 ? 24 : 0) : 0; // the arch is lower at its sides
        places.push([front.x + each * i + 2, row[1] + edge, each - 4, row[2] - edge]);
      }
    });
    return places;
  }
  function church(g, cx, cy, R, windows, lit, t) {
    var picture = Art.shown("church");
    if (!picture) return;
    var scale = CHURCH.wide * R / CHURCH.units, tall = CHURCH.units * picture.naturalHeight / picture.naturalWidth;
    g.save();
    g.translate(cx - CHURCH.wide * R / 2, cy + CHURCH.foot * R - tall * scale); g.scale(scale, scale);
    Art.draw(g, "church", CHURCH.units / 2, tall, tall);
    windowPlaces(windows).forEach(function (w, i) { pane(g, w[0], w[1], w[2], w[3], i < lit, 0.85 + 0.15 * Math.sin(t * 2 + i)); });
    g.restore();
    // warm light on the snow in front, brighter with each window
    var glow = g.createRadialGradient(cx, cy + R * 0.62, 0, cx, cy + R * 0.62, R * 0.55);
    glow.addColorStop(0, "rgba(255,205,110," + 0.4 * lit / windows + ")"); glow.addColorStop(1, "rgba(255,205,110,0)");
    g.save(); g.translate(0, (cy + R * 0.62) * 0.65); g.scale(1, 0.35); g.fillStyle = glow; g.fillRect(cx - R, cy - R, R * 2, R * 3); g.restore();
  }

  // ---------- the finch: rests on the birdhouse, then flies once around the church, behind it and in front ----------
  var FINCH = { size: 0.0046, first: 2.5, flight: 6, rest: 8, flapsPerSecond: 5, orbitX: 0.7, orbitY: -0.12, rise: 0.16, leave: 0.18, farSmaller: 0.35 };
  // where it is at time t: { x, y, behind, size, pose, way }
  function finchAt(perch, cx, cy, R, scene, t) {
    var turn = t - FINCH.first, cycle = FINCH.flight + FINCH.rest, size = FINCH.size * R, home = { x: perch.x, y: perch.y, behind: false, size: size, way: -1 };
    if (scene.finchLeaves !== undefined && t - scene.finchLeaves < FINCH.flight) turn = t - scene.finchLeaves;   // a shake startles it
    else if (turn >= 0) turn = turn % cycle;
    if (turn < 0 || turn >= FINCH.flight || scene.calm) { home.pose = turn > cycle - 1.5 ? "perched" : "fluffed"; return home; }
    function place(when) {
      var share = when / FINCH.flight, angle = share * 2 * Math.PI, out = Math.min(1, share / FINCH.leave, (1 - share) / FINCH.leave);
      out = out * out * (3 - 2 * out); // leaves and lands gently
      var x = cx + FINCH.orbitX * R * Math.cos(angle), y = cy + (FINCH.orbitY - FINCH.rise * Math.sin(angle * 2)) * R;
      return { x: perch.x + (x - perch.x) * out, y: perch.y + (y - perch.y) * out, depth: Math.sin(angle) * out };
    }
    var now = place(turn), next = place(Math.min(FINCH.flight, turn + 0.05));
    return { x: now.x, y: now.y, behind: now.depth > 0.12, size: size * (1 - FINCH.farSmaller * Math.max(0, now.depth) + FINCH.farSmaller * Math.max(0, -now.depth)),
      pose: Math.floor(t * FINCH.flapsPerSecond * 2) % 2 ? "wings_down" : "wings_up", way: next.x < now.x ? -1 : 1 };
  }
  function drawFinch(g, bird) { g.save(); g.translate(bird.x, bird.y); Finch.draw(g, bird.pose, bird.size, bird.way); g.restore(); }

  // ---------- the visitor: waddles across the front on every third shake ----------
  var VISITOR = { shakes: 3, seconds: 8, y: 0.88, tall: 0.4, waddle: 0.1, stepsPerSecond: 1.6 };
  function visitor(g, cx, cy, R, age) {
    var share = age / VISITOR.seconds, step = age * VISITOR.stepsPerSecond * Math.PI;
    g.save();
    g.translate(cx + (1.25 - 2.5 * share) * R, cy + VISITOR.y * R - Math.abs(Math.sin(step)) * 0.025 * R);
    g.rotate(Math.sin(step) * VISITOR.waddle);
    Art.draw(g, "penguin", 0, 0, VISITOR.tall * R);
    g.restore();
  }

  // draw the globe with its top-left at (x, y), w wide (its height is GLOBE_HEIGHT times w); t is seconds
  function draw(g, x, y, w, opts, scene, t, fonts) {
    var R = w * 0.46, cx = x + w / 2, cy = y + R + w * 0.03;
    var look = scene.look || { x: 0, y: 0 }; // where you're looking, -1 to 1 each way
    var items = opts.items || [], windows = Math.max(1, opts.windows || 1), lit = Math.min(windows, opts.lit || 0);

    // glow behind the glass
    var halo = g.createRadialGradient(cx, cy, R * 0.6, cx, cy, R * HALO);
    halo.addColorStop(0, "rgba(255,223,158,0.3)"); halo.addColorStop(0.85, "rgba(255,223,158,0.3)"); halo.addColorStop(1, "rgba(79,227,193,0)");
    g.fillStyle = halo; g.beginPath(); g.arc(cx, cy, R * HALO, 0, Math.PI * 2); g.fill();

    g.save();
    g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.clip();

    // the night inside
    var sky = g.createLinearGradient(0, cy - R, 0, cy + R);
    sky.addColorStop(0, C.deep); sky.addColorStop(0.55, C.night); sky.addColorStop(1, "#16305e");
    g.fillStyle = sky; g.fillRect(cx - R, cy - R, R * 2, R * 2);

    // stars
    layer(g, R, look, DEPTH.sky, function () {
    scene.stars.forEach(function (s) {
      g.globalAlpha = 0.45 + 0.45 * Math.sin(t * 1.5 + s.tw);
      g.fillStyle = C.ice; g.beginPath(); g.arc(cx + s.x * R, cy + s.y * R, s.s * R, 0, Math.PI * 2); g.fill();
    });
    g.globalAlpha = 1;
    });

    // northern lights: two soft ribbons
    layer(g, R, look, DEPTH.lights, function () {
    [[C.teal, 0, -0.42], [scene.hue > 0.5 ? C.rose : C.violet, 1.7, -0.3]].forEach(function (band) {
      var grad = g.createLinearGradient(cx - R, 0, cx + R, 0);
      grad.addColorStop(0, "rgba(0,0,0,0)"); grad.addColorStop(0.5, band[0]); grad.addColorStop(1, "rgba(0,0,0,0)");
      g.save();
      g.globalAlpha = 0.38; g.fillStyle = grad;
      g.shadowColor = band[0]; g.shadowBlur = R * 0.25;
      g.beginPath();
      for (var i = 0; i <= 40; i++) {
        var px = -1 + i / 20, py = band[2] + 0.07 * Math.sin(px * 3 + scene.wave + band[1] + t * 0.4);
        if (i === 0) g.moveTo(cx + px * R, cy + py * R); else g.lineTo(cx + px * R, cy + py * R);
      }
      for (i = 40; i >= 0; i--) {
        var qx = -1 + i / 20, qy = band[2] + 0.17 + 0.05 * Math.sin(qx * 2.4 + scene.wave + band[1] + t * 0.3);
        g.lineTo(cx + qx * R, cy + qy * R);
      }
      g.closePath(); g.fill(); g.restore();
    });

    });

    if (opts.star) layer(g, R, look, DEPTH.star, function () { // for every Bird Prints scale
      g.shadowColor = C.frost; g.shadowBlur = R * (0.13 + 0.04 * Math.sin(t * 1.8));
      Art.draw(g, "star-of-david", cx + SKY_STAR.x * R, cy + (SKY_STAR.y + SKY_STAR.tall / 2) * R, SKY_STAR.tall * R);
    });

    // snowy hills
    function hill(dx, dy, rx, ry, top, bottom) {
      var grad = g.createLinearGradient(0, cy + (dy - ry) * R, 0, cy + (dy + ry) * R);
      grad.addColorStop(0, top); grad.addColorStop(1, bottom);
      g.fillStyle = grad; g.beginPath(); g.ellipse(cx + dx * R, cy + dy * R, rx * R, ry * R, 0, 0, Math.PI * 2); g.fill();
    }
    layer(g, R, look, DEPTH.hills, function () {
    hill(-0.55, 0.62, 0.8, 0.35, "#cfe0f7", "#8fa9cf");
    hill(0.6, 0.66, 0.75, 0.33, "#d7e6fa", "#93acd2");
    });

    // trees, the finch when it's behind the church, then the church
    layer(g, R, look, DEPTH.trees, function () {
      scene.trees.forEach(function (tr, i) { Art.draw(g, i % 2 ? "tree-slim" : "tree-wide", cx + tr.x * R, cy + (tr.y + 0.06) * R, tr.s * TREE_TALL * R); });
    });
    var bird = items.indexOf("bird") >= 0 && scene.perch ? finchAt(scene.perch, cx, cy, R, scene, t) : null; // the perch is from the last frame
    if (bird && bird.behind) drawFinch(g, bird);
    layer(g, R, look, DEPTH.ground, function () { hill(0, 0.96, 1.3, 0.5, "#f4f8ff", "#b9cbe6"); });
    layer(g, R, look, DEPTH.church, function () { church(g, cx, cy, R, windows, lit, t); });

    // keepsakes standing in the snow in front of the church, in spots that depend on the seed
    scene.perch = drawKeepsakes(g, cx, cy, R, items, opts.instrument, t, rng(String(opts.seed || "pcyo") + ":keepsakes"), look);
    if (scene.perch && !(bird && bird.behind)) drawFinch(g, bird || finchAt(scene.perch, cx, cy, R, scene, t));
    if (scene.visitorAge !== undefined && scene.visitorAge < VISITOR.seconds) visitor(g, cx, cy, R, scene.visitorAge);

    // falling snow
    g.fillStyle = "rgba(255,255,255,0.92)";
    scene.flakes.forEach(function (f, i) {
      if (f.s > BIG_FLAKE && drawSnowflake(g, i, f, cx, cy, R)) return;
      g.beginPath(); g.arc(cx + f.x * R, cy + f.y * R, f.s * R, 0, Math.PI * 2); g.fill();
    });
    // gold glitter from a shake, twinkling as it fades
    (scene.glitter || []).forEach(function (s) {
      g.globalAlpha = Math.max(0, Math.min(1, s.life * 1.4)) * (0.6 + 0.4 * Math.sin(t * 9 + s.twinkle));
      g.fillStyle = s.snow ? "#ffffff" : s.twinkle > 3 ? C.gold : C.goldHi; // extra snow, or half deep and half pale gold
      g.beginPath(); g.arc(cx + s.x * R, cy + s.y * R, s.s * R, 0, Math.PI * 2); g.fill();
    });
    g.globalAlpha = 1;

    g.restore(); // end of the inside

    // the wooden base, then the glass in front of it
    var base = Art.shown("globe-base");
    if (base) {
      var baseWide = BASE.wide * R, baseTop = cy + BASE.top * R;
      g.save(); g.beginPath(); g.rect(x, y, w, w * GLOBE_HEIGHT); g.arc(cx, cy, R, 0, Math.PI * 2, true); g.clip("evenodd"); // only outside the glass
      g.imageSmoothingQuality = "high"; g.drawImage(base, cx - baseWide / 2, baseTop, baseWide, y + w * GLOBE_HEIGHT - baseTop);
      g.restore();
    }
    glass(g, cx, cy, R, look);
    if (opts.plate) {
      var pw = R * PLATE.wide, ph = R * PLATE.tall, px0 = cx - pw / 2, py0 = cy + R * PLATE.middle - ph / 2;
      var brass = g.createLinearGradient(px0, py0, px0 + pw, py0 + ph);
      brass.addColorStop(0, "#f7d774"); brass.addColorStop(0.45, "#ffeeb0"); brass.addColorStop(0.55, "#f3cb5c"); brass.addColorStop(1, "#e2b03c");
      g.fillStyle = brass; roundRect(g, px0, py0, pw, ph, ph * 0.5); g.fill();
      g.strokeStyle = "#7a4a12"; g.lineWidth = Math.max(1, R * 0.01); g.stroke();
      g.fillStyle = "#3a1d05"; g.textAlign = "center"; g.textBaseline = "middle";
      var fs = ph * 0.62;
      g.font = "700 " + fs + "px " + ((fonts && fonts.body) || "sans-serif");
      while (g.measureText(opts.plate).width > pw * 0.9 && fs > 6) { fs -= 1; g.font = "700 " + fs + "px " + ((fonts && fonts.body) || "sans-serif"); }
      g.fillText(opts.plate, cx, py0 + ph / 2 + fs * 0.05);
    }
    if (opts.pin) { // the surprise window's heart pin, on the base
      g.save(); g.translate(cx + PIN.x * R, cy + PIN.y * R); g.rotate(PIN.tilt);
      g.shadowColor = "rgba(20,8,0,0.55)"; g.shadowBlur = R * 0.03; g.shadowOffsetY = R * 0.012;
      heartPin(g, PIN.tall * R / 100); g.restore();
    }
  }

  // the base's picture and its name plate, in fractions of the radius, from the middle of the glass
  var BASE = { wide: 1.62, top: 0.69 };
  var PIN = { x: 0.6, y: 1.12, tall: 0.3, tilt: 0.14 }; // where its point is
  var PLATE = { wide: 1.1, tall: 0.17, middle: 1.14 };
  // a ball of glass: darker toward its edge, a bright rim, and two window reflections that slide as you look around
  function glass(g, cx, cy, R, look) {
    g.save();
    var edge = g.createRadialGradient(cx, cy, R * 0.72, cx, cy, R);
    edge.addColorStop(0, "rgba(150,190,240,0)"); edge.addColorStop(0.8, "rgba(140,180,235,0.22)"); edge.addColorStop(1, "rgba(200,225,255,0.5)");
    g.fillStyle = edge; g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.fill();
    g.strokeStyle = "rgba(235,245,255,0.75)"; g.lineWidth = Math.max(1.2, R * 0.01); g.stroke();
    var slide = look.x * 0.12, shine = g.createLinearGradient(cx - R, cy - R, cx - R * 0.2, cy);
    shine.addColorStop(0, "rgba(255,255,255,0.75)"); shine.addColorStop(1, "rgba(255,255,255,0.12)"); g.fillStyle = shine;
    [[1.03, 1.12], [1.135, 1.22]].forEach(function (pane) {
      g.beginPath(); g.arc(cx, cy, R * 0.93, Math.PI * (pane[0] + slide), Math.PI * (pane[1] + slide));
      g.arc(cx, cy, R * 0.8, Math.PI * (pane[1] + slide), Math.PI * (pane[0] + slide), true); g.closePath(); g.fill();
    });
    g.restore();
  }

  function roundRect(g, x, y, w, h, r) {
    g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
  }

  // one of Case's snowflakes, turning as it falls; false while its picture is still loading
  function drawSnowflake(g, i, f, cx, cy, R) {
    var size = f.s * FLAKE_PICTURE * R;
    g.save(); g.translate(cx + f.x * R, cy + f.y * R); g.rotate(f.drift + (f.x + f.y) * 2);
    var drawn = Art.draw(g, SNOWFLAKES[i % SNOWFLAKES.length], 0, size / 2, size);
    g.restore();
    return drawn;
  }

  // ---------- the shake: a storm of snow and glitter that swirls, then settles ----------
  var STORM_SECONDS = 4;        // how long a shake keeps the snow whirling
  var SWIRL_SPIN = 3.2;         // how fast the vortex turns at the start (it winds down as the storm ends)
  var SWIRL_GRAB = 5;           // how quickly flakes are pulled into the vortex
  var STORM_JITTER = 2.5;       // random tumbling on top of the swirl
  var STORM_DAMPING = 0.75;     // speed kept per second during a storm (the calm drift keeps 0.35)
  var CALM_DAMPING = 0.35;
  var CALM_SWAY = 0.07;         // how far flakes wander sideways as they fall
  var GLASS_EDGE = 0.96;        // flakes bounce back inside this radius while swirling
  var GLITTER_COUNT = 110;      // gold sparkles added by each shake
  var BURST_COUNT = 140;        // extra snowflakes stirred up by each shake (they melt away as it settles)
  var GLITTER_SECONDS = 5;      // how long a sparkle lasts
  var WOBBLE_DEGREES = 6;       // how far the globe rocks on its base
  var WOBBLE_PER_SECOND = 2.2;  // rocks back and forth this many times a second

  // how strong the storm is now: 1 just after a shake, easing to 0 at the end
  function stormStrength(scene) { return scene.storm > 0 ? Math.pow(scene.storm / STORM_SECONDS, 1.5) : 0; }

  // move one flake or sparkle: drift down when calm; during a storm, swirl around the middle and stay in the glass
  function moveFlake(f, dt, calm, swirl, strength) {
    f.vx *= Math.pow(strength > 0 ? STORM_DAMPING : CALM_DAMPING, dt);
    f.vy *= Math.pow(strength > 0 ? STORM_DAMPING : CALM_DAMPING, dt);
    if (strength > 0) {
      f.vx += (-f.y * swirl - f.vx) * SWIRL_GRAB * strength * dt + (Math.random() - 0.5) * STORM_JITTER * strength * dt;
      f.vy += (f.x * swirl - f.vy) * SWIRL_GRAB * strength * dt + (Math.random() - 0.5) * STORM_JITTER * strength * dt;
    }
    f.x += (f.vx + Math.sin(f.drift + f.y * 5) * CALM_SWAY) * dt;
    f.y += (f.vy + (calm ? 0 : (0.06 + f.s * 4) * (1 - strength))) * dt;
    var d = Math.sqrt(f.x * f.x + f.y * f.y);
    if (strength > 0 && d > GLASS_EDGE) { // bounce off the glass instead of leaving the globe
      var nx = f.x / d, ny = f.y / d, out = f.vx * nx + f.vy * ny;
      f.x = nx * GLASS_EDGE; f.y = ny * GLASS_EDGE;
      if (out > 0) { f.vx -= 1.6 * out * nx; f.vy -= 1.6 * out * ny; }
      return;
    }
    if (f.y > 1.05) { f.y = -1.05; f.x = Math.random() * 2 - 1; }
    if (f.y < -1.1) f.y = 1.0;
    if (f.x > 1.05) f.x = -1.05; if (f.x < -1.05) f.x = 1.05;
  }

  // move the snow one step: drifting down, or swirling while a shake's storm lasts
  function step(scene, dt, calm) {
    var strength = stormStrength(scene), swirl = SWIRL_SPIN * strength * (scene.spinWay || 1);
    scene.flakes.forEach(function (f) { moveFlake(f, dt, calm, swirl, strength); });
    scene.glitter = (scene.glitter || []).filter(function (s) {
      moveFlake(s, dt, calm, swirl * 1.15, strength);
      s.life -= dt / GLITTER_SECONDS;
      return s.life > 0;
    });
    if (scene.visitorAge !== undefined) scene.visitorAge += dt;
    if (scene.storm > 0) { scene.storm = Math.max(0, scene.storm - dt); scene.stormAge = (scene.stormAge || 0) + dt; }
  }

  // start (or stir up again) a storm: flakes get a big kick, gold glitter bursts out, the vortex picks a direction
  function startStorm(scene) {
    scene.storm = STORM_SECONDS; scene.stormAge = 0;
    scene.spinWay = Math.random() < 0.5 ? -1 : 1;
    scene.flakes.forEach(function (f) { f.vx = (Math.random() - 0.5) * 3.2; f.vy = -0.8 - Math.random() * 1.8; });
    scene.glitter = scene.glitter || [];
    for (var i = 0; i < GLITTER_COUNT + BURST_COUNT; i++) { // sparkles and extra snow, kicked up from the ground
      var a = Math.random() * Math.PI * 2, r = Math.random() * 0.6, isSnow = i >= GLITTER_COUNT;
      scene.glitter.push({ x: Math.cos(a) * r, y: 0.5 + Math.sin(a) * r * 0.4, vx: (Math.random() - 0.5) * 3.5, vy: -1.2 - Math.random() * 2.2,
        s: isSnow ? 0.006 + Math.random() * 0.01 : 0.008 + Math.random() * 0.012, drift: Math.random() * 6,
        life: 0.6 + Math.random() * 0.4, twinkle: Math.random() * 6, snow: isSnow });
    }
  }

  // how far the whole globe is rocked now (radians): a quick wobble that fades with the storm
  function wobbleAngle(scene) {
    var strength = stormStrength(scene);
    return strength > 0 ? WOBBLE_DEGREES * Math.PI / 180 * strength * Math.sin((scene.stormAge || 0) * WOBBLE_PER_SECOND * Math.PI * 2) : 0;
  }

  function fontsFrom(el) {
    var cs = function (sel, fallback) {
      var e = el && el.ownerDocument.querySelector(sel);
      return e ? getComputedStyle(e).fontFamily : fallback;
    };
    return { title: cs(".yir-title", "Georgia, serif"), body: cs(".yir", "system-ui, sans-serif") };
  }

  var SWAY = { speed: 0.45, reach: 0.5, follow: 4 };       // looking around by itself, and how quickly the view follows
  var TILT_DEGREES = 25, HELD_AT_DEGREES = 45;             // tilting the phone this far looks all the way; how phones are held
  var SHARPEST = 2;                                        // pixels per CSS pixel at most: more only slows phones down
  function mount(canvas, opts) {
    var g = canvas.getContext("2d");
    var scene = layout(opts), fonts = fontsFrom(canvas), running = true, last = 0, t0 = performance.now();
    var still = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    function size() {
      var dpr = Math.min(window.devicePixelRatio || 1, SHARPEST), w = canvas.clientWidth || 288;
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(w * GLOBE_HEIGHT * dpr);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      return w;
    }
    var w = size();
    scene.look = { x: 0, y: 0 }; scene.calm = still;
    var wanted = null;                                   // where the family is looking; null: let it sway by itself
    function lookAround(dt, t) {
      var to = wanted || { x: Math.sin(t * SWAY.speed) * SWAY.reach, y: 0 }, share = Math.min(1, dt * SWAY.follow);
      scene.look.x += (to.x - scene.look.x) * share; scene.look.y += (to.y - scene.look.y) * share;
    }
    function aim(x, y) { wanted = { x: Math.max(-1, Math.min(1, x)), y: Math.max(-1, Math.min(1, y)) }; if (still) { scene.look = wanted; requestAnimationFrame(frame); } }
    function onMove(e) { var box = canvas.getBoundingClientRect(); aim((e.clientX - box.left) / box.width * 2 - 1, (e.clientY - box.top) / box.height * 2 - 1); }
    function onLeave() { wanted = null; }
    function onTilt(e) { if (e.gamma !== null && !still) aim(e.gamma / TILT_DEGREES, (e.beta - HELD_AT_DEGREES) / TILT_DEGREES); }
    canvas.addEventListener("pointermove", onMove); canvas.addEventListener("pointerleave", onLeave); canvas.addEventListener("pointercancel", onLeave);
    // phones that share their tilt without asking first (iPhones ask, so there it's dragging only)
    var tilts = window.DeviceOrientationEvent && !window.DeviceOrientationEvent.requestPermission;
    if (tilts) window.addEventListener("deviceorientation", onTilt);
    Art.load(SCENERY.concat(picturesFor(opts.items || [], opts.instrument), opts.star ? ["star-of-david"] : [])).then(function () {
      if (still) { requestAnimationFrame(frame); requestAnimationFrame(frame); } // twice: the finch needs to know where its birdhouse is
    });
    function frame(now) {
      if (!running) return;
      var t = (now - t0) / 1000, dt = Math.min(0.05, (now - (last || now)) / 1000);
      last = now;
      if (!still) { step(scene, dt); lookAround(dt, t); }
      scene.now = t;
      g.clearRect(0, 0, w, w * GLOBE_HEIGHT);
      var tilt = still ? 0 : wobbleAngle(scene);
      g.save();
      if (tilt) { g.translate(w / 2, w * 1.1); g.rotate(tilt); g.translate(-w / 2, -w * 1.1); } // rock on the base
      draw(g, 0, 0, w, opts, scene, still ? 0 : t, fonts);
      g.restore();
      if (!still) requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
    function onResize() { w = size(); if (still) requestAnimationFrame(frame); }
    window.addEventListener("resize", onResize);
    return {
      update: function (o) { for (var k in o) opts[k] = o[k]; if (still) requestAnimationFrame(frame); },
      shake: function () {
        if (still) { // reduced motion: one calm stir, no storm, no rocking
          scene.flakes.forEach(function (f) { f.vx = (Math.random() - 0.5) * 2.4; f.vy = -0.6 - Math.random() * 1.4; });
          step(scene, 0.3, true); requestAnimationFrame(frame);
          return;
        }
        startStorm(scene);
        scene.finchLeaves = scene.now;
        scene.shakes = (scene.shakes || 0) + 1;
        if (scene.shakes % VISITOR.shakes === 0) scene.visitorAge = 0;
      },
      stop: function () { running = false; window.removeEventListener("resize", onResize); window.removeEventListener("deviceorientation", onTilt); }
    };
  }

  // a little music-box chime for a shake, played into `output` (the page's audio, so the page can stop it)
  function chime(audio, output) {
    if (!audio) return;
    [1046.5, 1318.5, 1568, 2093, 1568, 1318.5, 1760].forEach(function (f, i) {
      var o = audio.createOscillator(), v = audio.createGain(), at = audio.currentTime + 0.03 + i * 0.11;
      o.type = "sine"; o.frequency.value = f;
      v.gain.setValueAtTime(0.0001, at); v.gain.exponentialRampToValueAtTime(0.12, at + 0.01);
      v.gain.exponentialRampToValueAtTime(0.0001, at + 0.8);
      o.connect(v); v.connect(output); o.start(at); o.stop(at + 0.85);
    });
  }

  var CARD_GLOBE = 700, CARD_TOP = 240; // the globe's width and place on the shared picture
  // the picture to share: the globe on a night sky, with a few words and where it's from
  function card(opts) {
    return Art.load(SCENERY.concat(picturesFor(opts.items || [], opts.instrument), ["star-of-david"])).then(function () { return paintCard(opts); });
  }
  function paintCard(opts) {
    var W = 1080, H = 1350, cv = document.createElement("canvas");
    cv.width = W; cv.height = H;
    var g = cv.getContext("2d"), scene = layout(opts), fonts = opts.fonts || fontsFrom(document.querySelector(".yir"));
    // swirl the snow a little so the picture looks like a just-shaken globe
    scene.flakes.forEach(function (f) { f.y = f.y * 0.95; });
    var bg = g.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, "#14244f"); bg.addColorStop(0.5, C.night); bg.addColorStop(1, C.deep);
    g.fillStyle = bg; g.fillRect(0, 0, W, H);
    var r = rng("sky" + (opts.seed || ""));
    for (var i = 0; i < 120; i++) {
      g.globalAlpha = 0.2 + r() * 0.6; g.fillStyle = C.ice;
      g.beginPath(); g.arc(r() * W, r() * H, 0.8 + r() * 2, 0, Math.PI * 2); g.fill();
    }
    g.globalAlpha = 1;
    g.textAlign = "center"; g.textBaseline = "alphabetic";
    g.fillStyle = C.frost; g.font = "700 30px " + fonts.body;
    if ("letterSpacing" in g) g.letterSpacing = "5px";
    g.fillText((opts.kicker || "").toUpperCase(), W / 2, 110);
    if ("letterSpacing" in g) g.letterSpacing = "0px";
    g.fillStyle = C.ice; g.font = "700 76px " + fonts.title;
    g.shadowColor = "rgba(155,140,255,0.8)"; g.shadowBlur = 30;
    g.fillText(opts.title || "", W / 2, 200);
    g.shadowBlur = 0;
    scene.calm = true;
    draw(document.createElement("canvas").getContext("2d"), 0, 0, CARD_GLOBE, opts, scene, 0.8, fonts); // a first pass finds the finch's perch
    if (scene.perch) { scene.perch.x += (W - CARD_GLOBE) / 2; scene.perch.y += CARD_TOP; }
    draw(g, (W - CARD_GLOBE) / 2, CARD_TOP, CARD_GLOBE, opts, scene, 0.8, fonts);
    var yy = CARD_TOP + CARD_GLOBE * GLOBE_HEIGHT + 70;
    (opts.lines || []).forEach(function (line, k) {
      g.fillStyle = k === 0 ? C.frost : C.ice;
      g.font = (k === 0 ? "700 38px " : "600 40px ") + fonts.body;
      wrap(g, line, W / 2, yy, W - 160, 48).forEach(function () { yy += 48; });
      yy += 10;
    });
    g.fillStyle = "rgba(238,246,255,0.7)"; g.font = "500 28px " + fonts.body;
    g.fillText(opts.footer || "", W / 2, H - 50);
    return new Promise(function (resolve) { cv.toBlob(resolve, "image/png"); });
  }

  // write text centred and wrapped; returns the lines drawn
  function wrap(g, text, x, y, maxW, lh) {
    var words = String(text).split(/\s+/), lines = [], cur = "";
    words.forEach(function (w) {
      var test = cur ? cur + " " + w : w;
      if (g.measureText(test).width > maxW && cur) { lines.push(cur); cur = w; } else cur = test;
    });
    if (cur) lines.push(cur);
    lines.forEach(function (l, i) { g.fillText(l, x, y + i * lh); });
    return lines;
  }

  window.PCYOSnowGlobe = { mount: mount, card: card, icon: icon, chime: chime };
})();
