/*
  Bird Prints, a game in the year-in-review and on a page of its own (bird-prints-page.js): a snowy fingerboard where a little bird plays a scale.
  Twigs brush the snow off the finger tapes, then the student taps where a string crosses a tape. A right step
  leaves footprints and sounds the note; a wrong one is covered by snow again, and the bird hops back.

  PCYOBirdPrints.mount(options) returns the game as an element. options:
    activity   the stop's `activity:` in data/year-in-review.yaml; what its fields mean is explained there
    instrument one of its `bird_prints.instruments`, plus `strings` (["G3", "D4", …], lowest first)
    scales     the scales to offer, first one first (["G", "D"]); names: what each is called ({ G: "G major" })
    scale      the one to open on, if not the first; picked(scale) is called whenever the student chooses one (optional)
    played     the scales this player has already finished
    labels     the game's words (bird_… ones are used here)
    play(hz)   sounds a note
    startSound(whenStopped), stopSound()  for Show me, which is music: see year-in-review.js
    done(scale) called when the student finishes a scale (each time)
    hide_picks true when the page has its own way to choose a scale (optional)
  An instrument may also have `written`, for scales worked out by scales.js: { [scale]: { fingers, reaches, notes } }, the
  finger and hand shape for each place, and how each note is spelled in that key. A scale that also comes back down has
  `turn` there, the first step on the way down, and may have `down`: { fingers, reaches, notes } for that half.
  The bird is the house finch in finch.js, the trees are pictures from game-art.js, colors and sizes from year-in-review.css (.yir-bird…).
  A place on the fingerboard is { string: 0 (lowest) to 3, semitones: above the open string }.
*/
(function () {
  "use strict";

  // ---------- how long things take, in ms ----------
  const TWIG_MS = 1300, TWIG_GAP_MS = 450, HOP_MS = 520, SHOW_ME_MS = 860, WRONG_STAYS_MS = 800, COVER_MS = 1100, YOUR_TURN_MS = 1800;
  const FRAME_MS = 16;

  // ---------- the drawing, in SVG units ----------
  const WIDTH = 320, HEIGHT = 580, HEADROOM = 22;         // headroom above the nut for the tallest bird
  const CENTER = 160, NUT_Y = 66, BOARD_LENGTH = 450;     // open strings are stepped on at NUT_Y
  const STRING_GAP = 44, STRING_FAN = 8;                  // strings spread a little toward the bridge
  const BOARD = { top: 48, bottom: 552, topLeft: 75, topRight: 245, bottomLeft: 58, bottomRight: 262 };
  const FIRST_POSITION = 6, PAST_LAST_LINE = .8;         // semitones of string shown: first position, or a bit past the last line
  const CROWDED = 9;                                      // with more semitones than this, note names go beside the prints, not under
  const REACH = 21;                                       // how close to a spot a tap must land
  const TWIG_LIFT = 19;
  const MARGIN_LETTERS = 6, FINGER_ROW = 17;              // how many letters fit beside the board, and the height of a row of them
  const LOW_TWO = 3;                                      // low second finger: one semitone above the first
  const TREES = [[26, 250, 54, "slim"], [297, 116, 54, "wide"], [27, 562, 74, "wide"], [298, 566, 58, "slim"]]; // [x, y of the trunk's foot, height, which]
  const TREE_SHAPE = { slim: 298 / 480, wide: 353 / 520 };  // each tree picture's width for its height
  const BIRD_ART_WIDTH = 60, SHAKE_AFTER_MS = 60, CELEBRATE_AFTER_MS = 350, PRINT_SCALE = 1.15;
  const NOTE_NAMES = ["C", "C♯", "D", "E♭", "E", "F", "F♯", "G", "G♯", "A", "B♭", "B"];
  const NATURALS = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

  const still = window.matchMedia("(prefers-reduced-motion: reduce)");

  // ---------- uneven, natural shapes ----------
  // Seeded, so a drawing stays still while "Fresh snow" gives a new one.
  function randomFrom(seed) { // numbers from 0 to 1 (mulberry32)
    return () => {
      seed = seed + 0x6D2B79F5 | 0;
      let n = Math.imul(seed ^ seed >>> 15, 1 | seed);
      n = n + Math.imul(n ^ n >>> 7, 61 | n) ^ n;
      return ((n ^ n >>> 14) >>> 0) / 4294967296;
    };
  }
  const between = (random, low, high) => low + (high - low) * random();
  const tidy = number => Math.round(number * 10) / 10;

  function lump(random, width, height, bumps = 9) { // a rounded, uneven lump around (0, 0)
    const points = Array.from({ length: bumps }, (_, i) => {
      const turn = i / bumps * 2 * Math.PI, reach = between(random, .78, 1.18);
      return [Math.cos(turn) * width * reach, Math.sin(turn) * height * reach];
    });
    const middle = (a, b) => `${tidy((a[0] + b[0]) / 2)} ${tidy((a[1] + b[1]) / 2)}`;
    return `M${middle(points[bumps - 1], points[0])}` +
      points.map((point, i) => `Q${tidy(point[0])} ${tidy(point[1])} ${middle(point, points[(i + 1) % bumps])}`).join("") + "Z";
  }
  function wander(random, from, to, push, step = 24) { // points from one place to another, straying up to `push` sideways
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]), count = Math.max(2, Math.round(length / step));
    const side = [-(to[1] - from[1]) / length, (to[0] - from[0]) / length];
    return Array.from({ length: count + 1 }, (_, i) => {
      const share = i / count, stray = between(random, -push, push);
      return [from[0] + (to[0] - from[0]) * share + side[0] * stray, from[1] + (to[1] - from[1]) * share + side[1] * stray];
    });
  }
  function curve(points) { // a smooth line through the points, continuing from wherever the path is
    const last = points[points.length - 1];
    return points.slice(1).map((point, i) => {
      const before = points[i];
      return `Q${tidy(before[0])} ${tidy(before[1])} ${tidy((before[0] + point[0]) / 2)} ${tidy((before[1] + point[1]) / 2)}`;
    }).join("") + `L${tidy(last[0])} ${tidy(last[1])}`;
  }
  const start = points => `M${tidy(points[0][0])} ${tidy(points[0][1])}`;
  const smallPile = (random, width, height, x, y) => // a bit of snow with its own shadow
    `<g transform="translate(${tidy(x)} ${tidy(y)})"><path class="yir-bird__snow-shadow" d="${lump(random, width, height)}" transform="translate(.7 1.2)"/>` +
    `<path class="yir-bird__snow" d="${lump(random, width, height)}"/></g>`;

  // ---------- the snow: soft lumps lit from the top left, painted once and reused ----------
  const SNOW_DETAIL = 1.5;                                                // picture pixels per SVG unit
  const SNOW_LUMPS = [[95, 1], [40, .42], [15, .13], [4, .035]];          // [how wide the lumps are, how tall]
  const SNOW_SHADE = [196, 214, 238], SNOW_LIGHT = [255, 255, 255];       // red, green, blue
  const SNOW_SLOPE = 15, SNOW_FLAT = .72, GLINTS = .0015;                 // shading strength, brightness of level snow, share of sparkles
  let paintedSnow = null;
  function snowPicture() {
    if (paintedSnow) return paintedSnow;
    const wide = Math.round(WIDTH * SNOW_DETAIL), tall = Math.round(HEIGHT * SNOW_DETAIL), random = randomFrom(7);
    const heights = new Float32Array(wide * tall), smooth = share => share * share * (3 - 2 * share);
    SNOW_LUMPS.forEach(([width, height]) => { // add up layers of smooth random hills, from big drifts to grain
      const size = width * SNOW_DETAIL, across = Math.ceil(wide / size) + 2, down = Math.ceil(tall / size) + 2;
      const hills = Float32Array.from({ length: across * down }, random);
      for (let y = 0; y < tall; y++) {
        const row = Math.floor(y / size), v = smooth(y / size - row);
        for (let x = 0; x < wide; x++) {
          const column = Math.floor(x / size), u = smooth(x / size - column), corner = row * across + column;
          const top = hills[corner] + (hills[corner + 1] - hills[corner]) * u;
          const bottom = hills[corner + across] + (hills[corner + across + 1] - hills[corner + across]) * u;
          heights[y * wide + x] += (top + (bottom - top) * v) * height;
        }
      }
    });
    const canvas = document.createElement("canvas");
    canvas.width = wide; canvas.height = tall;
    const brush = canvas.getContext("2d"), picture = brush.createImageData(wide, tall);
    for (let y = 0; y < tall; y++) for (let x = 0; x < wide; x++) {
      const here = y * wide + x, right = y * wide + Math.min(x + 1, wide - 1), below = Math.min(y + 1, tall - 1) * wide + x;
      const slope = (heights[right] - heights[here]) + (heights[below] - heights[here]);
      const light = Math.min(1, Math.max(0, SNOW_FLAT + slope * SNOW_SLOPE) + (random() < GLINTS ? .5 : 0));
      for (let c = 0; c < 3; c++) picture.data[here * 4 + c] = SNOW_SHADE[c] + (SNOW_LIGHT[c] - SNOW_SHADE[c]) * light;
      picture.data[here * 4 + 3] = 255;
    }
    brush.putImageData(picture, 0, 0);
    paintedSnow = canvas.toDataURL("image/png");
    return paintedSnow;
  }

  // ---------- footprints: no two alike ----------
  const TOES = [{ turn: 0, length: 10 }, { turn: -42, length: 8.6 }, { turn: 42, length: 8.6 }, { turn: 180, length: 7 }]; // three forward, one back
  function foot(random) { // one foot's outline: thin, slightly bent toes, pointed at the claw, and a small pad
    const pad = 1.3;
    return TOES.map(({ turn, length }) => {
      const angle = (turn + between(random, -7, 7)) * Math.PI / 180, long = length * between(random, .85, 1.15);
      const bend = between(random, -1.1, 1.1), thick = between(random, .62, .9);
      const at = (along, aside) => `${tidy(Math.sin(angle) * along + Math.cos(angle) * aside)} ${tidy(-Math.cos(angle) * along + Math.sin(angle) * aside)}`;
      return `M${at(0, -thick * .7)}Q${at(long * .55, bend - thick * 1.5)} ${at(long, bend * .5)}Q${at(long * .55, bend + thick * 1.5)} ${at(0, thick * .7)}Z`;
    }).join("") + `M${-pad} 0a${pad} ${pad} 0 1 0 ${2 * pad} 0a${pad} ${pad} 0 1 0 ${-2 * pad} 0Z`;
  }
  function pairOfFeet(random) { // both feet pressed into the snow: a soft hollow, a lit rim, the print, and crumbs
    return [-1, 1].map(side => {
      const shape = foot(random);
      const place = `translate(${tidy(side * between(random, 7.2, 8.6))} ${tidy(between(random, -2.2, 2.2))}) rotate(${tidy(side * between(random, 2, 11))})`;
      const crumbs = Array.from({ length: 4 }, () => `<circle class="yir-bird__snow" cx="${tidy(between(random, -8, 8))}" cy="${tidy(between(random, -10, 8))}" r="${tidy(between(random, .5, 1.1))}"/>`).join("");
      return `<g transform="${place}"><path class="yir-bird__hollow" d="${lump(random, 7.5, 10)}"/><path class="yir-bird__rim" d="${shape}" transform="translate(.8 1)"/>` +
        `<path class="yir-bird__print" d="${shape}"/><path class="yir-bird__print-deep" d="${shape}" transform="translate(-.2 -.25) scale(.93)"/>${crumbs}</g>`;
    }).join("");
  }

  const tree = ([x, y, tall, which]) => { const wide = tall * TREE_SHAPE[which];
    return `<image href="${window.PCYOGameArt.address("tree-" + which)}" x="${x - wide / 2}" y="${y - tall}" width="${wide}" height="${tall}"/>`; };

  let boardsMade = 0; // each board's clip paths need their own ids

  // ---------- the game ----------
  function mount(options) {
    const { activity, instrument, labels, names, play, startSound, stopSound, done } = options;
    const played = new Set(options.played);
    const boardId = "yir-bird-" + ++boardsMade;
    const openNotes = instrument.strings.map(noteNumber);              // each string's open note, as a MIDI number
    const stringNames = instrument.strings.map(note => note[0]);
    const tapes = instrument.tapes || {}, hasTapes = Object.keys(tapes).length > 0;
    const scaleNames = options.scales, picked = options.picked || (() => {});

    function noteNumber(note) { return NATURALS[note[0]] + 12 * (Number(note[note.length - 1]) + 1); } // "G3" → 55; open strings have no sharps
    const pitch = place => openNotes[place.string] + place.semitones;
    const nameOf = place => (written().notes || {})[pitch(place) % 12] || NOTE_NAMES[pitch(place) % 12];
    const samePlace = (a, b) => a.string === b.string && a.semitones === b.semitones;
    const say = (label, words) => Object.keys(words || {}).reduce((text, key) => text.split(`{${key}}`).join(words[key]), labels[label]);

    function scaleSteps(name) { // the places to step on, in order: "G0 G2 …" is the G string open, then two semitones up
      const written = (activity.longer && instrument.longer && instrument.longer[name]) || instrument.scales[name];
      return written.split(" ").map(text => ({ string: stringNames.indexOf(text[0]), semitones: Number(text.slice(1)) }));
    }

    let scale = scaleNames.includes(options.scale) ? options.scale : scaleNames[0], steps = [], lines = [], at = 0, home = null;
    let uncovered = {}, hinting = false, watching = false, round = 0, hintRound = 0, timers = [];
    const snowSeed = Math.floor(Math.random() * 1000);

    const ownWay = () => (instrument.written || {})[scale] || {};       // this scale's own fingers and note names, if it has them
    const comingDown = step => step >= ownWay().turn;                   // never, for a scale that only goes up
    const written = (step = at) => comingDown(step) && ownWay().down || ownWay(); // the ones for that step: they can differ on the way down
    const placeKey = place => stringNames[place.string] + place.semitones;
    const shiftedFinger = place => ((instrument.shifts || {})[scale] || {})[stringNames[place.string] + place.semitones];
    function fingerWords(place) {
      if (shiftedFinger(place)) return say("bird_shifted", { n: shiftedFinger(place) });
      const own = (written().fingers || {})[placeKey(place)], reach = (written().reaches || {})[placeKey(place)];
      const finger = own || instrument.fingers[place.semitones];
      const words = !finger ? "" : /^\d$/.test(finger) ? say("bird_finger", { n: finger }) : finger;
      return reach ? say(reach, { finger: words }) : words;
    }
    function fingersBeside(line) { // the numbers at a line's side: first position's, then the one used there after a shift
      const shifted = steps.filter(step => step.semitones === line).map(shiftedFinger).filter(Boolean);
      const own = steps.map((step, i) => step.semitones === line && (written(i).fingers || {})[placeKey(step)]).filter(Boolean);
      return Array.from(new Set((own.length ? own : [instrument.fingers[line]]).concat(shifted))).filter(Boolean);
    }

    function fingerText(fingers, x, y) { // side by side when they fit beside the board, else one above the other
      const together = fingers.join(" / "), rows = together.length <= MARGIN_LETTERS ? [together] : fingers;
      return rows.map((row, i) => `<text class="yir-bird__finger" x="${x}" y="${y + (i - (rows.length - 1) / 2) * FINGER_ROW}">${row}</text>`).join("");
    }

    function treesAround() { // a worked-out scale can have a line, and so a finger's name, where a tree on the right stands
      const named = written().fingers ? lines.map(line => lineEnds(line).y) : [];
      return TREES.filter(([x, foot, tall]) => x < CENTER || !named.some(y => y > foot - tall - FINGER_ROW / 2 && y < foot + FINGER_ROW / 2));
    }

    function linesToUncover() { // the tapes, then any place this scale needs that has none
      const needed = steps.map(step => step.semitones).concat(Object.keys(tapes).map(Number));
      if (activity.low_two && instrument.fingers[LOW_TWO] && hasTapes) needed.push(LOW_TWO);
      return Array.from(new Set(needed)).filter(Boolean).sort((a, b) => a - b);
    }
    function everyPlace() { // everywhere a finger can step, taped or not
      const semitones = Array.from(new Set([0].concat(Object.keys(instrument.fingers).map(Number), lines)));
      return stringNames.flatMap((_, string) => semitones.map(up => ({ string, semitones: up })));
    }

    // ----- where things are: lines get closer together up the string, as they really do
    const shown = () => Math.max(...lines) > FIRST_POSITION ? Math.max(...lines) + PAST_LAST_LINE : FIRST_POSITION;
    const along = semitones => (1 - Math.pow(2, -semitones / 12)) / (1 - Math.pow(2, -shown() / 12));
    const spotAt = ({ string, semitones }) => [CENTER + (string - 1.5) * (STRING_GAP + STRING_FAN * along(semitones)), NUT_Y + BOARD_LENGTH * along(semitones)];
    function lineEnds(semitones) {
      const y = NUT_Y + BOARD_LENGTH * along(semitones), share = (y - BOARD.top) / (BOARD.bottom - BOARD.top);
      return { left: BOARD.topLeft + (BOARD.bottomLeft - BOARD.topLeft) * share, right: BOARD.topRight + (BOARD.bottomRight - BOARD.topRight) * share, y };
    }

    // ----- the parts on the page
    const game = document.createElement("div");
    game.className = "yir-activity yir-bird";
    const make = (tag, className, text) => { const node = document.createElement(tag); node.className = className; if (text) node.textContent = text; return node; };
    const button = (className, text, work) => { const node = make("button", className, text); node.type = "button"; node.onclick = work; return node; };
    const scalePicks = make("div", "yir-choices");
    const goal = make("p", "yir-note");
    const says = make("p", "yir-feedback yir-bird__says"), holder = make("div", "yir-bird__holder"), actions = make("div", "yir-actions");
    says.setAttribute("role", "status");
    const scaleButtons = scaleNames.map(name => button("yir-chip", names[name], () => { scale = name; picked(name); draw(); }));
    const hintButton = button("yir-link", "", toggleHint);
    scalePicks.append(...scaleButtons);
    const showMeButton = button("yir-play", labels.bird_show_me, showMe);
    actions.append(showMeButton, hintButton, button("yir-link", labels.bird_fresh_snow, () => draw()));
    game.append(...(options.hide_picks ? [] : [goal, scalePicks]), says, holder, actions);
    showPlayed();
    let svg = null, finch = null;
    function showPlayed() { // a tick on each scale played, and how many are left for the star
      scaleButtons.forEach((node, i) => { node.textContent = names[scaleNames[i]] + (played.has(scaleNames[i]) ? " ✓" : ""); });
      goal.textContent = !played.size ? labels.bird_goal
        : played.size < scaleNames.length ? say("bird_played", { done: played.size, n: scaleNames.length }) + " " + labels.bird_star_left : labels.bird_played_all;
    }
    const layer = name => svg.querySelector(".yir-bird__" + name);

    // run something later, unless the board was redrawn or the family has left this screen
    function later(work, ms) { const mine = round; timers.push(setTimeout(() => { if (mine === round && game.isConnected) work(); }, ms)); }

    function draw(clear) { // `clear`: the tapes are already uncovered
      timers.forEach(clearTimeout); timers = []; round++;
      steps = scaleSteps(scale); lines = linesToUncover(); at = 0; uncovered = {}; hinting = false; watch(false); stopSound();
      const random = randomFrom(snowSeed + round * 101), clip = boardId + "-snow";
      const drift = 2.4, left = wander(random, [BOARD.bottomLeft + 1, BOARD.bottom], [BOARD.topLeft, BOARD.top + 2], drift);
      const right = wander(random, [BOARD.topRight, BOARD.top + 2], [BOARD.bottomRight - 1, BOARD.bottom], drift);
      const bottom = wander(random, [BOARD.bottomRight - 1, BOARD.bottom + 1], [BOARD.bottomLeft + 1, BOARD.bottom + 1], 3);
      const outline = `${start(left)}${curve(left)}L${BOARD.topRight} ${BOARD.top}${curve(right)}${curve(bottom)}Z`;
      const strings = stringNames.map((_, string) => {
        const [x1, y1] = spotAt({ string, semitones: 0 }), [x2, y2] = spotAt({ string, semitones: shown() + .55 }), top = y1 - 14;
        return `<path class="yir-bird__string" d="M${tidy(x1)} ${top}L${tidy(x2)} ${tidy(y2)}" stroke-width="${tidy(4.2 - string * .8)}"/>` +
          `<path class="yir-bird__string-shine" d="M${tidy(x1 - 1.2)} ${top}L${tidy(x2 - 1.2)} ${tidy(y2)}"/>`;
      }).join("");
      const names = stringNames.map((name, string) => `<text class="yir-bird__string-name" x="${tidy(spotAt({ string, semitones: 0 })[0])}" y="22">${name}</text>`).join("");
      const spots = everyPlace().map(place => {
        const [x, y] = spotAt(place), what = spotWords(place);
        return `<circle class="yir-bird__spot" role="button" tabindex="0" data-place="${place.string},${place.semitones}" cx="${tidy(x)}" cy="${tidy(y)}" r="17" aria-label="${what}"/>`;
      }).join("");
      const board = `M${BOARD.topLeft} ${BOARD.top}H${BOARD.topRight}L${BOARD.bottomRight} ${BOARD.bottom}H${BOARD.bottomLeft}Z`;
      const mirrored = round % 2 ? "" : ` transform="translate(${WIDTH}) scale(-1 1)"`; // fresh snow looks different
      holder.innerHTML = `<svg class="yir-bird__board" viewBox="0 ${-HEADROOM} ${WIDTH} ${HEIGHT + HEADROOM}" role="group" aria-label="${labels.bird_board}">
        <defs><clipPath id="${clip}"><path d="${outline}"/></clipPath></defs>
        <path class="yir-bird__wood" d="${board}"/>
        <g class="yir-bird__ground"><path class="yir-bird__snow-shadow" d="${outline}" transform="translate(1.5 2.5)"/><g clip-path="url(#${clip})"><image href="${snowPicture()}" width="${WIDTH}" height="${HEIGHT}" preserveAspectRatio="none"${mirrored}/></g></g>
        <g class="yir-bird__lines" clip-path="url(#${clip})"></g><g class="yir-bird__marks"></g>
        <g clip-path="url(#${clip})">${strings}</g>${names}
        <rect class="yir-bird__nut" x="${BOARD.topLeft - 5}" y="${BOARD.top - 4}" width="${BOARD.topRight - BOARD.topLeft + 10}" height="8" rx="3"/>
        ${[84, 118, 206, 238].map(x => smallPile(random, between(random, 9, 14), 4, x + between(random, -5, 5), BOARD.top - 3)).join("")}
        ${treesAround().map(tree).join("")}<g>${spots}</g><g class="yir-bird__prints"></g><g class="yir-bird__twigs"></g>
        <g class="yir-bird__bird"><ellipse class="yir-bird__bird-shadow" rx="17" ry="4.2" cy="1"/><g class="yir-bird__hop">${window.PCYOFinch.markup()}</g></g></svg>`;
      svg = holder.firstChild;
      finch = window.PCYOFinch.wake(layer("hop"), still);
      svg.onclick = tapped;
      svg.querySelectorAll(".yir-bird__spot").forEach(node => {
        node.onkeydown = event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); if (!watching) step(placeFrom(node)); } };
      });
      scaleButtons.forEach((node, i) => node.setAttribute("aria-pressed", String(scaleNames[i] === scale)));
      hintButton.hidden = !!activity.tapes; hintButton.textContent = hintWords();
      perch(null);
      if (activity.tapes) addLines();
      if (activity.tapes && !clear) { says.textContent = say("bird_watch", { lines: lineWords() }); whenSeen(uncoverLines); }
      else { if (activity.tapes) lines.forEach(line => sweep(line, 1)); begin(); }
    }
    const spotWords = place => place.semitones ? placeWords(place, fingerWords(place)) : say("bird_open", { string: stringNames[place.string] });
    const placeWords = (place, finger) => finger ? say("bird_place", { finger, string: stringNames[place.string] }) : say("bird_string", { string: stringNames[place.string] });
    const placeFrom = node => { const [string, semitones] = node.dataset.place.split(",").map(Number); return { string, semitones }; };
    // ----- uncovering the tapes
    const lineWords = () => hasTapes ? labels.bird_tapes : labels.bird_lines;
    const hintWords = () => say(hinting ? "bird_hide" : "bird_show", { lines: lineWords() });
    function addLines() { // each line hidden under the snow, its marks at the side, and the twig that will clear it
      const swept = lines.map(line => {
        const random = randomFrom(snowSeed + round * 37 + line), { left, right, y } = lineEnds(line), color = tapes[line], half = color ? 6.5 : 4.5;
        const above = wander(random, [left - 2, y - half], [right + 2, y - half], 1.9, 13), below = wander(random, [right + 2, y + half], [left - 2, y + half], 1.9, 13);
        const band = `${start(above)}${curve(above)}L${tidy(below[0][0])} ${tidy(below[0][1])}${curve(below)}Z`;
        const third = (right - left) / 3, d = `M${tidy(left)} ${tidy(y)}C${tidy(left + third)} ${tidy(y - 3)} ${tidy(right - third)} ${tidy(y + 3)} ${tidy(right)} ${tidy(y)}`;
        const untaped = hasTapes && !color ? `<path class="yir-bird__gaps" d="${d}"/>` : ""; // a dotted line: no tape there
        const pushed = Array.from({ length: 22 }, () => { // snow pushed aside, some spilling back over the tape
          const side = random() < .5 ? -1 : 1, size = between(random, 1, 3.4);
          return smallPile(random, size * 1.5, size, between(random, left, right), y + side * between(random, 4.5, 9.5));
        }).join("");
        return `<clipPath id="${boardId}-sweep-${line}"><rect data-sweep="${line}" x="${left}" y="${y - 14}" width="0" height="28"/></clipPath>
          <g clip-path="url(#${boardId}-sweep-${line})"><path class="yir-bird__swept" d="${band}"/><path class="yir-bird__tape yir-bird__tape--${color || "none"}" d="${d}"/>${untaped}${pushed}</g>`;
      });
      const marks = lines.map(line => {
        const { left, right, y } = lineEnds(line);
        return `<path class="yir-bird__mark yir-bird__tape--${tapes[line] || "none"}" d="M${left - 12} ${y}H${left - 4}M${right + 4} ${y}H${right + 12}"/>
          ${fingerText(fingersBeside(line), right + 18, y)}`;
      });
      const twigs = lines.map(line => `<g data-twig="${line}"><path class="yir-bird__twig" d="M0 0L-13-${TWIG_LIFT}M-8-12l-9-1M-5-8l2-9"/></g>`);
      layer("lines").innerHTML = swept.join(""); layer("marks").innerHTML = marks.join(""); layer("twigs").innerHTML = twigs.join("");
      lines.forEach(line => sweep(line, 0));
    }
    function sweep(line, share) { // a line uncovered `share` of the way across, its twig at the tip
      uncovered[line] = share;
      const { left, right, y } = lineEnds(line), twig = svg.querySelector(`[data-twig="${line}"]`);
      svg.querySelector(`[data-sweep="${line}"]`).setAttribute("width", (right - left) * share);
      if (!twig) return;
      if (share >= 1) twig.remove(); else twig.setAttribute("transform", `translate(${left + (right - left) * share} ${y})`);
    }
    function uncoverLines() { // the twigs glide across one after another, gently
      const hint = hintRound;
      lines.forEach((line, i) => later(() => {
        const started = performance.now();
        (function glide() {
          if (hint !== hintRound) return; // the hint was hidden again
          const time = still.matches ? 1 : Math.min(1, (performance.now() - started) / TWIG_MS);
          sweep(line, time * time * (3 - 2 * time)); // slow at both ends
          if (time < 1) later(glide, FRAME_MS);
          else if (allClear()) { if (activity.tapes) begin(); else says.textContent = whatNext(); }
        })();
      }, still.matches ? 0 : i * TWIG_GAP_MS));
    }
    const allClear = () => lines.every(line => uncovered[line] >= 1);
    const ready = () => !activity.tapes || allClear();
    function whenSeen(work) { // wait until the board is on screen, so nobody misses the twigs
      if (!window.IntersectionObserver) { later(work, 0); return; }
      const mine = round, watcher = new IntersectionObserver(entries => {
        if (!entries.some(entry => entry.isIntersecting)) return;
        watcher.disconnect();
        if (mine === round) work();
      }, { threshold: .35 });
      watcher.observe(svg);
    }
    function toggleHint() { // for classes without tapes: shows where they would be, and hides them again
      hinting = !hinting; hintRound++; uncovered = {};
      hintButton.textContent = hintWords();
      if (hinting) { addLines(); says.textContent = say("bird_watch", { lines: lineWords() }); uncoverLines(); }
      else { ["lines", "marks", "twigs"].forEach(name => { layer(name).innerHTML = ""; }); says.textContent = whatNext(); }
    }

    // ----- what the game says
    function where(place) {
      if (!place.semitones) return say("bird_open", { string: stringNames[place.string] });
      const color = (activity.tapes || hinting) && !shiftedFinger(place) && tapes[place.semitones];
      return placeWords(place, color ? say("bird_tape", { color: labels["bird_" + color] }) : fingerWords(place));
    }
    function whatNext(first) {
      if (at >= steps.length) return say("bird_finished", { scale: names[scale] });
      const next = steps[at];
      if (activity.glow || ((first || hinting) && activity.say_next)) return say("bird_step_on", { note: nameOf(next), place: where(next) });
      if (activity.say_next) return say("bird_next", { note: nameOf(next) });
      return first ? labels.bird_from_memory : say("bird_to_go", { n: steps.length - at });
    }
    function begin() { says.textContent = names[scale] + ". " + whatNext(true); glow(); }
    function glow() { // the next place shines, for the youngest classes
      svg.querySelectorAll(".yir-bird__spot--next").forEach(node => node.classList.remove("yir-bird__spot--next"));
      if (!activity.glow || at >= steps.length) return;
      svg.querySelector(`[data-place="${steps[at].string},${steps[at].semitones}"]`).classList.add("yir-bird__spot--next");
    }

    // ----- the bird
    const birdSize = instrument.bird_size / BIRD_ART_WIDTH;
    const birdAt = spot => spot ? [spot[0], spot[1] - 11] : [38, 50]; // just above its prints; at first, waiting beside the board
    function perch(spot) {
      home = spot;
      const [x, y] = birdAt(spot);
      layer("bird").setAttribute("transform", `translate(${tidy(x)} ${tidy(y)}) scale(${birdSize})`);
    }
    function hopTo(spot) {
      const from = birdAt(home), to = birdAt(spot), dx = (from[0] - to[0]) / birdSize, dy = (from[1] - to[1]) / birdSize, height = 34;
      perch(spot); finch.fly(-dx, HOP_MS);
      if (still.matches || !svg.animate) return;
      layer("hop").animate([{ transform: `translate(${dx}px,${dy}px)` }, { transform: `translate(${dx / 2}px,${dy / 2 - height}px)`, offset: .5 }, { transform: "translate(0,0)" }], { duration: HOP_MS, easing: "ease-in-out" });
    }
    function addPrints(spot, wrong) { // prints sit in a patch of kicked-up snow, so they show on a tape too
      const random = Math.random, turn = (comingDown(at) ? 0 : 180) + between(random, -9, 9); // pointing down the board, the way the scale goes up, or back
      layer("prints").insertAdjacentHTML("beforeend", `<g class="yir-bird__step${wrong ? " yir-bird__step--wrong" : ""}" transform="translate(${tidy(spot[0])} ${tidy(spot[1])})">
        ${smallPile(random, 16.5, 11.5, 0, 0)}<g transform="rotate(${tidy(turn)}) scale(${tidy(birdSize * PRINT_SCALE)})">${pairOfFeet(random)}</g></g>`);
      return layer("prints").lastElementChild;
    }
    function puff(prints) { // a little snow flies up where the bird lands
      if (still.matches || !svg.animate) return;
      const flakes = 7;
      for (let i = 0; i < flakes; i++) {
        const turn = i / flakes * 2 * Math.PI + Math.random(), reach = between(Math.random, 14, 24);
        prints.insertAdjacentHTML("beforeend", `<circle class="yir-bird__flake" r="${tidy(between(Math.random, 1.2, 2.6))}"/>`);
        const flake = prints.lastElementChild;
        flake.animate([{ transform: "translate(0,0)", opacity: 0 }, { opacity: 1, offset: .25 }, { transform: `translate(${Math.cos(turn) * reach}px,${Math.sin(turn) * reach * .6 - 5}px)`, opacity: 0 }],
          { duration: 420, delay: HOP_MS * .8, fill: "both", easing: "ease-out" }).onfinish = () => flake.remove();
      }
    }

    // ----- stepping
    function tapped(event) {
      if (watching) return;
      const point = svg.createSVGPoint();
      point.x = event.clientX; point.y = event.clientY;
      const { x, y } = point.matrixTransform(svg.getScreenCTM().inverse());
      const nearest = everyPlace().map(place => { const spot = spotAt(place); return { place, away: Math.hypot(spot[0] - x, spot[1] - y) }; }).sort((a, b) => a.away - b.away)[0];
      if (nearest.away <= REACH) step(nearest.place);
      else if (event.target.closest(".yir-bird__ground, [clip-path]")) step(null, [x, y]); // plain snow
    }
    function step(place, spot) { // place is null when the tap missed every string and finger
      if (at >= steps.length) return;
      if (!ready()) { says.textContent = labels.bird_wait; return; }
      spot = spot || spotAt(place);
      if (place) play(440 * Math.pow(2, (pitch(place) - 69) / 12));
      if (!place || !samePlace(place, steps[at])) { wrongStep(place, spot); return; }
      const before = comingDown(at) && layer("prints").querySelector(`[data-step="${placeKey(place)}"]`);
      if (before) before.remove();                                      // new prints replace the ones from going up
      const prints = addPrints(spot);
      if (ownWay().turn) prints.dataset.step = placeKey(place);
      if (activity.say_next) prints.insertAdjacentHTML("beforeend", `<text class="yir-bird__note" ${shown() > CROWDED ? 'x="-25"' : 'y="23"'}>${nameOf(place)}</text>`);
      hopTo(spot); puff(prints); at++; glow();
      const turning = at === ownWay().turn;
      if (turning) svg.querySelectorAll(".yir-bird__spot").forEach(node => node.setAttribute("aria-label", spotWords(placeFrom(node))));
      says.textContent = at < steps.length ? `${nameOf(place)}! ${turning ? labels.bird_turn + " " : ""}${whatNext()}` : whatNext();
      if (at >= steps.length) later(() => finch.celebrate(home), HOP_MS + CELEBRATE_AFTER_MS);
      if (at >= steps.length && !watching) { played.add(scale); showPlayed(); done(scale); }
    }
    function wrongStep(place, spot) { // the prints show, then snow drifts over them and the bird hops back
      const back = home, prints = addPrints(spot, true), wanted = steps[at];
      let heard = labels.bird_just_snow;
      if (place) {
        const sameName = nameOf(place) === nameOf(wanted), higher = pitch(place) - pitch(wanted);
        heard = say(!sameName ? "bird_thats" : higher < 0 ? "bird_thats_lower" : higher > 0 ? "bird_thats_higher" : "bird_thats_elsewhere", { note: nameOf(place) });
      }
      says.textContent = `${heard} ${place ? labels.bird_again : labels.bird_where_to_step} ${whatNext()}`;
      hopTo(spot);
      later(() => {
        if (home === spot) { hopTo(back); later(finch.shake, HOP_MS + SHAKE_AFTER_MS); }
        coverWithSnow(prints);
      }, WRONG_STAYS_MS);
    }
    function coverWithSnow(prints) {
      if (still.matches || !svg.animate) { prints.remove(); return; }
      const lumps = Array.from({ length: 14 }, () => ({ x: between(Math.random, -15, 15), y: between(Math.random, -11, 12) }));
      lumps.forEach(({ x, y }, i) => {
        prints.insertAdjacentHTML("beforeend", `<path class="yir-bird__snow" d="${lump(Math.random, between(Math.random, 5, 9), between(Math.random, 4, 7), 7)}"/>`);
        prints.lastElementChild.animate([{ opacity: 0, transform: `translate(${x - 6}px,${y - 34}px) scale(.4)` }, { opacity: 1, offset: .5 }, { opacity: 1, transform: `translate(${x}px,${y}px) scale(1)` }],
          { duration: COVER_MS * .55, delay: i * 28, fill: "both", easing: "ease-out" });
      });
      prints.animate([{ opacity: 1 }, { opacity: 1, offset: .72 }, { opacity: 0 }], { duration: COVER_MS, fill: "forwards" });
      later(() => prints.remove(), COVER_MS);
    }
    function watch(on) { watching = on; showMeButton.classList.toggle("yir-play--playing", on); showMeButton.textContent = on ? labels.stop : labels.bird_show_me; }
    function showMe() { // the bird plays the whole scale by itself, then it's the student's turn (watching doesn't finish the stop)
      if (watching) { stopSound(); return; }
      draw();
      watch(true);
      startSound(() => { if (watching) draw(true); }); // stopped, or finished: the student's turn
      (function next() {
        if (!ready()) later(next, 200);
        else if (at < steps.length) { step(steps[at]); later(next, SHOW_ME_MS); }
        else { says.textContent = labels.bird_your_turn; later(stopSound, YOUR_TURN_MS); }
      })();
    }

    draw();
    return game;
  }

  window.PCYOBirdPrints = { mount: mount };
})();
