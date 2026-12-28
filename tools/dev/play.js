/**
 * Development only: plays the real game by script. In the console of the entry screen:
 * `await import('/tools/dev/play.js')`, then `await play.start('easy', 'Night')`, a click into the page, and `await play.go(2)`.
 * `play.S` is the running Simulation, `play.god` keeps the player alive, `play.command` is mixed into every command.
 */
const wait = (s) => new Promise((done) => { setTimeout(done, s * 1000); });
const button = (text) => [...document.querySelectorAll('button')].find((b) => b.textContent.includes(text));
const key = (type, code) => dispatchEvent(new KeyboardEvent(type, { code, bubbles: true }));
let frozen = true;
const play = (window.play = {
  S: null, god: true, command: {}, events: [],
  down: (code) => key('keydown', code),
  up: (code) => key('keyup', code),
  tap(code) { this.down(code); this.up(code); },
  async start(level, time) {
    for (const url of performance.getEntriesByType('resource').map((r) => r.name).filter((n) => n.includes('/sim/simulation.ts'))) {
      const { Simulation } = await import(url);
      const step = Simulation.prototype.step;
      Simulation.prototype.step = function (command, dt) {
        play.S = this;
        if (play.god && !this.health.dead) this.health.heal(100);
        step.call(this, { ...command, ...play.command }, dt);
        play.events.push(...this.events.filter((e) => e.type !== 'step'));
      };
    }
    if (time && !button(`Time: ${time}`)) button('Time:').click();
    if (level) document.querySelector(`.level.${level}`).click();
    else document.querySelector('.card.roam').click();
    document.querySelector('.play').click();
    while (!document.querySelector('.health')) await wait(0.2);
    setInterval(() => { if (!frozen) button('Resume')?.click(); }, 50);
  },
  /** Plays on for some seconds, then holds the picture still. Returns frames per second. */
  async go(seconds, act) {
    document.querySelectorAll('.screen').forEach((e) => { e.style.display = ''; });
    document.getAnimations().forEach((a) => a.play());
    frozen = false;
    while (button('Resume')) await wait(0.02);
    await act?.();
    let frames = 0, last = performance.now();
    const end = last + seconds * 1000, from = last;
    while (last < end) { last = await new Promise(requestAnimationFrame); frames++; }
    frozen = true;
    key('keydown', 'Escape');
    document.querySelectorAll('.screen').forEach((e) => { if (button('Resume')) e.style.display = 'none'; });
    document.getAnimations().forEach((a) => a.pause());
    return Math.round((frames * 1000) / (last - from));
  },
});
