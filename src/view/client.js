// Inkback viewer: replays the recorded stream. Inlined into the page and allowed by its hash.
// The page is complete without it (the finished receipt); this adds play, step, reset and scrub.
(() => {
  "use strict";
  const PLAY_MS = 150;
  const byId = (id) => document.getElementById(id);
  const data = JSON.parse(byId("view-data").textContent);
  const steps = data.steps;
  const last = steps.length - 1;
  const ui = {
    play: byId("play"),
    playLabel: byId("play-label"),
    step: byId("step"),
    reset: byId("reset"),
    pos: byId("pos"),
    readout: byId("readout-text"),
    live: byId("live-dot"),
    pre: byId("source"),
    done: byId("src-done"),
    chunk: byId("src-chunk"),
    wait: byId("src-wait"),
    just: byId("just-printed"),
    empty: byId("paper-empty"),
    head: byId("print-head"),
    cut: byId("cut"),
    tornBottom: byId("torn-bottom"),
  };
  const slices = Array.from(document.querySelectorAll("[data-slice-step]"));
  const logItems = Array.from(document.querySelectorAll("[data-log-step]"));
  let at = last;
  let timer = null;

  const printedUpTo = (s) => steps.slice(0, s + 1).flatMap((st) => st.printed.filter((b) => b.when !== "amend"));

  function latestPrint(s) {
    for (let i = s; i >= 0; i--) if (steps[i].printed.length) return i;
    return -1;
  }

  function readoutText(s) {
    const blocks = `blocks printed ${printedUpTo(s).length} of ${data.totalBlocks}`;
    if (steps[s].closed) return `Stream closed · receipt cut · ${blocks}`;
    return `Chunk ${s} of ${data.chunks} · ${steps[s].end} of ${data.source.length} chars · ${blocks}`;
  }

  function renderSource(s) {
    const step = steps[s];
    const prevEnd = s > 0 && !step.closed ? steps[s - 1].end : step.end;
    ui.done.textContent = data.source.slice(0, prevEnd);
    ui.chunk.textContent = step.closed ? "" : data.source.slice(prevEnd, step.end);
    ui.chunk.classList.toggle("completes", step.printed.length > 0 && !step.closed);
    ui.wait.hidden = s !== 0;
    const top = ui.chunk.offsetTop;
    if (ui.chunk.textContent && (top < ui.pre.scrollTop || top > ui.pre.scrollTop + ui.pre.clientHeight - 40)) {
      ui.pre.scrollTop = Math.max(0, top - ui.pre.clientHeight / 2);
    }
  }

  function renderReceipt(s) {
    const newest = latestPrint(s);
    let shown = 0;
    for (const el of slices) {
      const step = Number(el.dataset.sliceStep);
      el.hidden = step > s;
      if (!el.hidden) shown += 1;
      el.classList.toggle("is-new", step === newest);
    }
    ui.empty.hidden = shown > 0;
    ui.head.hidden = steps[s].closed;
    ui.cut.hidden = !steps[s].closed;
    ui.tornBottom.hidden = !steps[s].closed;
    if (newest < 0) {
      ui.just.textContent = "Nothing printed yet";
      ui.just.setAttribute("data-empty", "");
    } else {
      const ids = steps[newest].printed.map((b) => b.id).join(", ");
      ui.just.textContent = `Just printed: ${ids}`;
      ui.just.removeAttribute("data-empty");
    }
    for (const li of logItems) {
      const step = Number(li.dataset.logStep);
      const state = step > s ? "waiting" : step === newest ? "new" : li.dataset.finalState;
      li.dataset.state = state;
      const label = li.querySelector(".log-state");
      if (label) label.textContent = state === "waiting" ? "Waiting" : state === "amend" ? "Amended" : "Printed";
    }
  }

  function render() {
    renderSource(at);
    renderReceipt(at);
    ui.pos.value = String(at);
    ui.readout.textContent = readoutText(at);
  }

  function stop() {
    if (timer !== null) clearInterval(timer);
    timer = null;
    ui.playLabel.textContent = at === last ? "Replay" : "Play";
    ui.live.hidden = true;
  }

  function tick() {
    at = Math.min(last, at + 1);
    render();
    if (at === last) stop();
  }

  function play() {
    if (timer !== null) return stop();
    if (at === last) at = 0;
    render();
    ui.playLabel.textContent = "Pause";
    ui.live.hidden = false;
    timer = setInterval(tick, PLAY_MS);
  }

  ui.play.addEventListener("click", play);
  ui.step.addEventListener("click", () => {
    stop();
    tick();
    stop();
  });
  ui.reset.addEventListener("click", () => {
    stop();
    at = 0;
    render();
    stop();
  });
  ui.pos.addEventListener("input", () => {
    stop();
    at = Math.max(0, Math.min(last, Number(ui.pos.value) || 0));
    render();
    stop();
  });
  render();
  stop();
})();
