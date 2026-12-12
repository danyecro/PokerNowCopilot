import { n as normalizeSettings, g as getSettings, S as STORAGE_KEYS, M as MANUAL_LOG_PULL_HANDS, s as setSettings } from "./chunks/storage.js";
let audio = null;
function unlockAudio() {
  try {
    audio ??= new AudioContext();
    if (audio.state === "suspended") void audio.resume();
  } catch {
    audio = null;
  }
}
function playPing(volume = 0.25) {
  if (!audio) return;
  if (audio.state === "suspended") {
    void audio.resume().then(() => {
      if (audio?.state === "running") tones(audio, volume);
    }).catch(() => void 0);
    return;
  }
  if (audio.state === "running") tones(audio, volume);
}
function tones(audio2, volume) {
  const now = audio2.currentTime;
  [[880, 0], [1320, 0.14]].forEach(([freq, at]) => {
    const osc = audio2.createOscillator();
    const gain = audio2.createGain();
    osc.type = "sine";
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(1e-4, now + at);
    gain.gain.exponentialRampToValueAtTime(volume, now + at + 0.02);
    gain.gain.exponentialRampToValueAtTime(1e-4, now + at + 0.18);
    osc.connect(gain).connect(audio2.destination);
    osc.start(now + at);
    osc.stop(now + at + 0.2);
  });
}
const TABLE = {
  "22": 0.507,
  "33": 0.533,
  "44": 0.568,
  "55": 0.603,
  "66": 0.629,
  "77": 0.663,
  "88": 0.695,
  "99": 0.725,
  AA: 0.854,
  AKs: 0.666,
  AKo: 0.656,
  AQs: 0.664,
  AQo: 0.645,
  AJs: 0.649,
  AJo: 0.632,
  ATs: 0.648,
  ATo: 0.626,
  A9s: 0.627,
  A9o: 0.602,
  A8s: 0.621,
  A8o: 0.599,
  A7s: 0.612,
  A7o: 0.586,
  A6s: 0.599,
  A6o: 0.573,
  A5s: 0.596,
  A5o: 0.58,
  A4s: 0.589,
  A4o: 0.566,
  A3s: 0.581,
  A3o: 0.559,
  A2s: 0.576,
  A2o: 0.554,
  KK: 0.823,
  KQs: 0.634,
  KQo: 0.618,
  KJs: 0.626,
  KJo: 0.604,
  KTs: 0.62,
  KTo: 0.598,
  K9s: 0.597,
  K9o: 0.574,
  K8s: 0.583,
  K8o: 0.566,
  K7s: 0.577,
  K7o: 0.55,
  K6s: 0.569,
  K6o: 0.537,
  K5s: 0.555,
  K5o: 0.534,
  K4s: 0.55,
  K4o: 0.52,
  K3s: 0.544,
  K3o: 0.514,
  K2s: 0.534,
  K2o: 0.504,
  QQ: 0.8,
  QJs: 0.603,
  QJo: 0.583,
  QTs: 0.598,
  QTo: 0.575,
  Q9s: 0.579,
  Q9o: 0.55,
  Q8s: 0.559,
  Q8o: 0.539,
  Q7s: 0.543,
  Q7o: 0.519,
  Q6s: 0.536,
  Q6o: 0.517,
  Q5s: 0.528,
  Q5o: 0.504,
  Q4s: 0.517,
  Q4o: 0.491,
  Q3s: 0.511,
  Q3o: 0.488,
  Q2s: 0.502,
  Q2o: 0.472,
  JJ: 0.773,
  JTs: 0.577,
  JTo: 0.553,
  J9s: 0.56,
  J9o: 0.534,
  J8s: 0.542,
  J8o: 0.514,
  J7s: 0.526,
  J7o: 0.498,
  J6s: 0.507,
  J6o: 0.479,
  J5s: 0.499,
  J5o: 0.472,
  J4s: 0.488,
  J4o: 0.463,
  J3s: 0.479,
  J3o: 0.45,
  J2s: 0.474,
  J2o: 0.446,
  TT: 0.753,
  T9s: 0.542,
  T9o: 0.512,
  T8s: 0.518,
  T8o: 0.495,
  T7s: 0.503,
  T7o: 0.484,
  T6s: 0.49,
  T6o: 0.461,
  T5s: 0.472,
  T5o: 0.439,
  T4s: 0.47,
  T4o: 0.437,
  T3s: 0.462,
  T3o: 0.427,
  T2s: 0.448,
  T2o: 0.416,
  "98s": 0.509,
  "98o": 0.482,
  "97s": 0.492,
  "97o": 0.463,
  "96s": 0.474,
  "96o": 0.447,
  "95s": 0.457,
  "95o": 0.429,
  "94s": 0.442,
  "94o": 0.409,
  "93s": 0.431,
  "93o": 0.4,
  "92s": 0.424,
  "92o": 0.39,
  "87s": 0.479,
  "87o": 0.451,
  "86s": 0.461,
  "86o": 0.432,
  "85s": 0.444,
  "85o": 0.415,
  "84s": 0.43,
  "84o": 0.393,
  "83s": 0.409,
  "83o": 0.375,
  "82s": 0.404,
  "82o": 0.367,
  "76s": 0.455,
  "76o": 0.421,
  "75s": 0.437,
  "75o": 0.402,
  "74s": 0.419,
  "74o": 0.378,
  "73s": 0.398,
  "73o": 0.368,
  "72s": 0.383,
  "72o": 0.346,
  "65s": 0.431,
  "65o": 0.396,
  "64s": 0.416,
  "64o": 0.378,
  "63s": 0.395,
  "63o": 0.36,
  "62s": 0.376,
  "62o": 0.345,
  "54s": 0.413,
  "54o": 0.38,
  "53s": 0.394,
  "53o": 0.361,
  "52s": 0.377,
  "52o": 0.345,
  "43s": 0.388,
  "43o": 0.352,
  "42s": 0.369,
  "42o": 0.331,
  "32s": 0.361,
  "32o": 0.319
};
const combos = (cls) => cls.length === 2 ? 6 : cls.endsWith("s") ? 4 : 12;
function handsFrom(equity) {
  const above = Object.entries(TABLE).filter(([, e]) => e >= equity).sort((x, y) => x[1] - y[1]);
  const n = above.reduce((s, [cls]) => s + combos(cls), 0);
  return { share: n / 1326, weakest: above.slice(0, 4).map(([cls]) => cls) };
}
const $ = (id) => document.getElementById(id);
let settings = normalizeSettings(void 0);
async function save(patch) {
  settings = { ...await getSettings(), ...patch };
  await setSettings(settings);
  paint();
}
function saveHud(patch) {
  return save({ hud: { ...settings.hud, ...patch } });
}
function paint() {
  const s = settings, hud = s.hud;
  $("show-overlays").checked = s.showOverlays;
  for (const b of document.querySelectorAll("#scale button")) {
    b.classList.toggle("on", Math.abs(Number(b.dataset.v) - hud.scale) < 0.01);
  }
  for (const b of document.querySelectorAll("#theme button")) {
    b.classList.toggle("on", b.dataset.v === hud.theme);
  }
  for (const box of document.querySelectorAll("#hud-checks input[data-hud]")) {
    box.checked = Boolean(hud[box.dataset.hud]);
  }
  $("afk").checked = s.afkMode !== "off";
  $("alert").checked = s.goodHandAlert;
  $("alert-opts").classList.toggle("off", !s.goodHandAlert);
  $("alert-equity").value = String(Math.round(s.alertEquity * 100));
  paintAlertEquity(Math.round(s.alertEquity * 100));
  $("alert-pairs").checked = s.alertPairs;
  $("alert-volume").value = String(Math.round(s.alertVolume * 100));
  $("auto").checked = s.autoAnalyze;
  $("log-count").value = String(s.logPullHands || MANUAL_LOG_PULL_HANDS);
  paintPreview(hud);
}
function paintPreview(hud) {
  const el = $("preview");
  el.dataset.theme = hud.theme;
  el.style.setProperty("--hs", String(hud.scale));
  const row = (hud.marks ? '<span class="sb-mark">●2</span>' : "") + `<b class="sb-vp">${hud.streetStats ? "71/44" : "42/9"}</b>` + (hud.streetStats ? '<span class="sb-lbl">CB/FCB</span>' : "") + (hud.type ? '<span class="sb-type">Fish</span>' : "") + (hud.spot ? '<span class="sb-spot">BB</span>' : "") + '<span class="sb-n">87</span>' + (hud.exploit ? '<span class="sb-x">🎯</span>' : "");
  el.innerHTML = `<div class="seat-badge"><div class="sb-row">${row}</div>` + (hud.edge ? `<div class="sb-edge">Value-bet thinner, don't bluff</div>` : "") + (hud.raiseRange ? '<div class="sb-range"><b>Open ≈9%</b> 88+, ATs+, KQs, AJo+</div>' : "") + "</div>";
}
function wire() {
  $("show-overlays").addEventListener("change", (e) => void save({ showOverlays: e.target.checked }));
  $("scale").addEventListener("click", (e) => {
    const v = e.target.closest("button")?.dataset.v;
    if (v) void saveHud({ scale: Number(v) });
  });
  $("theme").addEventListener("click", (e) => {
    const v = e.target.closest("button")?.dataset.v;
    if (v) void saveHud({ theme: v });
  });
  $("hud-checks").addEventListener("change", (e) => {
    const box = e.target;
    const key = box.dataset.hud;
    if (key) void saveHud({ [key]: box.checked });
  });
  $("afk").addEventListener("change", (e) => void save({ afkMode: e.target.checked ? "check-fold" : "off" }));
  $("alert").addEventListener("change", (e) => void save({ goodHandAlert: e.target.checked }));
  $("alert-equity").addEventListener("input", (e) => {
    paintAlertEquity(Number(e.target.value));
  });
  $("alert-equity").addEventListener("change", (e) => void save({ alertEquity: Number(e.target.value) / 100 }));
  $("alert-pairs").addEventListener("change", (e) => void save({ alertPairs: e.target.checked }));
  $("alert-volume").addEventListener("change", (e) => {
    const v = Number(e.target.value) / 100;
    unlockAudio();
    playPing(v);
    void save({ alertVolume: v });
  });
  $("alert-test").addEventListener("click", () => {
    unlockAudio();
    playPing(Number($("alert-volume").value) / 100);
  });
  $("auto").addEventListener("change", (e) => void save({ autoAnalyze: e.target.checked }));
  $("open-db").addEventListener("click", () => {
    void chrome.tabs.create({ url: chrome.runtime.getURL("database.html") });
    window.close();
  });
  $("open-options").addEventListener("click", () => {
    void chrome.tabs.create({ url: chrome.runtime.getURL("database.html#settings") });
    window.close();
  });
  const reset = $("reset-layout");
  let armed = null;
  reset.addEventListener("click", () => {
    if (!armed) {
      reset.textContent = "Click again to reset";
      reset.classList.add("warn");
      armed = setTimeout(() => {
        armed = null;
        reset.textContent = "Reset layout";
        reset.classList.remove("warn");
      }, 3e3);
      return;
    }
    clearTimeout(armed);
    armed = null;
    void chrome.storage.local.remove(STORAGE_KEYS.LAYOUT).then(() => {
      reset.textContent = "Layout reset";
      reset.classList.remove("warn");
    });
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    const change = area === "local" ? changes[STORAGE_KEYS.SETTINGS] : void 0;
    if (!change) return;
    settings = normalizeSettings(change.newValue);
    paint();
  });
}
let logTimer = null;
function logStatus(text, kind = "") {
  const el = $("log-status");
  el.textContent = text;
  el.className = `hint${kind ? ` ${kind}` : ""}`;
}
function logBusy(on) {
  $("log-pull").disabled = on;
  $("log-count").disabled = on;
  if (!on && logTimer) {
    clearTimeout(logTimer);
    logTimer = null;
  }
}
function wireLogPull() {
  $("log-count").addEventListener("change", (e) => void save({ logPullHands: Number(e.target.value) || MANUAL_LOG_PULL_HANDS }));
  $("log-pull").addEventListener("click", () => void startLogPull());
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.type === "LOG_PULL_PROGRESS") {
      logStatus(`Reading the table log — ${msg.done}/${msg.total} hands…`, "busy");
    } else if (msg.type === "LOG_PULL_RESULT") {
      logBusy(false);
      logStatus(msg.found === 0 ? "No completed hand in the log yet." : msg.ingested === 0 ? `${msg.found} hands read — all already counted.` : `+${msg.ingested} new of ${msg.found} hands.`);
    }
  });
}
async function startLogPull() {
  const hands = Number($("log-count").value) || MANUAL_LOG_PULL_HANDS;
  const tabs = await chrome.tabs.query({ url: "https://*.pokernow.com/*" });
  const tab = tabs.find((t) => t.active) ?? tabs[0];
  if (tab?.id == null) {
    logStatus("Open a PokerNow table first.", "error");
    return;
  }
  logBusy(true);
  logStatus(`Reading the table log (${hands} hands)…`, "busy");
  try {
    await chrome.tabs.sendMessage(tab.id, { type: "LOG_PULL_REQUEST", minHands: hands });
  } catch {
    logBusy(false);
    logStatus("The table did not answer — reload the PokerNow tab and try again.", "error");
    return;
  }
  logTimer = setTimeout(() => {
    logBusy(false);
    logStatus("No answer from the table — is the PokerNow tab still open?", "error");
  }, 1e4 + hands * 700);
}
function cloudText(s) {
  if (!s.signedIn) return "Cloud: signed out — sign in under Player database → Data";
  const backup = s.lastBackupAt ? ` · backup ${ago(s.lastBackupAt)}` : "";
  return `Cloud: ${s.email ?? "signed in"}${backup}${s.crew ? ` · crew ${s.crew}` : ""}`;
}
function ago(ms) {
  const min = Math.round((Date.now() - ms) / 6e4);
  return min < 1 ? "just now" : min < 60 ? `${min} min ago` : min < 1440 ? `${Math.round(min / 60)} h ago` : `${Math.round(min / 1440)} d ago`;
}
async function paintCloud() {
  const line = $("cloud-line");
  line.addEventListener("click", (e) => {
    e.preventDefault();
    void chrome.tabs.create({ url: chrome.runtime.getURL("database.html#data") });
    window.close();
  });
  try {
    const reply = await chrome.runtime.sendMessage({ type: "CLOUD", op: "status" });
    line.textContent = cloudText(reply.status);
    line.classList.toggle("on", reply.status.signedIn);
  } catch {
    line.textContent = "Cloud: not reachable";
  }
}
function paintAlertEquity(pct) {
  $("alert-equity-v").textContent = `${pct}%`;
  const { share, weakest } = handsFrom(pct / 100);
  $("alert-equity-hint").textContent = share ? `Before the flop: the best ${Math.max(1, Math.round(share * 100))}% of hands, down to ${weakest.join(", ")}.` : "Before the flop: no hand reaches this.";
}
async function init() {
  settings = await getSettings();
  wire();
  wireLogPull();
  void paintCloud();
  paint();
}
void init();
//# sourceMappingURL=popup.js.map
