// Guided version of the class demo. Everything shown comes from data.json, which
// site/build_site.py writes from the benchmark results.

const DEMO = {
  sentence: "B049",           // "Kredi faizi aylık %3,5'ten %2,9'a indi."
  step1Model: "supertonic3",  // reads the raw numbers wrong, the normalized ones right
  focus: "chatterbox_mtl",    // the model step 2 asks to play first
};
const CATEGORY = {
  decl: "Everyday", numbers: "Numbers with suffixes", dates: "Dates and times", units: "Currency and units",
  abbrev: "Abbreviation", foreign: "Foreign name", long: "Long sentence", prosody: "Question or exclamation",
};

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  for (const k of kids) n.append(k);
  return n;
};
const pct = (x) => `${Math.round(x * 100)}%`;
const pct1 = (x) => `${(x * 100).toFixed(1)}%`;

// ---------------------------------------------------------------- one player

const audio = new Audio();
audio.preload = "none";
let current = null; // { button, row }

function stop() {
  if (!current) return;
  current.button.setAttribute("aria-pressed", "false");
  current.row.classList.remove("playing");
  current.row.style.setProperty("--p", "0%");
  current = null;
}
audio.addEventListener("timeupdate", () => {
  if (current && audio.duration) current.row.style.setProperty("--p", `${(100 * audio.currentTime) / audio.duration}%`);
});
audio.addEventListener("ended", stop);

// route the player through the orb first (once), then play
function start(src, button, row) {
  stop();
  audio.src = src;
  current = { button, row };
  button.setAttribute("aria-pressed", "true");
  row.classList.add("playing");
  const hooked = window.Orb ? window.Orb.listen(audio) : Promise.resolve();
  hooked.finally(() => audio.play().catch(stop));
}

function playButton(src, label, row) {
  const b = el("button", { className: "play", type: "button" });
  b.setAttribute("aria-label", `Play: ${label}`);
  b.setAttribute("aria-pressed", "false");
  b.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path class="i-play" d="M4.5 2.5v11l9-5.5z"/>'
    + '<g class="i-pause"><rect x="3.5" y="2.5" width="3" height="11"/><rect x="9.5" y="2.5" width="3" height="11"/></g></svg>';
  b.addEventListener("click", () => {
    if (current && current.button === b) {
      if (audio.paused) { audio.play(); b.setAttribute("aria-pressed", "true"); }
      else { audio.pause(); b.setAttribute("aria-pressed", "false"); }
      return;
    }
    start(typeof src === "function" ? src() : src, b, row);
  });
  return b;
}

// one row: play | who | WER | UTMOS | what Whisper heard
function takeRow(take, who, sub) {
  const row = el("div", { className: "take" });
  row.append(
    playButton(take.audio, sub ? `${who}, ${sub}` : who, row),
    el("div", { className: "who" }, who, ...(sub ? [el("small", {}, sub)] : [])),
    el("div", { className: "num" + (take.wer > 0 ? " bad" : "") }, pct(take.wer), el("small", {}, "WER")),
    el("div", { className: "num" }, take.utmos == null ? "–" : take.utmos.toFixed(2), el("small", {}, "UTMOS")),
    el("p", { className: "heard" + (take.transcript ? "" : " none") }, take.transcript || "(nothing)"),
  );
  return row;
}

// one cell of the eight-model grid: play | WER, then what Whisper heard
function takeCell(take, label, cond) {
  const c = el("div", { className: "cell" });
  c.append(
    el("small", { className: "cond" }, cond),
    playButton(take.audio, label, c),
    el("div", { className: "num" + (take.wer > 0 ? " bad" : "") }, `${pct(take.wer)} `, el("span", { className: "unit" }, "WER")),
    el("p", { className: "heard" + (take.transcript ? "" : " none") }, take.transcript || "(nothing)"),
  );
  return c;
}

// ------------------------------------------------- written vs spoken diff

// longest common subsequence over words; returns which words of a and b are not shared
function diffWords(a, b) {
  const n = a.length, m = b.length;
  const dp = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const am = new Array(n).fill(true), bm = new Array(m).fill(true);
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) { am[i] = bm[j] = false; i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) i++;
    else j++;
  }
  return [am, bm];
}

// words with consecutive changed words wrapped in one <mark>
function marked(words, changed, cls) {
  const frag = document.createDocumentFragment();
  let group = null;
  words.forEach((w, k) => {
    if (changed[k]) {
      if (!group) { group = el("mark", { className: cls }); frag.append(group); }
      else group.append(" ");
      group.append(w);
    } else {
      group = null;
      frag.append(w);
    }
    if (k < words.length - 1) frag.append(" ");
  });
  return frag;
}

