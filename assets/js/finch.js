/*
  The house finch of the year-in-review game: it plays the scales in Bird Prints (bird-prints.js, SVG) and lives in the
  snow globe (snow-globe.js, canvas). Its poses are pictures (game-art.js), all drawn to the same scale.
  Artwork: house finch by Bullet_Chained, iStock 2177418459, licensed by Case, December 2026.

  PCYOFinch.markup()                 SVG for a resting finch, its feet at (0, 0), about 58 units wide
  PCYOFinch.wake(hop, still)         brings that SVG to life (hop: the group around it); returns { fly, shake, celebrate }
  PCYOFinch.draw(g, pose, units, direction)  draws a pose on a canvas at (0, 0), facing right (1) or left (-1)
  PCYOFinch.PICTURES                 the poses' picture names, for PCYOGameArt.load
  Styles: .finch… in year-in-review.css
*/
(function () {
  "use strict";
  const Art = window.PCYOGameArt, SVG_SIZE = 1.15, PICTURE_WIDTH = 460;
  // wide: how wide it is, so every pose shows the same size of bird; feet: where they are in the picture; facing: 1 right, -1 left
  const POSES = {
    fluffed:    { picture: "finch-fluffed", wide: 50, feet: [191, 391], facing: -1 },
    standing:   { picture: "finch-standing", wide: 74, feet: [182, 307], facing: -1 },
    perched:    { picture: "finch-perched", wide: 57, feet: [310, 351], facing: 1 },
    wings_up:   { picture: "finch-wings-up", wide: 60, feet: [208, 421], facing: 1 },
    wings_down: { picture: "finch-wings-down", wide: 68, feet: [208, 235], facing: -1 }
  };
  const EYE = [103, 71], SVG_POSES = ["fluffed", "standing", "wings_up", "wings_down"];
  const FLAP_MS = 105, STAND_MS = 650, BLINK_EVERY_MS = 2600, BLINK_MS = 130, SNOWED_ON_MS = 4500;
  const LOOP_MS = 2300, LOOP_WIDTH = 62, LOOP_HEIGHT = 74, MIDDLE = 160;  // the happy loop; MIDDLE of the board, in its units
  const TURN_FOR = 8;                                                     // it turns around only for moves wider than this

  function markup() {
    const pictures = SVG_POSES.map(name => {
      const { picture, wide, feet, facing } = POSES[name], scale = wide / PICTURE_WIDTH;
      const extras = name !== "fluffed" ? "" : // an eyelid for blinking, and a cap of snow that gathers while it waits
        `<circle class="finch__eyelid" cx="${(EYE[0] - feet[0]) * scale}" cy="${(EYE[1] - feet[1]) * scale}" r="2.1"/>
         <path class="finch__snowcap" d="M-15.4-39.6c1-4 4-4.6 5.6-4.4 2-2 6-1.8 7.4.4 2.6 0 4.4 2.2 4.4 4.6-2 1.4-3.6-.2-5.4.4-2 1-4-.4-6 .2-2 .6-4.4.2-6-1.2Z"/>`;
      return `<g class="finch__pose finch__pose--${name}" transform="scale(${facing} 1)"><image href="${Art.address(picture)}" x="${-feet[0] * scale}" y="${-feet[1] * scale}" width="${wide}"/>${extras}</g>`;
    }).join("");
    return `<g class="finch" data-pose="fluffed" transform="scale(${SVG_SIZE})"><g class="finch__turn"><g class="finch__body">${pictures}</g></g></g>`;
  }

  function wake(hop, still) {
    const bird = hop.querySelector(".finch"), turn = hop.querySelector(".finch__turn"), body = hop.querySelector(".finch__body");
    const moves = !still.matches && !!body.animate;
    let moment = 0, snowTimer = 0;                                        // `moment` changes with each new action, so old timers stop
    const wait = (work, ms) => { const mine = moment; return setTimeout(() => { if (mine === moment && bird.isConnected) work(); }, ms); };
    const pose = name => { bird.dataset.pose = name; };
    const face = direction => { if (direction) turn.setAttribute("transform", `scale(${direction < 0 ? -1 : 1} 1)`); };
    const bend = (frames, ms) => { if (moves) body.animate(frames.map(transform => ({ transform })), { duration: ms, easing: "ease-out" }); };
    const waitForSnow = () => { snowTimer = wait(() => bird.classList.add("finch--snowy"), SNOWED_ON_MS); };

    function begin() { moment++; clearTimeout(snowTimer); bird.classList.remove("finch--snowy"); }
    function flap(ms) { for (let i = 0; i * FLAP_MS < ms; i++) wait(() => pose(i % 2 ? "wings_down" : "wings_up"), i * FLAP_MS); }
    function rest() { // puff up into a ball, then let the snow settle on its head
      pose("fluffed"); waitForSnow();
      bend(["scale(.8,.8)", "scale(1.14,1.08)", "scale(.97,1.02)", "none"], 420);
    }
    function fly(dx, ms) { // to the next note: flap, land standing, puff up
      begin(); face(Math.abs(dx) > TURN_FOR ? dx : 0);
      if (!moves) { pose("fluffed"); return; }
      flap(ms - FLAP_MS / 2);
      wait(() => { pose("standing"); bend(["scale(1.12,.82)", "scale(.96,1.06)", "none"], 260); }, ms);
      wait(rest, ms + STAND_MS);
    }
    function shake() { // after a wrong step: shake the snow off
      pose("fluffed");
      bend([0, -9, 9, -7, 7, -3, 0].map(degrees => `rotate(${degrees}deg)`), 480);
    }
    function celebrate(home) { // one happy loop over the board, then a bounce. home: where it is, [x, y]
      if (!moves) return;
      begin(); flap(LOOP_MS);
      const side = home[0] > MIDDLE ? -1 : 1, started = performance.now(), mine = moment;
      let before = 0;
      (function circle() {
        if (mine !== moment || !bird.isConnected) { hop.style.transform = ""; return; }
        const share = Math.min(1, (performance.now() - started) / LOOP_MS), angle = share * share * (3 - 2 * share) * 2 * Math.PI;
        const x = side * LOOP_WIDTH * Math.sin(angle), y = -LOOP_HEIGHT * (1 - Math.cos(angle));
        face(Math.abs(x - before) > .2 ? x - before : 0); before = x;
        hop.style.transform = share < 1 ? `translate(${x}px,${y}px)` : "";
        if (share < 1) { requestAnimationFrame(circle); return; }
        pose("fluffed"); waitForSnow();
        bend([0, -9, 0, -6, 0, -2, 0].map(up => `translate(0,${up}px)`), 900);
      })();
    }
    (function blink() {
      setTimeout(() => {
        if (!bird.isConnected) return;
        bird.classList.add("finch--blink");
        setTimeout(() => bird.classList.remove("finch--blink"), BLINK_MS);
        blink();
      }, BLINK_EVERY_MS * (.6 + Math.random() * .8));
    })();
    waitForSnow();
    return { fly, shake, celebrate };
  }

  function draw(g, name, units, direction) {
    const { picture, wide, feet, facing } = POSES[name], image = Art.shown(picture);
    if (!image) return;
    const scale = wide / PICTURE_WIDTH * units;
    g.save();
    g.scale(facing * (direction < 0 ? -1 : 1), 1);
    g.imageSmoothingQuality = "high";
    g.drawImage(image, -feet[0] * scale, -feet[1] * scale, image.naturalWidth * scale, image.naturalHeight * scale);
    g.restore();
  }
  window.PCYOFinch = { markup, wake, draw, PICTURES: Object.values(POSES).map(pose => pose.picture) };
})();
