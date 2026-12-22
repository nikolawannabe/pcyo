/*
  Sound for the Bird Prints page: one string note at a time, plus a way to stop everything at once.
  Violin and viola play Case's recorded notes (violin-notes.js); the others, and any note still loading, use a soft
  bowed tone. (Snow Globe Season has the same tone inside year-in-review.js, mixed with its tunes and clips.)

  PCYOStringSound.prepare(kind, recorded)   loads the recorded notes when `kind` uses them; recorded: `violin_notes` in the data
  PCYOStringSound.play(hz)                  sounds a note on the instrument last prepared
  PCYOStringSound.start(whenStopped)        something longer is starting (Show me): stops what was playing before it
  PCYOStringSound.stop()                    silence, and calls whenStopped
*/
(function () {
  "use strict";
  const NOTE_SECONDS = .7, LOUDNESS = .2, QUIET = .0001;
  const ATTACK_SECONDS = .04, RELEASE_SECONDS = .08;
  const LEAST_BRIGHT = 700, MOST_BRIGHT = 3500, OVERTONES = 4; // the filter, in Hz: low notes stay audible on a phone's small speaker
  const STOP_FADE_SECONDS = .015, STOP_CLEANUP_MS = 150;       // a very quick fade, so stopping doesn't click
  let audio = null, outlet = null, onStop = null, usesRecordings = false;

  function context() { // browsers allow sound only after a tap, so it's made on the first note
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!audio && Audio) audio = new Audio();
    if (audio && audio.state === "suspended") audio.resume();
    return audio;
  }
  function output() {
    if (!outlet) { outlet = audio.createGain(); outlet.connect(audio.destination); }
    return outlet;
  }
  function tone(hz) {
    const from = audio.currentTime, until = from + NOTE_SECONDS;
    const string = audio.createOscillator(), filter = audio.createBiquadFilter(), volume = audio.createGain();
    string.type = "sawtooth";
    string.frequency.value = hz;
    filter.type = "lowpass";
    filter.frequency.value = Math.max(LEAST_BRIGHT, Math.min(hz * OVERTONES, MOST_BRIGHT));
    volume.gain.setValueAtTime(QUIET, from);
    volume.gain.exponentialRampToValueAtTime(LOUDNESS, from + ATTACK_SECONDS);
    volume.gain.setValueAtTime(LOUDNESS, until - RELEASE_SECONDS);
    volume.gain.exponentialRampToValueAtTime(QUIET, until);
    string.connect(filter); filter.connect(volume); volume.connect(output());
    string.start(from); string.stop(until);
  }

  function prepare(kind, recorded) {
    usesRecordings = recorded.instruments.includes(kind);
    if (usesRecordings) window.PCYOViolinNotes.prepare(recorded);
  }
  function play(hz) {
    if (!context()) return;
    if (!usesRecordings || !window.PCYOViolinNotes.play(audio, hz, output())) tone(hz);
  }
  function stop() {
    const last = outlet, after = onStop;
    outlet = null; onStop = null;
    if (last) {
      last.gain.setTargetAtTime(0, audio.currentTime, STOP_FADE_SECONDS);
      setTimeout(() => last.disconnect(), STOP_CLEANUP_MS);
    }
    if (after) after();
  }
  function start(whenStopped) { stop(); onStop = whenStopped; }

  window.PCYOStringSound = { prepare, play, start, stop };
})();
