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
  $("alert-equity-v").textContent = `${Math.round(s.alertEquity * 100)}%`;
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
    $("alert-equity-v").textContent = `${e.target.value}%`;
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
async function init() {
  settings = await getSettings();
  wire();
  wireLogPull();
  void paintCloud();
  paint();
}
void init();
//# sourceMappingURL=popup.js.map
