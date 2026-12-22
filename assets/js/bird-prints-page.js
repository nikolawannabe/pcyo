/*
  The Bird Prints page (layouts/bird-prints.html): settings for the instrument, scale, key, octaves, direction,
  starting note and help, above the snowy fingerboard. Everything it says and offers is in data/bird-prints.yaml.
  The settings are kept in the page's address, so a teacher can send a link that opens one exact game:
    ?instrument=cello&scale=dorian&key=D&octaves=1&direction=up-down&start=D3&tapes=1&glow=0&names=1     (keys: Bb, F#)
  Nothing about the player is saved or sent.
  Needs scales.js, bird-prints.js, violin-notes.js and string-sound.js loaded first.
*/
(function () {
  "use strict";
  const root = document.getElementById("bird-prints"), data = document.getElementById("bird-prints-data");
  if (!root || !data) return;
  const D = JSON.parse(data.textContent), L = D.labels, Sound = window.PCYOStringSound;
  const TYPES = D.scale_groups.flatMap(group => group.scales);
  const HELP = ["tapes", "glow", "names"];
  const UP = "up", UP_AND_DOWN = "up-down", DIRECTIONS = [UP, UP_AND_DOWN];
  const OCTAVES = Array.from({ length: D.most_octaves }, (_, i) => i + 1);

  // ---------- small helpers ----------
  function make(tag, attributes, ...children) {
    const node = document.createElement(tag);
    Object.entries(attributes || {}).forEach(([name, value]) => {
      if (name.startsWith("on")) node.addEventListener(name.slice(2), value);
      else if (value === true) node.setAttribute(name, "");
      else if (value !== false && value !== undefined) node.setAttribute(name, value);
    });
    node.append(...children);
    return node;
  }
  const say = (label, words) => Object.entries(words).reduce((text, [name, value]) => text.split(`{${name}}`).join(value), L[label]);
  const capital = text => text[0].toUpperCase() + text.slice(1);
  const typeOf = key => TYPES.find(type => type.key === key);
  const keysOf = type => D.key_names[type.keys];
  const plain = key => key.replace("♭", "b").replace("♯", "#");            // how a key is written in the address
  const instrumentName = kind => D.instruments[kind].name.toLowerCase();

  // ---------- the scales ----------
  // every way to play what's chosen: worked out in first position, or, failing that, written out with its shift
  function waysToPlay({ instrument, scale, key, octaves, direction }) {
    const kind = D.instruments[instrument], found = window.PCYOScales.starts(kind, typeOf(scale), key, octaves, direction === UP_AND_DOWN);
    if (found.length) return found;
    const typed = D.shifted.find(one => one.instrument === instrument && one.scale === scale && one.key === key && one.octaves === octaves);
    if (!typed) return [];
    const up = (typed.steps || kind.written_scales[typed.from]).split(" "), shifts = typed.fingers || kind.shifts[typed.from];
    if (direction === UP) return [{ start: "", steps: up.join(" "), shifts }];
    return [{ start: "", steps: up.concat(up.slice(0, -1).reverse()).join(" "), shifts, turn: up.length }]; // the same places and fingers, backward
  }
  const playable = choice => waysToPlay(choice).length > 0;
  function scaleName({ scale, key, octaves, direction }) {
    const name = `${key} ${typeOf(scale).name}`, long = octaves > 1 ? say("in_octaves", { scale: name, n: octaves }) : name;
    if (direction === UP_AND_DOWN) return say("up_and_down", { scale: long });
    return typeOf(scale).falling ? say("only_up", { scale: long }) : long;     // it would be a different scale coming down
  }

  // ---------- the address ----------
  function readAddress() { // returns the settings, and whether something in the address made no sense
    const asked = new URLSearchParams(window.location.search), chosen = Object.assign({}, D.defaults);
    let odd = false;
    const take = (name, allowed, read = text => text) => {
      if (!asked.has(name)) return;
      const value = read(asked.get(name));
      if (allowed.includes(value)) chosen[name] = value; else odd = true;
    };
    take("instrument", D.instrument_order);
    take("scale", TYPES.map(type => type.key));
    take("octaves", OCTAVES, Number);
    take("direction", DIRECTIONS);
    HELP.forEach(name => take(name, [true, false], text => ({ 1: true, 0: false })[text]));
    if (asked.has("key")) {
      const key = keysOf(typeOf(chosen.scale)).find(one => plain(one).toLowerCase() === asked.get("key").toLowerCase());
      if (key) chosen.key = key; else odd = true;
    }
    chosen.start = asked.get("start") || "";                                 // checked against the scale in settle()
    return { chosen, odd, linked: asked.has("instrument") || asked.has("scale") || asked.has("key") };
  }
  function writeAddress() {
    const settings = new URLSearchParams({ instrument: choice.instrument, scale: choice.scale, key: plain(choice.key), octaves: choice.octaves, direction: choice.direction });
    if (choice.start) settings.set("start", plain(choice.start));
    HELP.forEach(name => settings.set(name, choice[name] ? 1 : 0));
    window.history.replaceState(null, "", `${window.location.pathname}?${settings}`);
  }

  // ---------- keeping the choice playable ----------
  // Changing one setting can leave another that no longer fits: the same key under another name, or a scale that now
  // needs a shift. `settle` moves to the nearest thing that can be played, and returns what to tell the player.
  function sameKey(key, type) { // D♯ in one kind of scale is E♭ in another
    const names = keysOf(type);
    if (names.includes(key)) return key;
    return names[Object.values(D.key_names).find(list => list.includes(key)).indexOf(key)];
  }
  function settle() {
    choice.key = sameKey(choice.key, typeOf(choice.scale));
    let message = "";
    if (!playable(choice)) {
      const keys = keysOf(typeOf(choice.scale)), key = keys.find(one => playable({ ...choice, key: one }));
      if (key) {
        choice.key = key;
        message = say("moved", { instrument: instrumentName(choice.instrument), scale: scaleName(choice) });
      }
    }
    const ways = waysToPlay(choice), wanted = ways.find(way => plain(way.start) === plain(choice.start));
    choice.start = ways.length > 1 ? (wanted || window.PCYOScales.easiest(ways)).start : "";
    return message;
  }

  // ---------- the settings ----------
  const heading = make("h2", { class: "yir-subtitle", id: "bird-prints-heading" });
  const notice = make("p", { class: "yir-note bird-settings__notice", role: "status" });
  const board = make("div"), copied = make("p", { class: "yir-note", role: "status" });
  const instrumentChips = D.instrument_order.map(kind =>
    make("button", { type: "button", class: "yir-chip", onclick: () => change({ instrument: kind }) }, D.instruments[kind].name));
  const select = name => make("select", { class: "bird-settings__select", id: `bird-${name}`, onchange: event => change({ [name]: name === "octaves" ? Number(event.target.value) : event.target.value }) });
  const scaleSelect = select("scale"), keySelect = select("key"), octaveSelect = select("octaves"), directionSelect = select("direction"), startSelect = select("start");
  const field = (name, control) => make("div", { class: "bird-settings__field" }, make("label", { for: control.id }, L[name]), control);
  const startField = field("start", startSelect);
  const helpWords = make("span"), helpBoxes = {};
  const helpRow = name => {
    helpBoxes[name] = make("input", { type: "checkbox", onchange: event => change({ [name]: event.target.checked }) });
    return make("label", { class: "bird-settings__check" }, helpBoxes[name], name === "tapes" ? helpWords : L[name]);
  };
  const settings = make("details", { class: "bird-settings" }, make("summary", null, L.settings),
    make("div", { class: "yir-choices", role: "group", "aria-label": L.instrument }, ...instrumentChips),
    make("div", { class: "bird-settings__fields" }, field("scale", scaleSelect), field("key", keySelect), field("octaves", octaveSelect), field("direction", directionSelect), startField),
    make("fieldset", { class: "bird-settings__help" }, make("legend", null, L.help), ...HELP.map(helpRow)));

  const option = (value, text, chosen, disabled) => make("option", { value, selected: chosen, disabled }, text);
  scaleSelect.append(...D.scale_groups.map(group => make("optgroup", { label: group.name }, ...group.scales.map(type => option(type.key, capital(type.name))))));
  octaveSelect.append(...OCTAVES.map(count => option(count, String(count))));
  directionSelect.append(...DIRECTIONS.map(direction => option(direction, L[direction])));

  function showSettings() {
    const type = typeOf(choice.scale), ways = waysToPlay(choice);
    const lines = Object.keys(D.instruments[choice.instrument].tapes).length ? L.bird_tapes : L.bird_lines;
    instrumentChips.forEach((chip, i) => chip.setAttribute("aria-pressed", String(D.instrument_order[i] === choice.instrument)));
    scaleSelect.value = choice.scale;
    octaveSelect.value = String(choice.octaves);
    directionSelect.value = choice.direction;
    keySelect.replaceChildren(...keysOf(type).map(key => {
      const fits = playable({ ...choice, key });
      return option(key, fits ? key : say("key_needs_shift", { key }), key === choice.key, !fits);
    }));
    startSelect.replaceChildren(...ways.map(way => option(way.start, way.start, way.start === choice.start)));
    startField.hidden = ways.length < 2;
    helpWords.textContent = say("tapes", { lines });
    HELP.forEach(name => { helpBoxes[name].checked = choice[name]; });
  }

  // ---------- the board ----------
  function showBoard() {
    Sound.stop();
    board.replaceChildren();
    copied.textContent = "";
    const name = scaleName(choice), ways = waysToPlay(choice), kind = D.instruments[choice.instrument];
    heading.textContent = say("heading", { scale: name, instrument: instrumentName(choice.instrument) });
    if (!ways.length) {
      board.append(make("p", { class: "yir-msg" }, say("no_key_fits", { scale: typeOf(choice.scale).name, n: choice.octaves, instrument: instrumentName(choice.instrument) })));
      return;
    }
    const way = ways.find(one => one.start === choice.start) || ways[0];
    Sound.prepare(choice.instrument, D.violin_notes);
    board.append(window.PCYOBirdPrints.mount({
      activity: { tapes: choice.tapes, glow: choice.glow, say_next: choice.names },
      instrument: { strings: kind.strings, tapes: kind.tapes, fingers: kind.fingers, bird_size: kind.bird_size,
        scales: { [name]: way.steps }, shifts: { [name]: way.shifts || {} }, written: { [name]: way.shifts ? { turn: way.turn } : way } },
      scales: [name], names: { [name]: name }, played: [], labels: L, hide_picks: true,
      play: Sound.play, startSound: Sound.start, stopSound: Sound.stop, done: () => {}
    }));
  }
  function change(changes) {
    Object.assign(choice, changes);
    notice.textContent = settle();
    showSettings(); showBoard(); writeAddress();
  }
  function copyLink() {
    const done = worked => { copied.textContent = worked ? L.copied : L.copy_failed; };
    writeAddress();
    if (!navigator.clipboard) { done(false); return; }
    navigator.clipboard.writeText(window.location.href).then(() => done(true), () => done(false));
  }

  // ---------- start ----------
  const { chosen: choice, odd, linked } = readAddress();
  const moved = settle();
  notice.textContent = [odd ? L.unknown_link : "", moved].filter(Boolean).join(" ");
  settings.open = !linked;                                                   // a teacher's link opens straight onto the game
  root.append(settings, notice, heading, board,
    make("div", { class: "yir-actions" }, make("button", { type: "button", class: "yir-button", onclick: copyLink }, L.copy_link)), copied);
  showSettings(); showBoard();
})();
