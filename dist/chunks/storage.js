import { S as STORAGE_KEYS, M as MANUAL_LOG_PULL_HANDS, D as DEFAULT_MODEL, i as isKnownModel, R as RETIRED_MODELS } from "./constants.js";
const DEFAULT_HUD = {
  scale: 1,
  theme: "blue",
  marks: true,
  edge: true,
  type: true,
  exploit: false,
  spot: true,
  streetStats: false,
  raiseRange: true
};
const DEFAULT_SETTINGS = {
  apiKey: "",
  model: DEFAULT_MODEL,
  autoAnalyze: false,
  showOverlays: true,
  showSidePanel: true,
  // Never auto-acts unless you switch it on in the side panel, and it resets
  // to 'off' the moment you touch the table again.
  afkMode: "off",
  goodHandAlert: false,
  alertEquity: 0.6,
  alertPairs: true,
  alertVolume: 0.25,
  hud: DEFAULT_HUD,
  logPullHands: MANUAL_LOG_PULL_HANDS,
  agentEngineResource: "",
  agentEngineMode: "exploit"
};
function migrateModel(model) {
  if (!model) return DEFAULT_MODEL;
  if (isKnownModel(model)) return model;
  const retired = RETIRED_MODELS[model];
  if (retired) return retired;
  return model.includes("/") ? model : DEFAULT_MODEL;
}
async function getSettings() {
  const result = await chrome.storage.local.get(STORAGE_KEYS.SETTINGS);
  return normalizeSettings(result[STORAGE_KEYS.SETTINGS]);
}
function normalizeSettings(raw) {
  const stored = raw && typeof raw === "object" ? raw : {};
  const settings = { ...DEFAULT_SETTINGS, ...stored };
  return {
    ...settings,
    // The key field used to be named after the only provider there was.
    apiKey: settings.apiKey || stored.openRouterApiKey || "",
    model: migrateModel(settings.model),
    // Merged field by field, so a badge option added later gets its default.
    hud: { ...DEFAULT_HUD, ...stored.hud ?? {} }
  };
}
async function setSettings(settings) {
  await chrome.storage.local.set({ [STORAGE_KEYS.SETTINGS]: settings });
}
export {
  getSettings as g,
  normalizeSettings as n,
  setSettings as s
};
//# sourceMappingURL=storage.js.map
