import { g as getSettings, s as setSettings } from "./chunks/storage.js";
import { A as AVAILABLE_MODELS } from "./chunks/constants.js";
import { s as sanitizeApiKey, e as engineBaseUrl, p as providerFromKey, d as directCallKeyProblem } from "./chunks/agentEngineClient.js";
const apiKeyInput = document.getElementById("api-key");
const modelSelect = document.getElementById("model");
const showOverlays = document.getElementById("show-overlays");
const saveStatus = document.getElementById("save-status");
const keyProviderHint = document.getElementById("key-provider");
const agentResource = document.getElementById("agent-resource");
const agentMode = document.getElementById("agent-mode");
const PROVIDER_LABEL = {
  openrouter: "OpenRouter",
  openai: "OpenAI",
  anthropic: "Anthropic",
  // Never inferred from a key — the agent is chosen by its resource name, and
  // it authenticates with whichever Google key is configured.
  agentengine: "Agent Engine"
};
function paintModels() {
  const selected = modelSelect.value;
  modelSelect.replaceChildren();
  const providers = [...new Set(AVAILABLE_MODELS.map((m) => m.provider))];
  for (const provider of providers) {
    const group = document.createElement("optgroup");
    group.label = PROVIDER_LABEL[provider];
    for (const m of AVAILABLE_MODELS.filter((x) => x.provider === provider)) {
      const opt = document.createElement("option");
      opt.value = m.id;
      opt.textContent = m.label;
      group.appendChild(opt);
    }
    modelSelect.appendChild(group);
  }
  if (selected) modelSelect.value = selected;
}
function ensureOption(id) {
  if (!id || [...modelSelect.options].some((o) => o.value === id)) return;
  const opt = document.createElement("option");
  opt.value = id;
  opt.textContent = `${id} (saved)`;
  modelSelect.appendChild(opt);
}
function paintKeyHint() {
  const key = sanitizeApiKey(apiKeyInput.value);
  const provider = providerFromKey(key);
  const modelProvider = AVAILABLE_MODELS.find((m) => m.id === modelSelect.value)?.provider;
  const problem = directCallKeyProblem(key);
  keyProviderHint.textContent = apiKeyInput.value.trim() === "" ? "" : problem ? problem : provider ? `Detected: ${PROVIDER_LABEL[provider]}` + (modelProvider && modelProvider !== provider ? ` — pick one of its models below.` : "") : "Unrecognised key prefix — the model’s provider will be used.";
}
apiKeyInput.addEventListener("input", paintKeyHint);
modelSelect.addEventListener("change", paintKeyHint);
async function load() {
  paintModels();
  const settings = await getSettings();
  apiKeyInput.value = settings.apiKey;
  ensureOption(settings.model);
  modelSelect.value = settings.model;
  showOverlays.checked = settings.showOverlays;
  agentResource.value = settings.agentEngineResource;
  agentMode.value = settings.agentEngineMode;
  paintKeyHint();
}
document.getElementById("btn-save")?.addEventListener("click", async () => {
  const current = await getSettings();
  const settings = {
    ...current,
    apiKey: sanitizeApiKey(apiKeyInput.value),
    model: modelSelect.value,
    showOverlays: showOverlays.checked,
    // Accept the "//aiplatform.googleapis.com/projects/…" form the console shows
    // as well as the bare resource name.
    agentEngineResource: agentResource.value.trim().replace(/^\/\/[^/]+\//, ""),
    agentEngineMode: agentMode.value
  };
  if (settings.agentEngineResource && !engineBaseUrl(settings.agentEngineResource)) {
    saveStatus.textContent = "Agent resource must look like projects/…/locations/…/reasoningEngines/…";
    saveStatus.className = "error";
    return;
  }
  await setSettings(settings);
  chrome.runtime.sendMessage({ type: "SETTINGS_UPDATED", settings });
  saveStatus.textContent = "Saved!";
  saveStatus.className = "";
  setTimeout(() => {
    saveStatus.textContent = "";
  }, 2e3);
});
load().catch(console.error);
//# sourceMappingURL=options.js.map
