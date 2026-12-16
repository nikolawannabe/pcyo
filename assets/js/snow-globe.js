/*
  The snow globe at the end of the year-in-review game (/game/), drawn on a <canvas>.

  Each family's globe is generated from their own year: one lit window in the little concert hall per
  stop they finished, their keepsakes standing in the snow, and a seed (their code, or their group)
  that places the trees, stars and northern lights. Snow falls; "shake" swirls it.

  PCYOSnowGlobe.mount(canvas, opts) draws it live and returns { update(opts), shake(), stop() }.
  PCYOSnowGlobe.card(opts) resolves to a PNG Blob (1080×1350) to share with friends and family.
  PCYOSnowGlobe.icon(key, px, instrument) is one keepsake as a small canvas; .chime() rings a shake chime.
  Keepsakes (drawn here, so they look the same on every phone): ticket, snowman, star, bell, stand, shaker, ant, scarf, drum,
  bouquet, metronome, trumpet, bust, rosin, campfire, ornament, violin, viola, cello, bass, and
  "instrument" (the player's own).
  opts: { items: ["ticket", "instrument", …], instrument: "cello", windows: 5, lit: 3, seed: "…", plate: "2026 · Beginners",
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

  // a string instrument: violin, viola, cello or bass, by how tall it stands
  function instrument(kind) {
    var tall = { violin: 0.8, viola: 0.86, cello: 1.15, bass: 1.32 }[kind] || 0.8;
    return function (g, u) {
      g.save(); g.scale(tall * 0.62, tall); // bodies are narrow; the bigger ones taller
      var k = 1 / 0.62;
      // body: an hourglass from two rounded bouts
      g.fillStyle = WOOD;
      ell(g, u, 0, -22, 26, 20); g.fill();
      ell(g, u, 0, -56, 21, 17); g.fill();
      g.fillRect(-14 * u, -50 * u, 28 * u, 22 * u);
      g.fillStyle = WOOD_HI; ell(g, u, -8, -26, 9, 12, 0.3); g.globalAlpha = 0.35; g.fill(); g.globalAlpha = 1;
      // f-holes, fingerboard, strings, bridge, tailpiece
      g.strokeStyle = WOOD_DK; g.lineWidth = 2.4 * u; g.lineCap = "round";
      g.beginPath(); g.moveTo(-11 * u, -46 * u); g.quadraticCurveTo(-15 * u, -36 * u, -11 * u, -26 * u); g.stroke();
      g.beginPath(); g.moveTo(11 * u, -46 * u); g.quadraticCurveTo(15 * u, -36 * u, 11 * u, -26 * u); g.stroke();
      g.fillStyle = "#1a1410"; g.fillRect(-4.5 * u, -108 * u, 9 * u, 70 * u);
      g.fillStyle = "#2a1d14"; poly(g, u, [-6, -14, 6, -14, 3, -2, -3, -2]); g.fill();
      g.fillStyle = "#e8c37a"; g.fillRect(-9 * u, -33 * u, 18 * u, 3 * u);
      g.strokeStyle = "rgba(240,240,240,0.85)"; g.lineWidth = 0.8 * u;
      for (var s = -1.5; s <= 1.5; s++) { g.beginPath(); g.moveTo(s * 2.2 * u, -108 * u); g.lineTo(s * 2.8 * u, -10 * u); g.stroke(); }
      // pegbox and scroll
      g.fillStyle = WOOD_DK; g.fillRect(-4.5 * u, -122 * u, 9 * u, 15 * u);
      g.fillStyle = WOOD; circle(g, u, 0, -126, 6.5); g.fill();
      g.strokeStyle = WOOD_DK; g.lineWidth = 2 * u; g.beginPath(); g.arc(0, -126 * u, 3.2 * u, 0, Math.PI * 1.6); g.stroke();
      g.fillStyle = "#1a1410"; g.fillRect(-9 * u, -117 * u, 4 * u, 3 * u); g.fillRect(5 * u, -113 * u, 4 * u, 3 * u);
      if (tall > 1.2) { g.strokeStyle = "#999"; g.lineWidth = 2 * u * k; g.beginPath(); g.moveTo(0, -2 * u); g.lineTo(0, 6 * u); g.stroke(); }
      g.restore();
    };
  }

  var KEEPSAKES = {
    ticket: function (g, u) {
      g.save(); g.translate(0, -30 * u); g.rotate(-0.25);
      g.fillStyle = "#e0484d"; roundRect(g, -40 * u, -22 * u, 80 * u, 44 * u, 5 * u); g.fill();
      g.fillStyle = "#16233f"; circle(g, u, -40, 0, 7); g.fill(); circle(g, u, 40, 0, 7); g.fill();
      g.strokeStyle = "#ffdf9e"; g.lineWidth = 2 * u; g.setLineDash([4 * u, 3 * u]);
      g.beginPath(); g.moveTo(18 * u, -18 * u); g.lineTo(18 * u, 18 * u); g.stroke(); g.setLineDash([]);
      g.fillStyle = "#ffdf9e"; star(g, u, -10, 0, 12, 5); g.fill();
      g.fillRect(24 * u, -8 * u, 10 * u, 3 * u); g.fillRect(24 * u, 0, 10 * u, 3 * u);
      g.restore();
    },
    snowman: function (g, u) {
      g.fillStyle = "#f4f8ff"; g.strokeStyle = "#b9cbe6"; g.lineWidth = 1.5 * u;
      circle(g, u, 0, -22, 24); g.fill(); g.stroke();
      circle(g, u, 0, -58, 17); g.fill(); g.stroke();
      circle(g, u, 0, -86, 12); g.fill(); g.stroke();
      g.fillStyle = "#e0484d"; g.fillRect(-13 * u, -76 * u, 26 * u, 6 * u); g.fillRect(4 * u, -74 * u, 6 * u, 16 * u);
      g.fillStyle = INK; g.fillRect(-11 * u, -98 * u, 22 * u, 4 * u); g.fillRect(-7 * u, -114 * u, 14 * u, 17 * u);
      circle(g, u, -4, -89, 1.8); g.fill(); circle(g, u, 4, -89, 1.8); g.fill();
      circle(g, u, 0, -60, 2); g.fill(); circle(g, u, 0, -50, 2); g.fill();
      g.fillStyle = "#f08a24"; poly(g, u, [0, -86, 13, -84, 0, -82]); g.fill();
    },
    star: function (g, u) {
      g.save(); g.shadowColor = "#ffdf9e"; g.shadowBlur = 18 * u;
      g.fillStyle = "#ffd54a"; star(g, u, 0, -62, 34, 14); g.fill(); g.restore();
      g.fillStyle = "#fff0c2"; star(g, u, -6, -68, 10, 4); g.fill();
      g.fillStyle = WOOD_DK; g.fillRect(-2.5 * u, -30 * u, 5 * u, 30 * u);
    },
    bell: function (g, u) {
      var gr = g.createRadialGradient(-10 * u, -48 * u, 2 * u, 0, -38 * u, 34 * u);
      gr.addColorStop(0, "#fff0c2"); gr.addColorStop(0.5, "#e0a526"); gr.addColorStop(1, "#8a5a10");
      g.fillStyle = gr; circle(g, u, 0, -38, 32); g.fill();
      g.strokeStyle = "#5a3a00"; g.lineWidth = 3 * u; g.beginPath(); g.moveTo(-18 * u, -30 * u); g.lineTo(18 * u, -30 * u); g.stroke();
      g.fillStyle = "#5a3a00"; circle(g, u, 0, -24, 5); g.fill();
      g.fillStyle = "#c0392b"; poly(g, u, [0, -72, -24, -86, -22, -66]); g.fill(); poly(g, u, [0, -72, 24, -86, 22, -66]); g.fill();
      poly(g, u, [0, -72, -10, -60, -4, -58]); g.fill(); poly(g, u, [0, -72, 10, -60, 4, -58]); g.fill();
      circle(g, u, 0, -72, 5); g.fill();
    },
    stand: function (g, u) {
      g.strokeStyle = "#2a2f45"; g.lineWidth = 4 * u; g.lineCap = "round";
      g.beginPath(); g.moveTo(0, -60 * u); g.lineTo(0, -12 * u); g.moveTo(0, -12 * u); g.lineTo(-22 * u, 0); g.moveTo(0, -12 * u); g.lineTo(22 * u, 0); g.moveTo(0, -12 * u); g.lineTo(0, 2 * u); g.stroke();
      g.fillStyle = "#2a2f45"; poly(g, u, [-40, -104, 40, -104, 44, -60, -44, -60]); g.fill();
      g.fillStyle = "#fbf7ec"; poly(g, u, [-34, -116, 34, -116, 36, -66, -36, -66]); g.fill();
      g.strokeStyle = "#555"; g.lineWidth = 1 * u;
      for (var l = 0; l < 3; l++) for (var s = 0; s < 5; s++) {
        var yy = (-106 + l * 14 + s * 2) * u; g.beginPath(); g.moveTo(-28 * u, yy); g.lineTo(28 * u, yy); g.stroke();
      }
      g.fillStyle = INK; [[-18, -100], [-6, -97], [8, -103], [20, -99], [-12, -83], [6, -86]].forEach(function (n) { ell(g, u, n[0], n[1], 2.6, 2, -0.4); g.fill(); });
    },
    bouquet: function (g, u) {
      g.fillStyle = "#3f8f6b"; g.fillRect(-2 * u, -60 * u, 4 * u, 40 * u);
      [[-14, -66, "#ff9ccf"], [12, -70, "#ffd54a"], [0, -80, "#e0484d"], [-20, -50, "#9b8cff"], [20, -52, "#ff9ccf"], [-4, -60, "#fff0c2"]].forEach(function (f) {
        g.fillStyle = f[2]; for (var p = 0; p < 5; p++) { var a = p * 1.2566; circle(g, u, f[0] + Math.cos(a) * 6, f[1] + Math.sin(a) * 6, 5.5); g.fill(); }
        g.fillStyle = "#ffdf9e"; circle(g, u, f[0], f[1], 3.5); g.fill();
      });
      g.fillStyle = "#eef6ff"; poly(g, u, [-26, -44, 26, -44, 6, 0, -6, 0]); g.fill();
      g.fillStyle = "#e0484d"; g.fillRect(-9 * u, -24 * u, 18 * u, 5 * u);
    },
    // Sound Sprouts keepsakes: a shaker egg, the Ant Song's ant, a dance scarf for Classical Play, a hand drum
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
    ant: function (g, u) {
      g.strokeStyle = INK; g.lineWidth = 2.5 * u; g.lineCap = "round";
      [-14, 0, 14].forEach(function (x) { // three pairs of legs from the middle
        g.beginPath(); g.moveTo(x * 0.4 * u, -22 * u); g.lineTo((x - 6) * u, -4 * u); g.stroke();
      });
      g.fillStyle = "#3a2a2a"; ell(g, u, -26, -30, 15, 12, 0); g.fill(); ell(g, u, 0, -26, 10, 8, 0); g.fill(); circle(g, u, 22, -34, 10); g.fill();
      g.fillStyle = "#eef6ff"; circle(g, u, 25, -36, 3); g.fill(); g.fillStyle = INK; circle(g, u, 26, -36, 1.4); g.fill();
      g.strokeStyle = "#3a2a2a"; g.lineWidth = 2 * u;
      g.beginPath(); g.moveTo(24 * u, -43 * u); g.quadraticCurveTo(30 * u, -58 * u, 38 * u, -56 * u); g.stroke();
      g.beginPath(); g.moveTo(19 * u, -43 * u); g.quadraticCurveTo(20 * u, -60 * u, 28 * u, -62 * u); g.stroke();
    },
    scarf: function (g, u) {
      g.save(); g.translate(0, -60 * u);
      [["#ff9ccf", 0], ["#9b8cff", 10], ["#4fe3c1", 20]].forEach(function (band) { // a floating, waving scarf
        g.fillStyle = band[0]; g.beginPath();
        g.moveTo(-40 * u, (-20 + band[1]) * u);
        g.bezierCurveTo(-14 * u, (-40 + band[1]) * u, 10 * u, (0 + band[1]) * u, 40 * u, (-18 + band[1]) * u);
        g.lineTo(40 * u, (-8 + band[1]) * u);
        g.bezierCurveTo(10 * u, (10 + band[1]) * u, -14 * u, (-30 + band[1]) * u, -40 * u, (-10 + band[1]) * u);
        g.closePath(); g.fill();
      });
      g.restore();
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
    metronome: function (g, u) {
      g.fillStyle = WOOD; poly(g, u, [-30, 0, 30, 0, 12, -100, -12, -100]); g.fill();
      g.fillStyle = WOOD_HI; poly(g, u, [-30, 0, -18, 0, -6, -100, -12, -100]); g.globalAlpha = 0.4; g.fill(); g.globalAlpha = 1;
      g.fillStyle = "#fbf7ec"; poly(g, u, [-16, -16, 16, -16, 6, -88, -6, -88]); g.fill();
      g.strokeStyle = "#999"; g.lineWidth = 1 * u;
      for (var i = 0; i < 7; i++) { var yy = -24 - i * 9; g.beginPath(); g.moveTo(-3 * u, yy * u); g.lineTo(3 * u, yy * u); g.stroke(); }
      g.save(); g.translate(0, -20 * u); g.rotate(0.28);
      g.strokeStyle = "#2a2f45"; g.lineWidth = 3 * u; g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -72 * u); g.stroke();
      g.fillStyle = "#e0a526"; g.fillRect(-6 * u, -56 * u, 12 * u, 9 * u);
      g.restore();
    },
    trumpet: function (g, u) {
      g.save(); g.translate(0, -22 * u); g.rotate(-0.12);
      var gr = g.createLinearGradient(0, -20 * u, 0, 20 * u);
      gr.addColorStop(0, "#fff0c2"); gr.addColorStop(0.5, "#e0a526"); gr.addColorStop(1, "#8a5a10");
      g.fillStyle = gr; g.strokeStyle = gr; g.lineWidth = 6 * u; g.lineCap = "round";
      g.beginPath(); g.moveTo(-46 * u, -4 * u); g.lineTo(20 * u, -4 * u); g.stroke();
      g.beginPath(); g.moveTo(-30 * u, 10 * u); g.lineTo(14 * u, 10 * u); g.arc(14 * u, 3 * u, 7 * u, Math.PI / 2, -Math.PI / 2, true); g.stroke();
      poly(g, u, [18, -6, 50, -24, 50, 16, 18, -2]); g.fill();
      ell(g, u, 50, -4, 5, 20); g.fill();
      g.fillStyle = "#8a5a10"; [-14, -4, 6].forEach(function (x) { g.fillRect((x - 2.5) * u, -22 * u, 5 * u, 30 * u); circle(g, u, x, -24, 4); g.fill(); });
      g.fillStyle = "#5a3a00"; ell(g, u, -48, -4, 3, 5); g.fill();
      g.restore();
    },
    bust: function (g, u) {
      g.fillStyle = "#6b6f86"; g.fillRect(-26 * u, -22 * u, 52 * u, 22 * u); g.fillRect(-30 * u, -26 * u, 60 * u, 6 * u);
      g.fillStyle = "#d9dbe6"; poly(g, u, [-30, -26, 30, -26, 20, -52, -20, -52]); g.fill();
      g.fillRect(-7 * u, -60 * u, 14 * u, 10 * u);
      ell(g, u, 0, -76, 15, 18); g.fill();
      g.fillStyle = "#f4f5fa"; [[-14, -86], [14, -86], [-17, -74], [17, -74], [0, -94], [-8, -92], [8, -92]].forEach(function (c) { circle(g, u, c[0], c[1], 7); g.fill(); });
      g.strokeStyle = "#8a8ea4"; g.lineWidth = 1.5 * u;
      g.beginPath(); g.moveTo(-6 * u, -74 * u); g.lineTo(-2 * u, -74 * u); g.moveTo(2 * u, -74 * u); g.lineTo(6 * u, -74 * u); g.moveTo(-4 * u, -65 * u); g.lineTo(4 * u, -65 * u); g.stroke();
    },
    rosin: function (g, u) {
      g.fillStyle = WOOD_DK; roundRect(g, -30 * u, -22 * u, 60 * u, 22 * u, 4 * u); g.fill();
      g.fillStyle = WOOD; roundRect(g, -30 * u, -26 * u, 60 * u, 8 * u, 3 * u); g.fill();
      var gr = g.createRadialGradient(-6 * u, -34 * u, 1, 0, -30 * u, 22 * u);
      gr.addColorStop(0, "#ffe39a"); gr.addColorStop(1, "#c98a1a");
      g.fillStyle = gr; ell(g, u, 0, -30, 22, 9); g.fill();
      g.fillStyle = "rgba(255,255,255,0.45)"; ell(g, u, -8, -32, 6, 2); g.fill();
    },
    campfire: function (g, u) {
      g.save(); g.shadowColor = "#ffb44a"; g.shadowBlur = 20 * u;
      g.fillStyle = "#ff7a2f"; g.beginPath(); g.moveTo(0, -78 * u); g.quadraticCurveTo(26 * u, -40 * u, 16 * u, -14 * u);
      g.lineTo(-16 * u, -14 * u); g.quadraticCurveTo(-26 * u, -40 * u, 0, -78 * u); g.fill(); g.restore();
      g.fillStyle = "#ffd54a"; g.beginPath(); g.moveTo(0, -56 * u); g.quadraticCurveTo(14 * u, -32 * u, 8 * u, -16 * u);
      g.lineTo(-8 * u, -16 * u); g.quadraticCurveTo(-14 * u, -32 * u, 0, -56 * u); g.fill();
      g.save(); g.fillStyle = WOOD_DK; g.translate(0, -8 * u);
      g.rotate(0.3); roundRect(g, -30 * u, -5 * u, 60 * u, 10 * u, 5 * u); g.fill();
      g.rotate(-0.6); g.fillStyle = WOOD; roundRect(g, -30 * u, -5 * u, 60 * u, 10 * u, 5 * u); g.fill();
      g.restore();
    },
    ornament: function (g, u) {
      g.strokeStyle = "#e0a526"; g.lineWidth = 2 * u; g.beginPath(); g.arc(0, -82 * u, 6 * u, Math.PI, 0); g.stroke();
      g.fillStyle = "#e0a526"; g.fillRect(-7 * u, -78 * u, 14 * u, 8 * u);
      var gr = g.createRadialGradient(-10 * u, -50 * u, 2 * u, 0, -40 * u, 34 * u);
      gr.addColorStop(0, "#c9f7ea"); gr.addColorStop(0.5, "#4fe3c1"); gr.addColorStop(1, "#1c7a68");
      g.fillStyle = gr; circle(g, u, 0, -38, 32); g.fill();
      g.strokeStyle = "#eef6ff"; g.lineWidth = 2.4 * u; g.lineCap = "round";
      for (var i = 0; i < 6; i++) {
        var a = i * Math.PI / 3, ex = Math.cos(a) * 16, ey = -38 + Math.sin(a) * 16;
        g.beginPath(); g.moveTo(0, -38 * u); g.lineTo(ex * u, ey * u); g.stroke();
        g.beginPath(); g.moveTo(Math.cos(a) * 10 * u + Math.cos(a + 0.8) * 5 * u, (-38 + Math.sin(a) * 10) * u + Math.sin(a + 0.8) * 5 * u);
        g.lineTo(Math.cos(a) * 10 * u, (-38 + Math.sin(a) * 10) * u);
        g.lineTo(Math.cos(a) * 10 * u + Math.cos(a - 0.8) * 5 * u, (-38 + Math.sin(a) * 10) * u + Math.sin(a - 0.8) * 5 * u); g.stroke();
      }
    },
    violin: instrument("violin"), viola: instrument("viola"), cello: instrument("cello"), bass: instrument("bass")
  };
  // "instrument" means the player's own; old emoji keepsakes still work
  var EMOJI = { "🎟️": "ticket", "⛄": "snowman", "⭐": "star", "🔔": "bell", "🎻": "instrument", "🎼": "stand",
    "👏": "bouquet", "🗓️": "metronome", "🎺": "trumpet", "🔥": "campfire", "❄️": "ornament" };
  function keepsakeOf(key, instr) {
    key = EMOJI[key] || key;
    if (key === "instrument") key = KEEPSAKES[instr] ? instr : "violin";
    return KEEPSAKES[key] || null;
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
  // The longest year has 7 stops (Sprouts -> Beginners, Holiday Session); 9 spots leave room to grow.
  var SPOTS = [[-0.36, 0.72, 1], [0.38, 0.72, 1], [0.01, 0.79, 0.92], [-0.66, 0.6, 0.8], [0.67, 0.62, 0.8], [-0.12, 0.62, 0.7],
    [0.2, 0.6, 0.7], [-0.5, 0.5, 0.6], [0.52, 0.5, 0.6]];
  var EXTRA_SCALE = 0.55;   // a keepsake beyond the spots is drawn this much smaller...
  var EXTRA_SHIFT = 0.14;   // ...and this far (fraction of the radius) to the side of a spot, so none hides another

  function drawKeepsakes(g, cx, cy, R, items, instr, t, r) {
    var spots = SPOTS.slice(0, Math.max(items.length, 1));
    for (var i = spots.length - 1; i > 0; i--) { var j = Math.floor(r() * (i + 1)), tmp = spots[i]; spots[i] = spots[j]; spots[j] = tmp; }
    var placed = items.map(function (it, k) {
      if (spots[k]) return { it: it, at: spots[k] };
      var base = SPOTS[k % SPOTS.length], side = Math.floor(k / SPOTS.length) % 2 ? -1 : 1; // more than 9: squeeze in
      return { it: it, at: [base[0] + side * EXTRA_SHIFT, base[1] + 0.04, base[2] * EXTRA_SCALE] };
    });
    placed.sort(function (a, b) { return a.at[1] - b.at[1]; });
    placed.forEach(function (p, k) {
      var fn = keepsakeOf(p.it, instr);
      if (!fn) return;
      var u = R * 0.0040 * p.at[2], x = cx + p.at[0] * R, y = cy + p.at[1] * R;
      g.save();
      g.fillStyle = "rgba(40,60,110,0.25)"; g.beginPath(); g.ellipse(x, y + 2 * u, 36 * u, 8 * u, 0, 0, Math.PI * 2); g.fill();
      g.translate(x, y + Math.sin(t * 1.4 + k) * 0.8 * u);
      fn(g, u);
      g.restore();
    });
  }

  // a keepsake on its own, for the game's lists: a canvas css px square
  function icon(key, px, instr) {
    var c = document.createElement("canvas"), dpr = Math.min(window.devicePixelRatio || 1, 3);
    c.width = c.height = Math.round(px * dpr); // shown at px by the page's CSS (.yir-window__icon, .yir-keepsake__icon)
    c.setAttribute("aria-hidden", "true"); c.className = "yir-icon";
    var fn = keepsakeOf(key, instr), g = c.getContext("2d");
    if (!fn) return c;
    g.scale(dpr, dpr);
    var tall = /cello|bass/.test(key) || (key === "instrument" && /cello|bass/.test(instr || "")) ? 1.5 : 1.12;
    var u = px / (100 * tall);
    g.translate(px / 2, px * 0.94);
    fn(g, u);
    return c;
  }

  // draw the globe with its top-left at (x, y), w wide (its height is 1.13 w); t is seconds
  function draw(g, x, y, w, opts, scene, t, fonts) {
    var R = w * 0.46, cx = x + w / 2, cy = y + R + w * 0.03;
    var items = opts.items || [], windows = Math.max(1, opts.windows || 1), lit = Math.min(windows, opts.lit || 0);

    // glow behind the glass
    var halo = g.createRadialGradient(cx, cy, R * 0.6, cx, cy, R * 1.35);
    halo.addColorStop(0, "rgba(255,223,158,0.22)"); halo.addColorStop(1, "rgba(79,227,193,0)");
    g.fillStyle = halo; g.beginPath(); g.arc(cx, cy, R * 1.35, 0, Math.PI * 2); g.fill();

    g.save();
    g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.clip();

    // the night inside
    var sky = g.createLinearGradient(0, cy - R, 0, cy + R);
    sky.addColorStop(0, C.deep); sky.addColorStop(0.55, C.night); sky.addColorStop(1, "#16305e");
    g.fillStyle = sky; g.fillRect(cx - R, cy - R, R * 2, R * 2);

    // stars
    scene.stars.forEach(function (s) {
      g.globalAlpha = 0.45 + 0.45 * Math.sin(t * 1.5 + s.tw);
      g.fillStyle = C.ice; g.beginPath(); g.arc(cx + s.x * R, cy + s.y * R, s.s * R, 0, Math.PI * 2); g.fill();
    });
    g.globalAlpha = 1;

    // northern lights: two soft ribbons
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

    // snowy hills
    function hill(dx, dy, rx, ry, top, bottom) {
      var grad = g.createLinearGradient(0, cy + (dy - ry) * R, 0, cy + (dy + ry) * R);
      grad.addColorStop(0, top); grad.addColorStop(1, bottom);
      g.fillStyle = grad; g.beginPath(); g.ellipse(cx + dx * R, cy + dy * R, rx * R, ry * R, 0, 0, Math.PI * 2); g.fill();
    }
    hill(-0.55, 0.62, 0.8, 0.35, "#cfe0f7", "#8fa9cf");
    hill(0.6, 0.66, 0.75, 0.33, "#d7e6fa", "#93acd2");
    hill(0, 0.92, 1.2, 0.5, "#f4f8ff", "#b9cbe6");

    // trees
    scene.trees.forEach(function (tr) {
      var bx = cx + tr.x * R, by = cy + tr.y * R, s = tr.s * R;
      for (var k = 0; k < 3; k++) {
        var ty = by - k * s * 0.55, tw = s * (0.75 - k * 0.18);
        g.fillStyle = k % 2 ? C.pineHi : C.pine;
        g.beginPath(); g.moveTo(bx, ty - s * 0.75); g.lineTo(bx - tw, ty); g.lineTo(bx + tw, ty); g.closePath(); g.fill();
        g.fillStyle = "rgba(238,246,255,0.85)";
        g.beginPath(); g.moveTo(bx, ty - s * 0.75); g.lineTo(bx - tw * 0.35, ty - s * 0.48); g.lineTo(bx + tw * 0.35, ty - s * 0.48); g.closePath(); g.fill();
      }
    });

    // the little concert hall: one window per stop, lit for each one done
    var hw = R * 0.62, hh = R * 0.3, hx = cx - hw / 2, hy = cy + R * 0.22;
    g.fillStyle = "#2b2f5c"; g.fillRect(hx, hy, hw, hh);
    g.fillStyle = "#3a3f78"; g.fillRect(hx, hy, hw, hh * 0.14);
    g.fillStyle = "#23264a";
    g.beginPath(); g.moveTo(hx - hw * 0.08, hy); g.lineTo(cx, hy - hh * 0.75); g.lineTo(hx + hw * 1.08, hy); g.closePath(); g.fill();
    g.fillStyle = C.ice; // snow on the roof
    g.beginPath(); g.moveTo(hx - hw * 0.1, hy + 1); g.lineTo(cx, hy - hh * 0.8); g.lineTo(hx + hw * 1.1, hy + 1);
    g.lineTo(hx + hw * 0.95, hy - hh * 0.06); g.lineTo(cx, hy - hh * 0.6); g.lineTo(hx + hw * 0.05, hy - hh * 0.06); g.closePath(); g.fill();
    // a round window in the gable with a note in it
    g.fillStyle = lit ? C.frost : "#1a1d3c";
    g.beginPath(); g.arc(cx, hy - hh * 0.28, hh * 0.15, 0, Math.PI * 2); g.fill();
    var perRow = windows > 6 ? Math.ceil(windows / 2) : windows, rows = Math.ceil(windows / perRow);
    var ww = hw / (perRow * 1.6 + 0.6), wh = Math.min(hh * 0.62 / rows, ww * 1.5), gap = (hw - perRow * ww) / (perRow + 1);
    for (var i = 0; i < windows; i++) {
      var row = Math.floor(i / perRow), col = i % perRow;
      var wx = hx + gap + col * (ww + gap), wy = hy + hh * 0.22 + row * (wh + hh * 0.06);
      g.save();
      if (i < lit) {
        g.shadowColor = C.frost; g.shadowBlur = ww * 1.4;
        g.fillStyle = 0.85 + 0.15 * Math.sin(t * 2 + i) > 0.9 ? C.goldHi : C.frost;
      } else g.fillStyle = "#151834";
      g.fillRect(wx, wy, ww, wh);
      g.restore();
    }
    g.fillStyle = "#151834"; g.fillRect(cx - ww * 0.55, hy + hh * 0.98 - wh * 0.9, ww * 1.1, wh * 0.9);

    // keepsakes standing in the snow around the hall, in spots that depend on the seed
    drawKeepsakes(g, cx, cy, R, items, opts.instrument, t, rng(String(opts.seed || "pcyo") + ":keepsakes"));

    // falling snow
    g.fillStyle = "rgba(255,255,255,0.92)";
    scene.flakes.forEach(function (f) {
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

    // the glass: a rim, a shine and a reflection
    g.save();
    g.strokeStyle = "rgba(255,255,255,0.6)"; g.lineWidth = Math.max(1.5, R * 0.012);
    g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.stroke();
    var shine = g.createRadialGradient(cx - R * 0.42, cy - R * 0.5, 0, cx - R * 0.42, cy - R * 0.5, R * 0.55);
    shine.addColorStop(0, "rgba(255,255,255,0.32)"); shine.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = shine; g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.fill();
    g.strokeStyle = "rgba(255,255,255,0.35)"; g.lineWidth = R * 0.03; g.lineCap = "round";
    g.beginPath(); g.arc(cx, cy, R * 0.86, Math.PI * 1.12, Math.PI * 1.38); g.stroke();
    g.restore();

    // the golden base and its plate
    var by0 = cy + R * 0.8, bh = w * 1.13 - (by0 - y), topW = R * 1.25, botW = R * 1.6;
    var gold = g.createLinearGradient(0, by0, 0, by0 + bh);
    gold.addColorStop(0, C.goldHi); gold.addColorStop(0.35, C.gold); gold.addColorStop(1, C.goldInk);
    g.save();
    g.shadowColor = "rgba(255,223,158,0.55)"; g.shadowBlur = R * 0.2;
    g.fillStyle = gold;
    g.beginPath(); g.moveTo(cx - topW / 2, by0); g.lineTo(cx + topW / 2, by0);
    g.lineTo(cx + botW / 2, by0 + bh * 0.82); g.quadraticCurveTo(cx + botW / 2, by0 + bh, cx + botW / 2 - bh * 0.18, by0 + bh);
    g.lineTo(cx - botW / 2 + bh * 0.18, by0 + bh); g.quadraticCurveTo(cx - botW / 2, by0 + bh, cx - botW / 2, by0 + bh * 0.82);
    g.closePath(); g.fill();
    g.restore();
    if (opts.plate) {
      var pw = R * 1.3, ph = bh * 0.42, px0 = cx - pw / 2, py0 = by0 + bh * 0.34;
      g.fillStyle = "#1b1440"; roundRect(g, px0, py0, pw, ph, ph * 0.25); g.fill();
      g.strokeStyle = C.goldHi; g.lineWidth = Math.max(1, R * 0.008); g.stroke();
      g.fillStyle = C.frost; g.textAlign = "center"; g.textBaseline = "middle";
      var fs = ph * 0.5;
      g.font = "700 " + fs + "px " + ((fonts && fonts.body) || "sans-serif");
      while (g.measureText(opts.plate).width > pw * 0.9 && fs > 6) { fs -= 1; g.font = "700 " + fs + "px " + ((fonts && fonts.body) || "sans-serif"); }
      g.fillText(opts.plate, cx, py0 + ph / 2 + fs * 0.05);
    }
  }

  function roundRect(g, x, y, w, h, r) {
    g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
  }

  // ---------- the shake: a storm of snow and glitter that swirls, then settles ----------
  var STORM_SECONDS = 4;        // how long a shake keeps the snow whirling
  var SWIRL_SPIN = 3.2;         // how fast the vortex turns at the start (it winds down as the storm ends)
  var SWIRL_GRAB = 5;           // how quickly flakes are pulled into the vortex
  var STORM_JITTER = 2.5;       // random tumbling on top of the swirl
  var STORM_DAMPING = 0.75;     // speed kept per second during a storm (the calm drift keeps 0.35)
  var CALM_DAMPING = 0.35;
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
    f.x += (f.vx + Math.sin(f.drift + f.y * 4) * 0.02) * dt;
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

  function mount(canvas, opts) {
    var g = canvas.getContext("2d");
    var scene = layout(opts), fonts = fontsFrom(canvas), running = true, last = 0, t0 = performance.now();
    var still = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    function size() {
      var dpr = Math.min(window.devicePixelRatio || 1, 3), w = canvas.clientWidth || 288;
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(w * 1.13 * dpr);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      return w;
    }
    var w = size();
    function frame(now) {
      if (!running) return;
      var t = (now - t0) / 1000, dt = Math.min(0.05, (now - (last || now)) / 1000);
      last = now;
      if (!still) step(scene, dt);
      g.clearRect(0, 0, w, w * 1.13);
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
      },
      stop: function () { running = false; window.removeEventListener("resize", onResize); }
    };
  }

  // a little music-box chime for a shake (Web Audio; quiet, and silent where sound isn't allowed)
  var audio;
  function chime() {
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      audio = audio || new AC(); audio.resume();
      [1046.5, 1318.5, 1568, 2093, 1568, 1318.5, 1760].forEach(function (f, i) {
        var o = audio.createOscillator(), v = audio.createGain(), at = audio.currentTime + 0.03 + i * 0.11;
        o.type = "sine"; o.frequency.value = f;
        v.gain.setValueAtTime(0.0001, at); v.gain.exponentialRampToValueAtTime(0.12, at + 0.01);
        v.gain.exponentialRampToValueAtTime(0.0001, at + 0.8);
        o.connect(v); v.connect(audio.destination); o.start(at); o.stop(at + 0.85);
      });
    } catch (e) { /* no sound, no harm */ }
  }

  // the picture to share: the globe on a night sky, with a few words and where it's from
  function card(opts) {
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
    draw(g, (W - 760) / 2, 245, 760, opts, scene, 0.8, fonts);
    var yy = 245 + 760 * 1.13 + 70;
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
