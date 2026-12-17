/*
  The snow falling behind the year-in-review game: Case's snowflakes among small soft dots.
  Every flake falls at its own speed, sways from side to side and slowly turns, so no two take the same path.
  It fills <div class="yir-snow"> in layouts/year-in-review.html; the movement is in year-in-review.css (yir-flake).
*/
(function () {
  "use strict";
  const PICTURES = ["snowflake-lace", "snowflake-star", "snowflake-fern"], FOLDER = "/images/game/";
  const FLAKES = 18, DOTS = 26;
  const between = (low, high) => low + Math.random() * (high - low);

  function flake(size, picture) {
    const falling = document.createElement("span"), swaying = document.createElement("span");
    const fallSeconds = between(26, 46) - size / 4;           // bigger ones look nearer, so they fall a little faster
    const swaySeconds = between(4, 9);
    falling.className = "yir-flake";
    swaying.className = picture ? "yir-flake__picture" : "yir-flake__dot";
    if (picture) swaying.style.backgroundImage = `url("${FOLDER}${picture}.webp")`;
    const settings = {
      "--size": size + "px", "--left": between(-2, 100) + "%", "--rest": between(2, 95) + "%", // --rest: where it stays for "less motion"
      "--fall": fallSeconds + "s", "--fall-start": -between(0, fallSeconds) + "s",              // already partway down
      "--sway": swaySeconds + "s", "--sway-start": -between(0, swaySeconds) + "s", "--sway-width": between(12, 46) + "px",
      "--turn": between(-140, 140) + "deg", "--see": between(.35, .8)
    };
    Object.keys(settings).forEach(name => falling.style.setProperty(name, settings[name]));
    falling.append(swaying);
    return falling;
  }
  const sky = document.querySelector(".yir-snow");
  if (!sky) return;
  for (let i = 0; i < DOTS; i++) sky.append(flake(between(2, 4.5)));
  for (let i = 0; i < FLAKES; i++) sky.append(flake(between(12, 30), PICTURES[i % PICTURES.length]));
})();