// short button label: the written spans the normalizer rewrites, e.g. "1.250 TL, 999 TL'ye"
function changedSpans(words, changed) {
  const spans = [];
  words.forEach((w, k) => {
    if (!changed[k]) return;
    if (k > 0 && changed[k - 1]) spans[spans.length - 1].push(w);
    else spans.push([w]);
  });
  if (!spans.length) return words.slice(0, 3).join(" ");
  return spans.map((s) => s.join(" ").replace(/[,.;:!?]+$/, "")).join(", ");
}

function showDiff(written, spoken, idW, idS) {
  const a = written.split(" "), b = spoken.split(" ");
  const [am, bm] = diffWords(a, b);
  $(idW).replaceChildren(marked(a, am, "w"));
  $(idS).replaceChildren(marked(b, bm, "s"));
}

// ------------------------------------------------------------- the steps

const nameOf = (data, key) => (data.models.find((m) => m.key === key) || { name: key }).name;

// stress-test sentences that exist both as raw text and as normalized input
function rawNormPairs(data) {
  return data.items.filter((i) => i.cond === "raw")
    .map((r) => ({ raw: r, norm: data.items.find((i) => i.cond === "norm" && i.id === r.id) }))
    .filter((p) => p.norm);
}

function step1(data, pairs) {
  const p = pairs.find((x) => x.raw.id === DEMO.sentence) || pairs[pairs.length - 1];
  showDiff(p.raw.text, p.norm.input, "s1-written", "s1-spoken");
  const name = nameOf(data, DEMO.step1Model);
  $("s1-takes").replaceChildren(
    takeRow(p.raw.takes[DEMO.step1Model], "Raw written text", name),
    takeRow(p.norm.takes[DEMO.step1Model], "Normalized text", name),
  );
}

function step2(data, pairs) {
  let pair = pairs.find((x) => x.raw.id === DEMO.sentence) || pairs[pairs.length - 1];
  const pick = $("s2-sentences");
  const render = () => {
    stop();
    for (const b of pick.children) b.setAttribute("aria-pressed", String(b.dataset.id === pair.raw.id));
    // the selected sentence as written, and its ground truth (the spoken form every model should say)
    showDiff(pair.raw.text, pair.raw.spoken, "s2-written", "s2-spoken");
    const head = el("div", { className: "g-head" },
      el("div", {}, "Model, by raw-text WER"), el("div", {}, "Raw written text · what Whisper heard"), el("div", {}, "Normalized text · what Whisper heard"));
    // worst raw-text reading first, so the striking cases sit at the top; ties keep the results order
    const rank = (m) => (m.key === DEMO.focus ? 0.001 : 0);
    const shown = data.models.filter((m) => pair.raw.takes[m.key] && pair.norm.takes[m.key])
      .map((m, i) => ({ m, i, w: pair.raw.takes[m.key].wer + rank(m) }))
      .sort((a, b) => b.w - a.w || a.i - b.i).map((x) => x.m);
    const rows = shown.map((m) =>
      el("div", { className: "g-row" + (m.key === DEMO.focus ? " focus" : "") },
        el("div", { className: "g-name" }, m.name),
        takeCell(pair.raw.takes[m.key], `${m.name}, raw text`, "Raw written text"),
        takeCell(pair.norm.takes[m.key], `${m.name}, normalized text`, "Normalized text")));
    $("s2-grid").replaceChildren(head, ...rows);
  };
  for (const p of pairs) {
    const words = p.raw.text.split(" ");
    const [am] = diffWords(words, p.norm.input.split(" "));
    const b = el("button", { type: "button" }, changedSpans(words, am));
    b.dataset.id = p.raw.id;
    b.title = p.raw.text;
    b.addEventListener("click", () => { pair = p; render(); });
    pick.append(b);
  }
  render();
  const h = data.headline;
  $("s2-note").textContent = `EMA Lightning runs normalizer-tr inside its own package, so its raw input is written out too. `
    + `Over all 120 stress-test sentences, raw text raised WER for ${h.n_raw_worse === h.n_models ? "all" : h.n_raw_worse + " of"} ${h.n_models} models; `
    + `${nameOf(data, "chatterbox_mtl")} went from ${pct1(h.chatterbox.norm)} to ${pct1(h.chatterbox.raw)}.`;
}

