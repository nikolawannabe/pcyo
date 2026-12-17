/*
  Real plucked violin notes for the year-in-review game (static/media/violin, played by Case, December 2026).
  Needs an object like `violin_notes` in data/year-in-review.yaml: { folder, notes: ["G3", "Fs4", …] } ("s" is sharp, "b" flat).

  PCYOViolinNotes.prepare(recorded)   downloads the notes, ready for the first tap; resolves when they have all come (or failed)
  PCYOViolinNotes.play(audio, hz, output, at, ring)  plays the recorded note nearest to hz, sped up or slowed down to match, into `output`,
                                      at the time `at` on the audio clock (now, if left out). With `ring`, the note
                                      before it keeps sounding, as in a chord; otherwise it is hushed.
                                      Returns false when it can't (still loading, or no connection), so the game can use its own tone.
*/
(function () {
  "use strict";
  const LOUDNESS = .95, HUSH_SECONDS = .18;      // a new note hushes the one before it this quickly
  const RINGING_LOUDNESS = .7;                   // softer, as several notes sound at once
  const SEMITONES = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  const sounds = [];                             // [{ midi, sound }], filled in as they arrive
  let ready = null, ringing = null;

  function midiOf(note) { // "Fs4" → 66
    const [, letter, sign, octave] = /^([A-G])([sb]?)(\d)$/.exec(note);
    return SEMITONES[letter] + (sign === "s" ? 1 : sign === "b" ? -1 : 0) + 12 * (Number(octave) + 1);
  }
  function prepare(recorded) {
    const Reader = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (ready) return ready;
    if (!Reader || !window.fetch) return Promise.resolve();
    const reader = new Reader(1, 1, 44100);      // turns files into sound without waiting for a first tap
    ready = Promise.all(recorded.notes.map(note =>
      fetch(`${recorded.folder}/${note}.mp3`)
        .then(answer => { if (!answer.ok) throw new Error(answer.status); return answer.arrayBuffer(); })
        .then(file => new Promise((resolve, reject) => { reader.decodeAudioData(file, resolve, reject); }))
        .then(sound => { sounds.push({ midi: midiOf(note), sound }); })
        .catch(() => { /* the note beside it plays instead */ })));
    return ready;
  }
  function play(audio, hz, output, at, ring) {
    if (!audio || !sounds.length) return false;
    const midi = 69 + 12 * Math.log2(hz / 440);
    const nearest = sounds.reduce((best, one) => Math.abs(one.midi - midi) < Math.abs(best.midi - midi) ? one : best);
    const source = audio.createBufferSource(), volume = audio.createGain(), start = at || audio.currentTime;
    source.buffer = nearest.sound;
    source.playbackRate.value = Math.pow(2, (midi - nearest.midi) / 12);
    volume.gain.value = ring ? RINGING_LOUDNESS : LOUDNESS;
    source.connect(volume); volume.connect(output);
    if (ringing && !ring) ringing.gain.setTargetAtTime(0, start, HUSH_SECONDS / 3);
    ringing = volume;
    source.start(start);
    return true;
  }
  window.PCYOViolinNotes = { prepare, play };
})();
