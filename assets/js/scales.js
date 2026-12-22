/*
  Works out where a scale is played on a string instrument, in first position: which string, how far up it, which
  finger, and how each note is spelled. Used by the Bird Prints page (bird-prints-page.js); knows nothing about the page.

  PCYOScales.starts(instrument, type, tonic, octaves, andDown)
      every way to play that scale in first position, lowest first (none: it needs a shift). Each is
      { start: "D4", steps: "D0 D2 …", fingers: { D2: "1", … }, reaches: { D6: "reach_forward" }, notes: { 6: "F♯", … } }
      steps    "D2" is the D string, two semitones above the open string (the letter is the string, not the note)
      reaches  the places where the hand isn't in its usual shape, by the shape's name
      notes    how each note is spelled, by its number from C (0) to B (11)
      With `andDown` the steps go up and come back, and there are two more fields:
      turn     which step is the first one coming down
      down     { fingers, reaches, notes } for the way down, where they can differ
  PCYOScales.easiest(starts)   the one to open with: starting on an open string if it can, else the lowest

  instrument (data/bird-prints.yaml):
      strings         ["G3", "D4", …], lowest first
      letter_fingers  violin and viola: each finger's usual place, in semitones. The note's letter picks the finger, so
                      C♯ on the G string is a high 3 and D♭ is a low 4
      highest         how far up the top string first position goes, in semitones
      hands           cello and bass: the shapes the hand can take, the usual one first, each { name, places: { semitones: finger } }
      one_hand        true if the whole scale has to stay in one shape (the bass, where changing it is a shift)
  type.degrees: the notes as musicians write them against the major scale: "1 2 b3 4 5 b6 7"
  type.falling: the degrees coming down, when they aren't the same (melodic minor)
  type.sharps:  true to spell every note between two letters as a sharp (the chromatic scale), whatever its degree;
                coming down they are flats, except the note the scale is named for
*/
(function () {
  "use strict";
  const LETTERS = "CDEFGAB", LETTER_NOTES = [0, 2, 4, 5, 7, 9, 11]; // semitones above C
  const SHARP_LETTERS = [0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6];       // the letter of each note from C, going up in sharps
  const FLAT_LETTERS = [0, 1, 1, 2, 2, 3, 4, 4, 5, 5, 6, 6];        // and coming down in flats
  const OCTAVE = 12, LETTERS_IN_OCTAVE = 7;
  const SIGNS = { "-2": "♭♭", "-1": "♭", 0: "", 1: "♯", 2: "×" };
  const SIGN_STEPS = { b: -1, "♭": -1, "#": 1, "♯": 1 };

  const signsIn = text => Array.from(text).reduce((sum, sign) => sum + SIGN_STEPS[sign], 0);
  const noteOf = letter => LETTER_NOTES[letter % LETTERS_IN_OCTAVE] + OCTAVE * Math.floor(letter / LETTERS_IN_OCTAVE);

  function openString(text) { // "G3" → its name, letter (counted up from C0) and note (a MIDI number)
    const letter = LETTERS.indexOf(text[0]) + LETTERS_IN_OCTAVE * Number(text[1]);
    return { name: text[0], letter, note: noteOf(letter) + OCTAVE };
  }
  function spelled(letter, note) { // letter and note → "F♯"
    return LETTERS[letter % LETTERS_IN_OCTAVE] + SIGNS[note - OCTAVE - noteOf(letter)];
  }
  function degreesOf(degrees) { // "b3" → two letters and three semitones above the first note
    return degrees.split(" ").map(text => {
      const [, signs, number] = /^([b#]*)(\d)$/.exec(text), letters = Number(number) - 1;
      return { letters, semitones: LETTER_NOTES[letters] + signsIn(signs) };
    });
  }
  function lettered({ note }, letters) { // the same note, spelled by one of the lists above
    return { letter: letters[note % OCTAVE] + LETTERS_IN_OCTAVE * (Math.floor(note / OCTAVE) - 1), note };
  }
  function notesFrom(start, degrees, octaves) { // the scale going up, finishing on the note it started on
    const notes = [];
    for (let octave = 0; octave < octaves; octave++) degrees.forEach(degree => notes.push({
      letter: start.letter + degree.letters + octave * LETTERS_IN_OCTAVE, note: start.note + degree.semitones + octave * OCTAVE }));
    return notes.concat({ letter: start.letter + octaves * LETTERS_IN_OCTAVE, note: start.note + octaves * OCTAVE });
  }

  // ---------- fingers ----------
  function letterFingers(instrument, places) { // violin and viola: the letter picks the finger, played low, as usual, or high
    const usual = instrument.letter_fingers, named = (finger, off) => (off < 0 ? "low " : off > 0 ? "high " : "") + finger;
    let before = null;
    return places.map(place => {
      if (!place.semitones) { before = null; return { ...place, finger: "" }; }
      let finger = Math.max(1, Math.min(4, place.letter - place.open.letter)), off = place.semitones - usual[finger];
      const slides = before && before.string === place.string && before.finger === finger;
      if (Math.abs(off) > 1 || (slides && off > 0)) { // the letter's finger is out of reach, or was just used: take the next one
        finger = [1, 2, 3, 4].find(one => usual[one] >= place.semitones);
        off = place.semitones - usual[finger];
      }
      before = { string: place.string, finger };
      return { ...place, finger: named(finger, off) };
    });
  }
  // cello and bass: a hand shape that covers every note on a string (or, with one_hand, in the scale and `others`, its other direction)
  function handFingers(instrument, places, others) {
    const stopped = places.filter(place => place.semitones);
    const groups = instrument.one_hand ? [stopped.concat(others.filter(place => place.semitones))] : instrument.strings.map((_, string) => stopped.filter(place => place.string === string));
    const shapes = groups.map(group => instrument.hands.find(hand => group.every(place => hand.places[place.semitones])));
    if (shapes.includes(undefined)) return null;
    return places.map(place => {
      if (!place.semitones) return { ...place, finger: "" };
      const shape = shapes[instrument.one_hand ? 0 : place.string];
      return { ...place, finger: String(shape.places[place.semitones]), reach: shape.name };
    });
  }

  // ---------- the scale on the strings ----------
  function placesFor(strings, notes) { // each note on the highest string that has it, so open strings are used
    return notes.map(({ letter, note }) => {
      const string = strings.reduce((best, open, i) => open.note <= note ? i : best, -1);
      return { string, open: strings[string], semitones: note - strings[string].note, letter, note };
    });
  }
  function fingered(instrument, places, others) { // one direction of the scale, lowest note first; null if it needs a shift
    const top = instrument.strings.length - 1;
    if (instrument.highest && places.some(place => place.string === top && place.semitones > instrument.highest)) return null;
    return instrument.hands ? handFingers(instrument, places, others) : letterFingers(instrument, places);
  }
  const keyOf = place => place.open.name + place.semitones;
  function described(places) { // what the board needs to know about one direction
    const stopped = places.filter(place => place.semitones);
    return {
      fingers: Object.fromEntries(stopped.map(place => [keyOf(place), place.finger])),
      reaches: Object.fromEntries(stopped.filter(place => place.reach).map(place => [keyOf(place), place.reach])),
      notes: Object.fromEntries(places.map(({ letter, note }) => [note % OCTAVE, spelled(letter, note)]))
    };
  }
  function starts(instrument, type, tonic, octaves, andDown) {
    const strings = instrument.strings.map(openString), found = [];
    const rising = degreesOf(type.degrees), falling = degreesOf(type.falling || type.degrees);
    const highest = strings[strings.length - 1].note + OCTAVE;
    for (let octave = 0; ; octave++) {
      const letter = LETTERS.indexOf(tonic[0]) + octave * LETTERS_IN_OCTAVE;
      const start = { letter, note: noteOf(letter) + OCTAVE + signsIn(tonic.slice(1)) };
      if (start.note > highest) return found;
      if (start.note < strings[0].note) continue;
      const spell = (note, letters) => type.sharps && (note.note - start.note) % OCTAVE ? lettered(note, letters) : note;
      const upward = placesFor(strings, notesFrom(start, rising, octaves).map(note => spell(note, SHARP_LETTERS)));
      const downward = andDown ? placesFor(strings, notesFrom(start, falling, octaves).map(note => spell(note, FLAT_LETTERS))) : [];
      const up = fingered(instrument, upward, downward), down = fingered(instrument, downward, upward);
      if (!up || !down) continue;
      const back = down.slice(0, -1).reverse();                              // the top note is played once
      found.push({ start: tonic + octave, steps: up.concat(back).map(keyOf).join(" "), ...described(up),
        ...(andDown ? { turn: up.length, down: described(down) } : {}) });
    }
  }
  const easiest = found => found.find(one => /^[A-G]0 /.test(one.steps)) || found[0];

  window.PCYOScales = { starts, easiest };
})();