function step4(data) {
  const h = data.headline;
  const front = h.pareto.map((k) => {
    const why = k === h.fastest.key ? `fastest, RTF ${h.fastest.rtf.toFixed(3)}, ${Math.round(h.fastest.vram_mb)} MB`
      : k === h.natural.key ? `most natural, UTMOS ${h.natural.utmos.toFixed(2)}` : "";
    return why ? `${nameOf(data, k)} (${why})` : nameOf(data, k);
  });
  const stats = [
    [`+${h.raw_gain_pts.toFixed(1)}`, true, `WER points that raw text adds, on average, for the ${h.n_good} models under 5% WER (stress test).`],
    [h.spread_pts.toFixed(1), false, `WER points between the best and the worst of those ${h.n_good} models on normalized everyday text.`],
    [String(h.pareto.length), false, `models that no other model beats on accuracy, naturalness, speed and size at once: ${front.join(" and ")}.`],
  ];
  $("s4-stats").replaceChildren(...stats.map(([big, accent, text]) =>
    el("div", { className: "stat" }, el("b", { className: accent ? "accent" : "" }, big), el("span", {}, text))));
  const f = data.figures.find((x) => x.src.endsWith("fig_pareto.png"));
  if (f) {
    $("s4-figure").replaceChildren(
      el("a", { href: f.src }, el("img", { src: f.src, alt: `${f.title}. ${f.caption}`, loading: "lazy" })),
      el("figcaption", {}, el("b", {}, `${f.title}. `), f.caption));
  }
}

// ------------------------------------------------------------- speed race

const RACE_SECONDS = 5;  // every runner produces this much speech: lane time = median RTF × 5 s
const ordinal = (n) => n + ({ 1: "st", 2: "nd", 3: "rd" }[n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] || "th");
const secs = (s) => (s < 10 ? s.toFixed(2) : s.toFixed(1));

function race(data) {
  const lanes = $("race-lanes"), go = $("race-go"), clock = $("race-clock");
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const runners = [
    ...data.models.map((m) => ({ name: m.name, rtf: m.rtf })),
    { name: "Real time", sub: "saying it aloud", rtf: 1, ref: true },
  ].map((r) => ({ ...r, time: r.rtf * RACE_SECONDS }));
  const models = runners.filter((r) => !r.ref).sort((a, b) => a.time - b.time);
  models.forEach((r, i) => { r.rank = i + 1; });
  const total = Math.max(...runners.map((r) => r.time));

  for (const r of runners) {
    r.row = el("div", { className: "lane" + (r.ref ? " ref" : "") });
    r.result = el("div", { className: "result" });
    r.row.append(
      el("div", { className: "lane-name" }, r.name, ...(r.sub ? [el("small", {}, r.sub)] : [])),
      el("div", { className: "track" }, el("div", { className: "fill" }), el("div", { className: "runner" })),
      r.result,
    );
    lanes.append(r.row);
  }

  let raf = 0, t0 = 0;
  const reset = () => {
    cancelAnimationFrame(raf);
    for (const r of runners) {
      r.done = false;
      r.row.classList.remove("done", "late");
      r.row.style.setProperty("--p", "0");
      r.result.replaceChildren();
    }
    clock.textContent = secs(0);
    $("race-live").textContent = "";
  };
  const finish = (r) => {
    r.done = true;
    r.row.classList.add("done");
    r.row.style.setProperty("--p", "1");
    const tag = r.ref ? "real time" : r.rtf > 1 ? `${ordinal(r.rank)} · slower than real time` : ordinal(r.rank);
    r.result.replaceChildren(el("b", {}, `${secs(r.time)} s`), el("small", {}, tag));
    if (r.ref) {  // whoever is still running now is slower than real time
      for (const x of models) if (!x.done) x.row.classList.add("late");
    } else if (window.Orb) {
      window.Orb.pulse(r.rank === 1 ? 0.9 : 0.55);
    }
  };
  const end = () => {
    if (window.Orb) window.Orb.state("ready");
    go.textContent = "Run again";
    $("race-live").textContent = "Finished. " + models.map((r) => `${r.name} ${secs(r.time)} seconds`).join(", ")
      + `. Real time is ${RACE_SECONDS} seconds.`;
  };
  const tick = (now) => {
    const t = (now - t0) / 1000;
    clock.textContent = secs(Math.min(t, total));
    // finish in time order, so two runners done in the same frame keep their ranks
    for (const r of [...runners].sort((a, b) => a.time - b.time)) {
      if (r.done) continue;
      const p = Math.min(1, t / r.time);
      r.row.style.setProperty("--p", String(p));
      if (p >= 1) finish(r);
    }
    if (t < total) raf = requestAnimationFrame(tick);
    else end();
  };

  go.addEventListener("click", () => {
    reset();
    if (reduce) {  // no motion: show the finished race at once
      for (const r of [...runners].sort((a, b) => a.time - b.time)) finish(r);
      clock.textContent = secs(total);
      return end();
    }
    go.textContent = "Restart";
    if (window.Orb) window.Orb.state("connecting");  // working, until the last runner is in
    t0 = performance.now();
    raf = requestAnimationFrame(tick);
  });
  reset();

  const slow = models.filter((r) => r.rtf > 1).map((r) => r.name);
  $("race-note").textContent = `Lane time is the median real-time factor (RTF) per sentence on an NVIDIA T4 at batch size 1, `
    + `after five warm-ups, times ${RACE_SECONDS} s of speech; the race replays those measured speeds in real time. `
    + `${slow.length} models are slower than real time (RTF above 1): ${slow.join(", ")}.`;
}

