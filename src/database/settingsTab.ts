import { getSettings, setSettings } from '../shared/storage';
import { AVAILABLE_MODELS, type Provider } from '../shared/constants';
import { directCallKeyProblem, providerFromKey, sanitizeApiKey } from '../shared/apiKey';
import { engineBaseUrl } from '../background/agentEngineClient';
import type { Settings } from '../shared/types';

// The settings form: API key, model, agent, overlays. Lives in the player
// database's Settings tab; options.html only forwards there.

const PROVIDER_LABEL: Record<Provider, string> = {
  openrouter: 'OpenRouter',
  openai: 'OpenAI',
  anthropic: 'Anthropic',
  // Never inferred from a key — the agent is chosen by its resource name, and
  // it authenticates with whichever Google key is configured.
  agentengine: 'Agent Engine',
};

export function initSettings(): void {
  const apiKeyInput = document.getElementById('api-key') as HTMLInputElement;
  const modelSelect = document.getElementById('model') as HTMLSelectElement;
  const showOverlays = document.getElementById('show-overlays') as HTMLInputElement;
  const saveStatus = document.getElementById('save-status')!;
  const keyProviderHint = document.getElementById('key-provider')!;
  const agentResource = document.getElementById('agent-resource') as HTMLInputElement;
  const agentMode = document.getElementById('agent-mode') as HTMLSelectElement;

  // ── Model dropdown ────────────────────────────────────────────────────────────

  /** Renders the catalog grouped by provider, keeping the current selection. */
  function paintModels(): void {
    const selected = modelSelect.value;
    modelSelect.replaceChildren();

    const providers = [...new Set(AVAILABLE_MODELS.map(m => m.provider))];

    for (const provider of providers) {
      const group = document.createElement('optgroup');
      group.label = PROVIDER_LABEL[provider];
      for (const m of AVAILABLE_MODELS.filter(x => x.provider === provider)) {
        const opt = document.createElement('option');
        opt.value = m.id;
        opt.textContent = m.label;
        group.appendChild(opt);
      }
      modelSelect.appendChild(group);
    }
    if (selected) modelSelect.value = selected;
  }

  /** Adds an id the catalog does not know — a model saved by an earlier build. */
  function ensureOption(id: string): void {
    if (!id || [...modelSelect.options].some(o => o.value === id)) return;
    const opt = document.createElement('option');
    opt.value = id;
    opt.textContent = `${id} (saved)`;
    modelSelect.appendChild(opt);
  }

  // ── Key → provider hint ───────────────────────────────────────────────────────

  function paintKeyHint(): void {
    const key = sanitizeApiKey(apiKeyInput.value);
    const provider = providerFromKey(key);
    const modelProvider = AVAILABLE_MODELS.find(m => m.id === modelSelect.value)?.provider;
    const problem = directCallKeyProblem(key);
    keyProviderHint.textContent = apiKeyInput.value.trim() === ''
      ? ''
      : problem
        ? problem
        : provider
          ? `Detected: ${PROVIDER_LABEL[provider]}`
            + (modelProvider && modelProvider !== provider ? ` — pick one of its models below.` : '')
          : 'Unrecognised key prefix — the model’s provider will be used.';
  }

  apiKeyInput.addEventListener('input', paintKeyHint);
  modelSelect.addEventListener('change', paintKeyHint);

  // ── Load / save ───────────────────────────────────────────────────────────────

  async function load(): Promise<void> {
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

  document.getElementById('btn-save')!.addEventListener('click', async () => {
    // Re-read first: autoAnalyze is owned by the popup and the AI window and has
    // no field here, so it must be carried over instead of overwritten.
    const current = await getSettings();
    const settings: Settings = {
      ...current,
      apiKey: sanitizeApiKey(apiKeyInput.value),
      model: modelSelect.value,
      showOverlays: showOverlays.checked,
      // Accept the "//aiplatform.googleapis.com/projects/…" form the console shows
      // as well as the bare resource name.
      agentEngineResource: agentResource.value.trim().replace(/^\/\/[^/]+\//, ''),
      agentEngineMode: agentMode.value as Settings['agentEngineMode'],
    };

    if (settings.agentEngineResource && !engineBaseUrl(settings.agentEngineResource)) {
      saveStatus.textContent = 'Agent resource must look like projects/…/locations/…/reasoningEngines/…';
      saveStatus.className = 'error';
      return;
    }

    await setSettings(settings);

    // Notify content scripts of settings change
    chrome.runtime.sendMessage({ type: 'SETTINGS_UPDATED', settings });

    saveStatus.textContent = 'Saved!';
    saveStatus.className = '';
    setTimeout(() => { saveStatus.textContent = ''; }, 2000);
  });

  load().catch(console.error);
}
