// Static version of the class demo. Everything shown comes from data.json, which
// site/build_site.py writes from the benchmark results.

const CATEGORY = {
  decl: "Everyday", numbers: "Numbers with suffixes", dates: "Dates and times", units: "Currency and units",
  abbrev: "Abbreviation", foreign: "Foreign name", long: "Long sentence", prosody: "Question or exclamation",
};
const BUNDLED_NORMALIZER = { ema_lightning: "EMA Lightning runs normalizer-tr inside its own package, so its raw input is written out as well. That is why both versions sound alike." };

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  for (const k of kids) n.append(k);
  return n;
};
const pct = (x) => `${Math.round(x * 100)}%`;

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
    stop();
    audio.src = src;
    current = { button: b, row };
    b.setAttribute("aria-pressed", "true");
    row.classList.add("playing");
    audio.play().catch(stop);
  });
  return b;
}

// one row: play | who | WER | UTMOS | what Whisper heard
function takeRow(take, who, sub) {
  const row = el("div", { className: "take" });
  const heard = el("p", { className: "heard" + (take.transcript ? "" : " none") }, take.transcript || "(nothing)");
  heard.style.margin = "0";
  row.append(
    playButton(take.audio, sub ? `${who}, ${sub}` : who, row),
    el("div", { className: "who" }, who, ...(sub ? [el("small", {}, sub)] : [])),
    el("div", { className: "num" + (take.wer > 0 ? " bad" : "") }, pct(take.wer), el("small", {}, "WER")),
    el("div", { className: "num" }, take.utmos == null ? "–" : take.utmos.toFixed(2), el("small", {}, "UTMOS")),
    heard,
  );
  return row;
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

// ------------------------------------------------------------- sections

function normSection(data) {
  const raw = data.items.filter((i) => i.cond === "raw");
  const pairs = raw.map((r) => ({ raw: r, norm: data.items.find((i) => i.cond === "norm" && i.id === r.id) }))
    .filter((p) => p.norm);
  if (!pairs.length) { document.querySelector(".norm").hidden = true; return; }
  // start with the model whose stress-test WER rises most on raw text (from the results table)
  let model = "chatterbox_mtl";
  let pair = pairs[pairs.length - 1];

  const sentences = $("norm-sentences"), models = $("norm-models");
  const render = () => {
    const a = pair.raw.text.split(" "), b = pair.norm.input.split(" ");
    const [am, bm] = diffWords(a, b);
    $("norm-written").replaceChildren(marked(a, am, "w"));
    $("norm-spoken").replaceChildren(marked(b, bm, "s"));
    for (const btn of sentences.children) btn.setAttribute("aria-pressed", String(btn.dataset.id === pair.raw.id));
    for (const btn of models.children) btn.setAttribute("aria-pressed", String(btn.dataset.key === model));
    stop();
    const name = data.models.find((m) => m.key === model).name;
    $("norm-takes").replaceChildren(
      takeRow(pair.raw.takes[model], "Raw written text", name),
      takeRow(pair.norm.takes[model], "Normalized text", name),
    );
    const note = BUNDLED_NORMALIZER[model];
    $("norm-note").hidden = !note;
    $("norm-note").textContent = note || "";
  };

  for (const p of pairs) {
    const words = p.raw.text.split(" ");
    const [am] = diffWords(words, p.norm.input.split(" "));
    const b = el("button", { type: "button" }, changedSpans(words, am));
    b.dataset.id = p.raw.id;
    b.addEventListener("click", () => { pair = p; render(); });
    sentences.append(b);
  }
  for (const m of data.models) {
    const b = el("button", { type: "button" }, m.name);
    b.dataset.key = m.key;
    b.addEventListener("click", () => { model = m.key; render(); });
    models.append(b);
  }
  render();
}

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

fetch("data.json")
  .then((r) => r.json())
  .then((data) => {
    $("lede").textContent = `Every model ran on the same NVIDIA T4 with the same sentences, text normalizer and scoring: ${data.n_takes.toLocaleString("en-US")} clips, scored for pronunciation, predicted naturalness, speed and size. Play any of them below.`;
    normSection(data);
    listenSection(data);
    resultsSection(data);
  })
  .catch(() => {
    $("lede").textContent = "The sample data could not be loaded. Open this page through a web server (for example GitHub Pages), not as a local file.";
  });