// ------------------------------------------------------------ folded extras

function listenSection(data) {
  const groups = [
    ["Everyday sentences", (i) => i.set === "A"],
    ["Stress test, normalized input", (i) => i.set === "B" && i.cond === "norm"],
    ["Stress test, raw written text", (i) => i.cond === "raw"],
  ];
  const list = $("sentence-list");
  let active = null;
  const show = (item, btn) => {
    if (active) active.removeAttribute("aria-current");
    btn.setAttribute("aria-current", "true");
    active = btn;
    stop();
    $("detail-written").textContent = item.text;
    const inp = $("detail-input");
    if (item.cond === "raw") inp.replaceChildren(el("b", {}, "Model input: "), "the raw text above. Scored against: ", item.spoken);
    else if (item.input !== item.text) inp.replaceChildren(el("b", {}, "Model input: "), item.input);
    inp.hidden = item.cond !== "raw" && item.input === item.text;
    $("detail-takes").replaceChildren(...data.models.filter((m) => item.takes[m.key])
      .map((m) => takeRow(item.takes[m.key], m.name)));
  };
  let first = null;
  for (const [title, keep] of groups) {
    const items = data.items.filter(keep);
    if (!items.length) continue;
    list.append(el("h3", {}, title));
    for (const it of items) {
      const b = el("button", { type: "button" }, CATEGORY[it.category] || it.category,
        el("span", {}, it.text.length > 64 ? `${it.text.slice(0, 62)}…` : it.text));
      b.addEventListener("click", () => show(it, b));
      list.append(b);
      if (!first) first = [it, b];
    }
  }
  if (first) show(...first);
}

function resultsSection(data) {
  $("results-sub").textContent = `Everyday sentences (Set A), normalized input, 16 kHz unless noted; ${data.n_takes.toLocaleString("en-US")} scored clips in total. `
    + `Real FLEURS recordings reach ${(100 * data.natural_wer).toFixed(2)}% WER under the same scoring, which is roughly the recognizer's own error on natural speech.`;
  const t = $("results-table");
  const head = el("tr");
  for (const h of data.table.header) head.append(el("th", { scope: "col" }, h));
  t.append(el("thead", {}, head));
  const body = el("tbody");
  for (const r of data.table.rows) {
    const tr = el("tr");
    r.forEach((v, k) => tr.append(k === 0 ? el("th", { scope: "row" }, v) : el("td", {}, v === "" ? "–" : v)));
    body.append(tr);
  }
  t.append(body);
  const figs = $("figures");
  for (const f of data.figures) {
    const img = el("img", { src: f.src, alt: `${f.title}. ${f.caption}`, loading: "lazy" });
    figs.append(el("figure", {}, el("a", { href: f.src }, img),
      el("figcaption", {}, el("b", {}, `${f.title}. `), f.caption)));
  }
}

// ------------------------------------------------- rail: current step

let observer = null;
function observeSteps() {
  if (observer) observer.disconnect();
  const links = new Map([...document.querySelectorAll("#steps-nav a")].map((a) => [a.getAttribute("href").slice(1), a]));
  observer = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      for (const a of links.values()) a.removeAttribute("aria-current");
      const a = links.get(e.target.id);
      if (!a) continue;
      a.setAttribute("aria-current", "step");
      // on narrow screens the list is one scrolling row: bring the current step into it
      const nav = a.closest(".steps-nav");
      if (nav.scrollWidth > nav.clientWidth) {
        nav.scrollBy({ left: a.getBoundingClientRect().left - nav.getBoundingClientRect().left - 8, behavior: "smooth" });
      }
    }
  }, { rootMargin: "-45% 0px -50% 0px" });
  for (const s of document.querySelectorAll(".step:not([hidden])")) observer.observe(s);
}

fetch("data.json")
  .then((r) => r.json())
  .then((data) => {
    $("lede").textContent = `Eight open-source Turkish text-to-speech models ran on the same NVIDIA T4 with the same sentences, `
      + `text normalizer and scoring: ${data.n_takes.toLocaleString("en-US")} clips. Three short steps show the main finding.`;
    const pairs = rawNormPairs(data);
    step1(data, pairs);
    step2(data, pairs);
    race(data);
    step4(data);
    listenSection(data);
    resultsSection(data);
    observeSteps();
  })
  .catch(() => {
    $("lede").textContent = "The sample data could not be loaded. Open this page through a web server (for example GitHub Pages), not as a local file.";
  });
