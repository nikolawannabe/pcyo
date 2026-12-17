/*
  The pictures of the year-in-review game (static/images/game), loaded only when something needs them.

  PCYOGameArt.get(name)     the picture ("church" → /images/game/church.webp) as an <img>; starts loading it the first time
  PCYOGameArt.shown(name)   the same, or null while it's still loading (or if it couldn't)
  PCYOGameArt.load(names)   resolves when they have all loaded (or failed), so a picture can be drawn in one go
  PCYOGameArt.draw(g, name, x, foot, tall)  draws one on a canvas, standing on `foot`, centered on x; false if it isn't loaded
*/
(function () {
  "use strict";
  const FOLDER = "/images/game/", pictures = {};
  const SIZE_STEP = 8;       // kept copies come in steps of this many pixels, so small changes of size share one

  const address = name => FOLDER + name + ".webp";
  function get(name) {
    if (!pictures[name]) { pictures[name] = new Image(); pictures[name].src = address(name); }
    return pictures[name];
  }
  function shown(name) { const picture = get(name); return picture.complete && picture.naturalWidth ? picture : null; }
  function load(names) {
    return Promise.all(names.map(name => new Promise(resolve => {
      const picture = get(name);
      if (picture.complete) { resolve(); return; }
      picture.addEventListener("load", resolve); picture.addEventListener("error", resolve);
    })));
  }
  function draw(g, name, x, foot, tall) {
    const picture = shown(name);
    if (!picture) return false;
    const wide = tall * picture.naturalWidth / picture.naturalHeight;
    g.drawImage(resized(g, name, picture, tall), x - wide / 2, foot - tall, wide, tall);
    return true;
  }
  // the picture shrunk once to the size it's drawn at, and kept: the globe redraws many times a second
  const copies = {};
  function resized(g, name, picture, tall) {
    const { a, b } = g.getTransform(), pixels = Math.ceil(tall * Math.hypot(a, b) / SIZE_STEP) * SIZE_STEP;
    if (pixels >= picture.naturalHeight) return picture;
    const kept = copies[name] = copies[name] || {};
    if (!kept[pixels]) {
      const copy = kept[pixels] = document.createElement("canvas"), brush = copy.getContext("2d");
      copy.height = pixels; copy.width = Math.round(pixels * picture.naturalWidth / picture.naturalHeight);
      brush.imageSmoothingQuality = "high"; brush.drawImage(picture, 0, 0, copy.width, copy.height);
    }
    return kept[pixels];
  }
  window.PCYOGameArt = { address, get, shown, load, draw };
})();
