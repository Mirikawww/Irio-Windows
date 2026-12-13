import { useEffect, useId, useRef, useState } from "react";
import type { FormEvent, MouseEvent as ReactMouseEvent, Ref } from "react";
import { flushSync } from "react-dom";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { ModelIcon, modelMappings } from "@lobehub/icons";
import { Braces, Check, ChevronDown, Copy, EllipsisVertical, Eye, EyeOff, List, Plus, RefreshCw, Trash2, X } from "lucide-react";
import { Alert, Button, LoadingBar, SettingsCard, SettingsDropdown, SettingsEntry, SettingsRow, Switch } from "./components";
import type { Language } from "./appearance";
import "./ProviderSettings.css";

export const providerSettingsTitle = { zh: "模型提供商", en: "Model providers" };
type Editor = "edit";

const protocols = {
  CHAT_COMPLETIONS: ["OpenAI Chat Completions", "https://api.openai.com/v1"],
  RESPONSES: ["OpenAI Responses", "https://api.openai.com/v1"],
  ANTHROPIC: ["Anthropic Messages", "https://api.anthropic.com"],
  GEMINI: ["Google Gemini generateContent API", "https://generativelanguage.googleapis.com/v1beta"],
  GEMINI_INTERACTIONS: ["Google Gemini Interactions API", "https://generativelanguage.googleapis.com/v1beta"],
  MINIMAX_VIDEO: ["MiniMax Video Generation V2", "https://api.minimax.io"],
} as const;

type Protocol = keyof typeof protocols;
const protocolOptions = Object.keys(protocols) as Protocol[];
const protocolLabel = (protocol: Protocol) => protocols[protocol][0];
type ProviderError = "saveError" | "invalidName" | "invalidUrl";
type Header = { name: string; value: string };
type HeadersDraft = { mode: "list"; rows: Header[] } | { mode: "json"; text: string };
type ModelMetadata = {
  name?: string;
};
type ModelListCache = { models: string[]; metadata?: Record<string, ModelMetadata>; disabledModels?: string[] };
type ApiKey = { name: string; value: string; enabled: boolean; modelCache?: ModelListCache };
const maxProviderKeys = 10;
type Provider = {
  id: string;
  name: string;
  protocol: Protocol;
  endpoint: string;
  apiKeys: ApiKey[];
  headers: Header[];
  enabled: boolean;
  avatarHue?: number;
};
type ProviderDraft = Omit<Provider, "headers"> & { headers: HeadersDraft };

const copyByLanguage = {
  zh: {
    moreActions: "更多操作", providerActions: (name: string) => `${name}：更多操作`,
    add: "添加提供商", name: "名称", protocol: "协议", endpoint: "端点 URL", apiKey: "API 密钥",
    manageKeys: "管理密钥", addKey: "添加密钥", keyName: "密钥名称", defaultKey: "默认密钥",
    enableKey: (name: string) => "启用" + name, disableKey: (name: string) => "停用" + name,
    removeKey: (name: string) => "移除" + name, copyKey: (name: string) => "复制" + name,
    copiedKey: (name: string) => "已复制" + name, copyFailed: (name: string) => "复制" + name + "失败",
    keyStatus: (enabled: number, total: number, created: number, limit: number) => "已开启 " + enabled + "/" + total + " 个，已创建 " + created + "/" + limit + " 个",
    headers: "自定义请求头", headerName: "请求头名称", headerValue: "请求头值", addHeader: "添加请求头",
    editHeadersJson: "JSON 编辑", editHeadersList: "键值列表", headersJson: "自定义请求头 JSON",
    invalidHeadersJson: "请输入有效的 JSON 对象，每个请求头名称必须唯一，值必须是字符串。",
    removeHeader: "移除请求头", showKey: "显示密钥", hideKey: "隐藏密钥", enabled: "启用",
    save: "保存", close: "关闭", cancel: "取消", remove: "删除提供商", confirm: "确认删除", deleteMessage: (name: string) => `确定删除「${name}」？它的配置也会被删除。`,
    select: "请先添加或选择一个提供商", loading: "正在读取提供商…", loadError: "无法读取提供商配置。", saveError: "无法保存提供商配置。", retry: "重试",
    invalidUrl: "请输入有效的 HTTP 或 HTTPS 端点。", invalidName: "请输入提供商名称。",
    invalidHeaders: "请求头名称必须有效且不能重复，值不能包含换行符。",
    models: "模型", noKeys: "请先添加 API 密钥。", queryModels: "获取模型", refreshModels: "刷新模型",
    enableModel: (name: string) => `启用 ${name}`, disableModel: (name: string) => `停用 ${name}`,
    notFetched: "尚未获取模型列表。", noModels: "此密钥没有可用模型。", modelRequestFailed: "刷新模型列表失败。", disabledKey: "此密钥已停用。",
    providerDisabled: "此提供商已停用。", desktopModels: "请在桌面客户端查询模型。",
    unsupportedModels: "此协议暂不支持查询模型列表。",
  },
  en: {
    moreActions: "More actions", providerActions: (name: string) => `${name}: More actions`,
    add: "Add provider", name: "Name", protocol: "Protocol", endpoint: "Endpoint URL", apiKey: "API key",
    manageKeys: "Manage keys", addKey: "Add key", keyName: "Key name", defaultKey: "Default key",
    enableKey: (name: string) => "Enable " + name, disableKey: (name: string) => "Disable " + name,
    removeKey: (name: string) => "Remove " + name, copyKey: (name: string) => "Copy " + name,
    copiedKey: (name: string) => "Copied " + name, copyFailed: (name: string) => "Couldn't copy " + name,
    keyStatus: (enabled: number, total: number, created: number, limit: number) => enabled + "/" + total + " enabled, " + created + "/" + limit + " created",
    headers: "Custom headers", headerName: "Header name", headerValue: "Header value", addHeader: "Add header",
    editHeadersJson: "Edit JSON", editHeadersList: "Key-value list", headersJson: "Custom headers JSON",
    invalidHeadersJson: "Enter a valid JSON object with unique header names and string values.",
    removeHeader: "Remove header", showKey: "Show key", hideKey: "Hide key", enabled: "Enable",
    save: "Save", close: "Close", cancel: "Cancel", remove: "Delete provider", confirm: "Confirm deletion", deleteMessage: (name: string) => `Delete “${name}”? Its configuration will also be removed.`,
    select: "Add or select a provider first", loading: "Loading providers…", loadError: "Couldn’t load provider settings.", saveError: "Couldn’t save provider settings.", retry: "Retry",
    invalidUrl: "Enter a valid HTTP or HTTPS endpoint.", invalidName: "Enter a provider name.",
    invalidHeaders: "Use valid, unique header names and values without line breaks.",
    models: "Models", noKeys: "Add an API key to view its models.", queryModels: "Get models", refreshModels: "Refresh models",
    enableModel: (name: string) => `Enable ${name}`, disableModel: (name: string) => `Disable ${name}`,
    notFetched: "The model list hasn't been fetched yet.", noModels: "No models are available for this key.", modelRequestFailed: "Couldn't refresh the model list.", disabledKey: "This key is disabled.",
    providerDisabled: "This provider is disabled.", desktopModels: "Open the desktop app to load models.",
    unsupportedModels: "Model listing is not supported for this protocol.",
  },
};

// Browser previews keep credentials in memory for the current session.
let previewProviders: Provider[] = [];
let pendingWrite: Promise<unknown> = Promise.resolve();

function loadProviders() {
  return pendingWrite.catch(() => {}).then(() =>
    isTauri() ? invoke<Provider[]>("load_provider_settings") : previewProviders);
}

export type ComposerModel = {
  providerId: string; provider: string; keyIndex: number; keyName: string; modelId: string; name: string;
};

export async function loadComposerModels(): Promise<ComposerModel[]> {
  const providers = await loadProviders();
  return providers.filter((provider) => provider.enabled).flatMap((provider) => {
    const models: ComposerModel[] = [];
    for (const [keyIndex, key] of provider.apiKeys.entries()) {
      if (!key.enabled || !key.modelCache) continue;
      const { metadata, disabledModels } = key.modelCache;
      const disabled = new Set(disabledModels);
      for (const modelId of new Set(key.modelCache.models)) {
        if (disabled.has(modelId)) continue;
        const name = modelDisplayName(metadata?.[modelId]?.name || modelId);
        models.push({ providerId: provider.id, provider: provider.name, keyIndex, keyName: key.name, modelId, name });
      }
    }
    return models;
  });
}

function preserveModelCaches(keys: ApiKey[], savedKeys: ApiKey[]) {
  return keys.map(({ modelCache: _cache, ...key }) => {
    const modelCache = savedKeys.find((saved) => saved.value === key.value)?.modelCache;
    return modelCache ? { ...key, modelCache } : key;
  });
}

function modelQueryIdentity(provider: Provider) {
  return JSON.stringify([provider.endpoint, provider.protocol, provider.headers, provider.enabled,
    provider.apiKeys.map(({ name, value, enabled }) => [name, value, enabled])]);
}

const avatarHueSteps = 360_000;
const avatarPalette = Array.from({ length: 24 }, (_, index) => index * 15_000);

function pickAvatarHue(used: Set<number>, seed: number) {
  const available = avatarPalette.filter((hue) => !used.has(hue));
  if (available.length) return available[seed % available.length];

  let hue = seed % avatarHueSteps;
  while (used.has(hue)) hue = (hue + 1) % avatarHueSteps;
  return hue;
}

function fillProviderAvatarHues(providers: Provider[]) {
  const used = new Set<number>(providers.flatMap(({ avatarHue }) => avatarHue === undefined ? [] : [avatarHue]));
  return providers.map((provider) => {
    if (provider.avatarHue !== undefined) return provider;
    // Legacy records get a stable starting point until their color is saved with the next edit.
    let seed = 0;
    for (const character of provider.id) seed = (Math.imul(seed, 31) + character.charCodeAt(0)) >>> 0;
    const avatarHue = pickAvatarHue(used, seed);
    used.add(avatarHue);
    return { ...provider, avatarHue };
  });
}

function validProviderEndpoint(endpoint: string) {
  try {
    const url = new URL(endpoint);
    return /^https?:\/\//i.test(endpoint) && (url.protocol === "http:" || url.protocol === "https:") && !url.username && !url.password;
  } catch {
    return false;
  }
}

export function ProviderSettings({ language, editor, onEditorChange, headingRef }: {
  language: Language;
  headingRef: Ref<HTMLHeadingElement>;
  editor: Editor | null;
  onEditorChange: (editor: Editor | null) => void;
}) {
  const copy = copyByLanguage[language];
  const [providers, setProviders] = useState<Provider[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<ProviderError | null>(null);
  const [draft, setDraft] = useState<ProviderDraft | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Provider | null>(null);
  const [adding, setAdding] = useState(false);
  const [managingKeys, setManagingKeys] = useState(false);
  const editing = editor === "edit";
  const mounted = useRef(false);
  const latestProviders = useRef<Provider[]>([]);
  const savedProviders = useRef<Provider[]>([]);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    if (editor === null) {
      setDraft(null);
      setManagingKeys(false);
    }
  }, [editor]);

  useEffect(() => {
    let active = true;
    void loadProviders().then((items) => {
      if (!active) return;
      const loaded = fillProviderAvatarHues(items);
      latestProviders.current = savedProviders.current = loaded;
      setProviders(loaded);
    }, () => {
      if (active) setLoadFailed(true);
    });
    return () => { active = false; };
  }, [attempt]);

  async function persist(next: Provider[], blocking = true) {
    if (blocking) {
      setError(null);
      setSaving(true);
    }
    latestProviders.current = next;
    let savedSnapshot = next;
    // Serialize full-list snapshots so edits cannot race with each other, addition or deletion.
    const write = pendingWrite.catch(() => {}).then(async () => {
      savedSnapshot = next.map((provider) => ({ ...provider, apiKeys: preserveModelCaches(provider.apiKeys,
        savedProviders.current.find(({ id }) => id === provider.id)?.apiKeys ?? []) }));
      if (isTauri()) await invoke("save_provider_settings", { providers: savedSnapshot });
      else previewProviders = savedSnapshot;
      savedProviders.current = savedSnapshot;
      if (latestProviders.current === next) latestProviders.current = savedSnapshot;
    });
    pendingWrite = write;
    try {
      await write;
      if (mounted.current) {
        setProviders(savedSnapshot);
        setDraft((current) => {
          const saved = savedSnapshot.find(({ id }) => id === current?.id);
          return current && saved ? { ...current, apiKeys: preserveModelCaches(current.apiKeys, saved.apiKeys) } : current;
        });
      }
      return true;
    } catch {
      if (latestProviders.current === next) {
        latestProviders.current = savedProviders.current;
        if (mounted.current) setError("saveError");
      }
      return false;
    } finally {
      if (blocking && mounted.current) setSaving(false);
    }
  }

  function openEditor(provider: Provider) {
    setError(null);
    const current = latestProviders.current.find(({ id }) => id === provider.id) ?? provider;
    setDraft({ ...current, headers: { mode: "list", rows: current.headers } });
    onEditorChange("edit");
  }

  function closeEditor() {
    if (!mounted.current) return;
    setDraft(null);
    setError(null);
    onEditorChange(null);
  }

  function editProvider(nextDraft: ProviderDraft) {
    setDraft(nextDraft);
    const name = nextDraft.name.trim();
    if (!name) return setError("invalidName");
    const endpoint = nextDraft.endpoint.trim() || protocols[nextDraft.protocol][1];
    if (!validProviderEndpoint(endpoint)) return setError("invalidUrl");
    setError(null);
    const headers = readHeadersDraft(nextDraft.headers);
    if (!headers) return;

    const provider = { ...nextDraft, name, endpoint, headers };
    const current = latestProviders.current.find(({ id }) => id === provider.id);
    if (!current || JSON.stringify(current) === JSON.stringify(provider)) return;
    void persist(latestProviders.current.map((item) => item.id === provider.id ? provider : item), false);
  }

  async function saveProviderKeys(id: string, apiKeys: ApiKey[]) {
    // Saving keys is independent of any incomplete edits in the detail form.
    const current = latestProviders.current;
    if (!current.some((provider) => provider.id === id)) return false;
    apiKeys = preserveModelCaches(apiKeys, current.find((provider) => provider.id === id)!.apiKeys);
    const saved = await persist(current.map((provider) => provider.id === id ? { ...provider, apiKeys } : provider), false);
    if (saved && mounted.current) {
      setDraft((provider) => provider?.id === id ? { ...provider, apiKeys } : provider);
      setError((currentError) => currentError === "saveError" ? null : currentError);
    }
    return saved;
  }

  function saveModelCache(queried: Provider, groups: KeyModels[]) {
    const { id, apiKeys: queriedKeys } = queried;
    const updateCache = (keys: ApiKey[]) => {
      if (keys.length !== queriedKeys.length) return null;
      const unchanged = keys.every((key, index) => {
        const queried = queriedKeys[index];
        return key.name === queried.name && key.value === queried.value && key.enabled === queried.enabled;
      });
      if (!unchanged) return null;
      let changed = false;
      const apiKeys = keys.map((key, index) => {
        const group = groups[index];
        if (group.status !== "loaded") return key;
        changed = true;
        return {
          ...key,
          modelCache: {
            models: group.models,
            metadata: group.metadata,
            disabledModels: (key.modelCache?.disabledModels ?? []).filter((model) => group.models.includes(model)),
          },
        };
      });
      return changed ? apiKeys : null;
    };

    const updateProvider = (provider: Provider) => {
      if (provider.id !== id || modelQueryIdentity(provider) !== modelQueryIdentity(queried)) return provider;
      const apiKeys = updateCache(provider.apiKeys);
      return apiKeys ? { ...provider, apiKeys } : provider;
    };
    latestProviders.current = latestProviders.current.map(updateProvider);
    savedProviders.current = savedProviders.current.map(updateProvider);
    if (!mounted.current) return;
    setProviders(savedProviders.current);
    setDraft((current) => {
      if (current?.id !== id) return current;
      const apiKeys = updateCache(current.apiKeys);
      return apiKeys ? { ...current, apiKeys } : current;
    });
  }

  async function setModelEnabled(queried: Provider, keyIndex: number, modelId: string, enabled: boolean) {
    const write = pendingWrite.catch(() => {}).then(async () => {
      const current = latestProviders.current.find(({ id }) => id === queried.id);
      if (!current || modelQueryIdentity(current) !== modelQueryIdentity(queried)) return false;
      const key = current.apiKeys[keyIndex];
      if (!key?.modelCache?.models.includes(modelId)) return false;
      const disabledModels = new Set(key.modelCache.disabledModels ?? []);
      if (enabled) disabledModels.delete(modelId);
      else disabledModels.add(modelId);
      const apiKeys = current.apiKeys.map((item, index) => index === keyIndex
        ? { ...item, modelCache: { ...item.modelCache!, disabledModels: [...disabledModels] } }
        : item);
      const next = latestProviders.current.map((item) => item.id === current.id ? { ...item, apiKeys } : item);
      if (isTauri()) await invoke("save_provider_settings", { providers: next });
      else previewProviders = next;
      latestProviders.current = savedProviders.current = next;
      if (mounted.current) {
        setProviders(next);
        setDraft((draft) => draft?.id === current.id ? { ...draft, apiKeys } : draft);
      }
      return true;
    });
    pendingWrite = write;
    try {
      return await write;
    } catch {
      return false;
    }
  }

  async function remove() {
    if (!deleteTarget || !providers || saving) return false;
    const removed = await persist(latestProviders.current.filter(({ id }) => id !== deleteTarget.id));
    if (removed && draft?.id === deleteTarget.id) closeEditor();
    return removed;
  }

  const errorText = error ? copy[error] : "";
  const selectedProvider = providers?.find(({ id }) => id === draft?.id);
  const titleName = draft?.name.trim() || selectedProvider?.name;

  return (
    <div className="provider-layout">
      <nav className="provider-sidebar" aria-label={providerSettingsTitle[language]}>
        <div className="provider-sidebar-top">
          <SettingsEntry className="provider-sidebar-entry" aria-haspopup="dialog" leading={<Plus size={16} aria-hidden="true" />}
            disabled={!providers || saving} onClick={() => setAdding(true)}>
            {copy.add}
          </SettingsEntry>
        </div>
        <div className="provider-sidebar-list">
          {providers?.map((provider) => {
            const selected = editing && draft?.id === provider.id;
            return (
              <div className="provider-sidebar-item" key={provider.id}>
                <SettingsEntry className="provider-sidebar-entry" leading={<ProviderAvatar provider={provider} />}
                  aria-current={selected ? "page" : undefined} disabled={saving} onClick={() => { if (!selected) openEditor(provider); }}>
                  {provider.name}
                </SettingsEntry>
                <ProviderMoreMenu label={copy.providerActions(provider.name)} tooltip={copy.moreActions}
                  removeLabel={copy.remove} disabled={saving}
                  onDelete={() => { setError(null); setDeleteTarget(provider); }} />
              </div>
            );
          })}
        </div>
      </nav>
      {adding && providers && (
        <AddProviderDialog language={language} saving={saving} onDismiss={() => { setAdding(false); setError(null); }}
          onSave={(provider) => {
            const current = latestProviders.current;
            const used = new Set(current.flatMap(({ avatarHue }) => avatarHue === undefined ? [] : [avatarHue]));
            const seed = crypto.getRandomValues(new Uint32Array(1))[0];
            return persist([...current, { ...provider, avatarHue: pickAvatarHue(used, seed) }]);
          }} />
      )}
      {deleteTarget && (
        <DeleteProviderDialog copy={copy} name={deleteTarget.name} saving={saving} error={errorText}
          onDismiss={() => { setDeleteTarget(null); setError(null); }} onConfirm={remove} />
      )}
      {editing && draft && managingKeys && (
        <ManageProviderKeysDialog copy={copy} initialKeys={draft.apiKeys}
          onDismiss={() => setManagingKeys(false)} onSave={(keys) => saveProviderKeys(draft.id, keys)} />
      )}
      <div className="provider-detail-scroll">
        <div className="provider-detail">
          {editing && draft ? (
            <form className="personal-settings provider-edit-form" autoComplete="off" onSubmit={(event) => event.preventDefault()}>
              <header className="provider-edit-heading">
                <h1 ref={headingRef} id="settings-title" tabIndex={-1}>
                  <ProviderAvatar provider={draft} name={titleName} />
                  <span>{titleName}</span>
                </h1>
                <Switch key={draft.id} className="provider-edit-action" label={copy.enabled} checked={draft.enabled} disabled={saving}
                  onToggle={() => editProvider({ ...draft, enabled: !draft.enabled })} />
              </header>
              <SettingsCard as="fieldset" disabled={saving} className="provider-fields">
                <SettingsRow label={<label htmlFor="provider-name">{copy.name}</label>}>
                  <input className="provider-input" id="provider-name" value={draft.name}
                    onChange={(event) => editProvider({ ...draft, name: event.target.value })} />
                </SettingsRow>
                <SettingsRow label={<span id="provider-protocol-label">{copy.protocol}</span>}>
                  <SettingsDropdown id="provider-protocol" labelId="provider-protocol-label" className="provider-protocol-trigger"
                    value={draft.protocol} options={protocolOptions} labelFor={protocolLabel} disabled={saving}
                    onChange={(protocol) => editProvider({ ...draft, protocol })} />
                </SettingsRow>
                <SettingsRow label={<label htmlFor="provider-endpoint">{copy.endpoint}</label>}>
                  <input className="provider-input" id="provider-endpoint" dir="ltr" placeholder={protocols[draft.protocol][1]}
                    value={draft.endpoint} onChange={(event) => editProvider({ ...draft, endpoint: event.target.value })} />
                </SettingsRow>
                <SettingsRow label={<span>{copy.apiKey}</span>}>
                  <Button aria-haspopup="dialog" onClick={() => setManagingKeys(true)}>{copy.manageKeys}</Button>
                </SettingsRow>
                <div className="personal-row provider-headers-section">
                  <ProviderHeadersEditor copy={copy} draft={draft.headers}
                    onChange={(headers) => editProvider({ ...draft, headers })} />
                </div>
              </SettingsCard>
              {errorText && !deleteTarget && <p className="personal-hint" role="alert">{errorText}</p>}
              {selectedProvider && <ProviderModelGroups key={selectedProvider.id} provider={selectedProvider} copy={copy}
                onModelsFetched={saveModelCache} onModelEnabledChange={setModelEnabled} />}
            </form>
          ) : (
            <>
              <h1 ref={headingRef} id="settings-title" tabIndex={-1}>{copy.select}</h1>
              <div className="personal-settings">
                {!providers && !loadFailed && <p className="personal-hint" role="status">{copy.loading}</p>}
                {loadFailed && (
                  <SettingsCard>
                    <SettingsRow label={<span role="alert">{copy.loadError}</span>}>
                      <Button onClick={() => { setLoadFailed(false); setAttempt((previous) => previous + 1); }}>{copy.retry}</Button>
                    </SettingsRow>
                  </SettingsCard>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

type KeyModels = {
  status: "loaded" | "error" | "disabled" | "unsupported";
  models: string[];
  metadata: Record<string, ModelMetadata>;
};

function modelDisplayName(name: string) {
  const separator = name.indexOf(": ");
  return separator >= 0 ? name.slice(separator + 2) : name;
}

function ModelRow({ modelId, metadata, copy, disabled, onToggle }: {
  modelId: string;
  metadata?: ModelMetadata;
  copy: (typeof copyByLanguage)[Language];
  disabled: boolean;
  onToggle: (enabled: boolean) => Promise<boolean>;
}) {
  const [saving, setSaving] = useState(false);
  const hasModelIcon = modelMappings.some(({ keywords }) =>
    keywords.some((keyword) => new RegExp(keyword, "i").test(modelId)));
  const enabled = !disabled;
  const displayName = modelDisplayName(metadata?.name ?? modelId);
  return (
    <li className="provider-model-item" data-has-logo={hasModelIcon ? "true" : "false"}>
      {hasModelIcon && <span className="provider-model-logo" aria-hidden="true">
        <ModelIcon model={modelId} type="color" size={16} />
      </span>}
      <div className="provider-model-copy">
        <div className="provider-model-name">
          {metadata?.name && <strong>{modelDisplayName(metadata.name)}</strong>}
          <code>{modelId}</code>
        </div>
      </div>
      <Switch className="provider-model-toggle" label={enabled ? copy.disableModel(displayName) : copy.enableModel(displayName)}
        checked={enabled} disabled={saving} onToggle={async () => {
          setSaving(true);
          await onToggle(!enabled);
          setSaving(false);
        }} />
    </li>
  );
}

function ModelKeyGroup({ name, index, renderModels }: {
  name: string;
  index: number;
  renderModels: (index: number) => React.ReactNode;
}) {
  const [expanded, setExpanded] = useState(index === 0);
  const [hasOpened, setHasOpened] = useState(index === 0);
  return (
    <section className="provider-model-key-group">
      <h3>
        <button type="button" className="provider-model-key-heading" aria-expanded={expanded}
          onClick={() => {
            setHasOpened(true);
            setExpanded((open) => !open);
          }}>
          <span>{name}</span>
          <ChevronDown size={16} aria-hidden="true" />
        </button>
      </h3>
      <div className="provider-model-key-panel" inert={!expanded}>
        <div>{hasOpened && renderModels(index)}</div>
      </div>
    </section>
  );
}

function ProviderModelGroups({ provider, copy, onModelsFetched, onModelEnabledChange }: {
  provider: Provider;
  copy: (typeof copyByLanguage)[Language];
  onModelsFetched: (provider: Provider, groups: KeyModels[]) => void;
  onModelEnabledChange: (provider: Provider, keyIndex: number, modelId: string, enabled: boolean) => Promise<boolean>;
}) {
  const { id: providerId, endpoint, protocol, enabled, apiKeys } = provider;
  const identity = modelQueryIdentity(provider);
  const [lastQuery, setLastQuery] = useState<{ identity: string; groups: KeyModels[] | null; noticeId: string | null } | null>(null);
  const [fetching, setFetching] = useState(false);
  const desktop = isTauri();
  const canQuery = desktop && enabled && protocol !== "MINIMAX_VIDEO" && apiKeys.some((key) => key.enabled);
  const currentQuery = lastQuery?.identity === identity ? lastQuery : null;
  const refreshSequence = useRef(0);
  const failedKeys = apiKeys.flatMap((key, index) =>
    currentQuery?.groups?.[index]?.status === "error" ? [key.name || copy.defaultKey] : []);

  async function fetchModels() {
    if (!canQuery || fetching) return;
    setFetching(true);
    const noticeId = String(++refreshSequence.current);
    const query = pendingWrite.catch(() => {}).then(async () => {
      const groups = await invoke<KeyModels[]>("fetch_provider_models", { providerId, endpoint, protocol });
      if (groups.length !== apiKeys.length) throw new Error("Model response did not match API keys");
      onModelsFetched(provider, groups);
      return groups;
    });
    pendingWrite = query;
    try {
      const groups = await query;
      setLastQuery({ identity, groups, noticeId: groups.some((group) => group.status === "error") ? noticeId : null });
    } catch {
      setLastQuery({ identity, groups: null, noticeId });
    } finally {
      setFetching(false);
    }
  }

  function renderModels(index: number) {
    const liveGroup = currentQuery?.groups?.[index];
    const cache = apiKeys[index].modelCache;
    const models = liveGroup?.status === "loaded" ? liveGroup.models : cache?.models;
    const metadata = { ...cache?.metadata, ...liveGroup?.metadata };
    const disabledModels = new Set(cache?.disabledModels ?? []);
    let status: string | null = null;
    if (!enabled) status = copy.providerDisabled;
    else if (!apiKeys[index].enabled) status = copy.disabledKey;
    else if (protocol === "MINIMAX_VIDEO") status = copy.unsupportedModels;
    else if (!cache && liveGroup?.status !== "loaded") status = desktop ? copy.notFetched : copy.desktopModels;
    return (
      <>
        {status && <p role="status">{status}</p>}
        {models && (models.length ? <ul>{models.map((model) => <ModelRow key={model} modelId={model}
          metadata={metadata[model]} copy={copy} disabled={disabledModels.has(model)}
          onToggle={(enabled) => onModelEnabledChange(provider, index, model, enabled)} />)}</ul> : <p>{copy.noModels}</p>)}
      </>
    );
  }

  return (
    <section className="provider-model-groups" aria-labelledby="provider-models-title">
      <header className="provider-model-heading">
        <div className="provider-model-heading-title">
          <h2 id="provider-models-title">{copy.models}</h2>
          {canQuery && <Button variant="icon" className="provider-model-refresh" aria-label={copy.refreshModels}
            data-tooltip={fetching ? undefined : copy.refreshModels} aria-busy={fetching}
            disabled={fetching} onClick={() => void fetchModels()}>
            <RefreshCw size={14} aria-hidden="true" />
            <LoadingBar active={fetching} />
          </Button>}
        </div>
      </header>
      <Alert closeLabel={copy.close} notices={currentQuery?.noticeId ? [{
        kind: "modelRequestFailed",
        id: currentQuery.noticeId,
        message: failedKeys.length && apiKeys.length > 1
          ? `${copy.modelRequestFailed} (${failedKeys.join(", ")})`
          : copy.modelRequestFailed,
      }] : []} onDismiss={(id) => setLastQuery((query) =>
        query?.noticeId === id ? { ...query, noticeId: null } : query)} />
      {apiKeys.length === 0 ? (
        <p className="personal-hint">{copy.noKeys}</p>
      ) : (
        <div className="provider-model-key-groups">
          {apiKeys.length === 1 ? (
            <section className="provider-model-key-group">{renderModels(0)}</section>
          ) : apiKeys.map(({ name }, index) => (
            <ModelKeyGroup key={index + ":" + name} name={name || copy.defaultKey} index={index} renderModels={renderModels} />
          ))}
        </div>
      )}
    </section>
  );
}

function ProviderMoreMenu({ label, tooltip, removeLabel, disabled, onDelete }: {
  label: string;
  tooltip: string;
  removeLabel: string;
  disabled: boolean;
  onDelete: () => void;
}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  return (
    <>
      <Button ref={trigger} variant="icon" className="provider-more-button" popoverTarget={id}
        aria-label={label} data-tooltip={tooltip} disabled={disabled}>
        <EllipsisVertical size={16} aria-hidden="true" />
      </Button>
      <div ref={menu} className="provider-more-menu" id={id} popover="auto" aria-label={label}>
        <button type="button" className="provider-delete-item" autoFocus disabled={disabled}
          onClick={() => { menu.current?.hidePopover(); trigger.current?.focus(); onDelete(); }}>
          <Trash2 size={14} aria-hidden="true" />
          <span>{removeLabel}</span>
        </button>
      </div>
    </>
  );
}

async function closeProviderDialog(element: HTMLDialogElement | null) {
  if (!element?.open || element.dataset.closing) return;
  if (typeof element.animate === "function" && element.closest('[data-motion="full"]')) {
    const start = getComputedStyle(element);
    const opacity = start.opacity;
    const transform = start.transform;
    element.dataset.closing = "true";
    const keyframes = [{ opacity, transform }, { opacity: 0, transform: "scale(0.96)" }];
    await element.animate(keyframes, { duration: 120, easing: "ease-in", fill: "forwards" }).finished.catch(() => {});
  }
  if (element.open) element.close();
}

function DeleteProviderDialog({ copy, name, saving, error, onDismiss, onConfirm }: {
  copy: (typeof copyByLanguage)[Language];
  name: string;
  saving: boolean;
  error: string;
  onDismiss: () => void;
  onConfirm: () => Promise<boolean>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => { element?.close(); };
  }, []);

  return (
    <dialog ref={dialog} className="provider-add-dialog provider-delete-dialog personal-settings"
      onMouseDown={startWindowDragFromDialogBackdrop}
      aria-labelledby="provider-delete-title" aria-describedby="provider-delete-message"
      onCancel={(event) => { event.preventDefault(); if (!saving) void closeProviderDialog(dialog.current); }}
      onClose={(event) => { if (!event.currentTarget.open) onDismiss(); }}>
      <h2 id="provider-delete-title">{copy.remove}</h2>
      <p id="provider-delete-message">{copy.deleteMessage(name)}</p>
      {error && <p className="personal-hint" role="alert">{error}</p>}
      <div className="personal-actions provider-form-actions">
        <Button autoFocus disabled={saving} onClick={() => void closeProviderDialog(dialog.current)}>{copy.cancel}</Button>
        <Button className="provider-confirm-delete" disabled={saving} onClick={async () => {
          if (!dialog.current?.open || dialog.current.dataset.closing) return;
          if (await onConfirm()) void closeProviderDialog(dialog.current);
        }}>{copy.confirm}</Button>
      </div>
    </dialog>
  );
}

function ProviderAvatar({ provider, name = provider.name }: { provider: Pick<Provider, "name" | "avatarHue">; name?: string }) {
  return (
    <span className="provider-avatar" aria-hidden="true"
      style={{ backgroundColor: `hsl(${(provider.avatarHue ?? 0) / 1000} 68% 78%)` }}>
      {Array.from((Array.from(name.trim())[0] ?? "").toUpperCase())[0] || "?"}
    </span>
  );
}

function startWindowDragFromDialogBackdrop(event: ReactMouseEvent<HTMLDialogElement>) {
  const overTitlebarCaption = event.clientY < 32
    && event.clientX >= 38
    && event.clientX < window.innerWidth - 132;
  if (event.target !== event.currentTarget || event.button !== 0 || !overTitlebarCaption || !isTauri()) return;
  void getCurrentWindow().startDragging().catch(console.error);
}

function ManageProviderKeysDialog({ copy, initialKeys, onDismiss, onSave }: {
  copy: (typeof copyByLanguage)[Language];
  initialKeys: ApiKey[];
  onDismiss: () => void;
  onSave: (keys: ApiKey[]) => boolean | Promise<boolean>;
}) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const nextId = useRef(initialKeys.length);
  const [keys, setKeys] = useState(() => initialKeys.map((key, index) => ({ ...key, id: index })));
  const [copyStatuses, setCopyStatuses] = useState<Record<number, "copied" | "failed">>({});
  const copyTimers = useRef(new Map<number, number>());
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const atLimit = keys.length >= maxProviderKeys;
  const canSave = keys.every(({ name, value }) => name.trim() && value.trim());
  const enabledCount = keys.filter(({ enabled }) => enabled).length;

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => {
      element?.close();
      for (const timer of copyTimers.current.values()) window.clearTimeout(timer);
    };
  }, []);

  function addKey() {
    if (atLimit) return;
    const keyId = nextId.current++;
    flushSync(() => setKeys([...keys, { id: keyId, name: "", value: "", enabled: true }]));
    document.getElementById(`${id}-${keyId}-name`)?.focus();
  }

  function removeKey(index: number) {
    const neighbor = keys[index + 1] ?? keys[index - 1];
    const removed = keys[index];
    const timer = copyTimers.current.get(removed.id);
    if (timer !== undefined) window.clearTimeout(timer);
    copyTimers.current.delete(removed.id);
    setCopyStatuses((current) => {
      const next = { ...current };
      delete next[removed.id];
      return next;
    });
    flushSync(() => setKeys(keys.filter((_, position) => position !== index)));
    if (neighbor) document.getElementById(`${id}-${neighbor.id}-remove`)?.focus();
    else addButton.current?.focus();
  }

  function updateKey(keyId: number, field: "name" | "value", value: string) {
    setKeys((current) => current.map((key) => key.id === keyId ? { ...key, [field]: value } : key));
    const timer = copyTimers.current.get(keyId);
    if (timer !== undefined) window.clearTimeout(timer);
    copyTimers.current.delete(keyId);
    setCopyStatuses((current) => {
      if (!(keyId in current)) return current;
      const next = { ...current };
      delete next[keyId];
      return next;
    });
  }

  function toggleKey(keyId: number) {
    setKeys((current) => current.map((key) => key.id === keyId ? { ...key, enabled: !key.enabled } : key));
  }

  async function copyKey(keyId: number, value: string) {
    if (!value) return;
    let status: "copied" | "failed";
    try {
      if (isTauri()) await writeText(value);
      else await navigator.clipboard.writeText(value);
      status = "copied";
    } catch {
      status = "failed";
    }
    setCopyStatuses((current) => ({ ...current, [keyId]: status }));
    const previousTimer = copyTimers.current.get(keyId);
    if (previousTimer !== undefined) window.clearTimeout(previousTimer);
    const timer = window.setTimeout(() => {
      setCopyStatuses((current) => {
        const next = { ...current };
        delete next[keyId];
        return next;
      });
      copyTimers.current.delete(keyId);
    }, 1800);
    copyTimers.current.set(keyId, timer);
  }

  const dismiss = () => closeProviderDialog(dialog.current);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSave || saving || !dialog.current?.open || dialog.current.dataset.closing) return;
    setSaving(true);
    setSaveFailed(false);
    const saved = await onSave(keys.map(({ name, value, enabled }) => ({ name: name.trim(), value: value.trim(), enabled })));
    setSaving(false);
    if (saved) void dismiss();
    else setSaveFailed(true);
  }

  return (
    <dialog ref={dialog} className="provider-add-dialog provider-keys-dialog personal-settings"
      onMouseDown={startWindowDragFromDialogBackdrop}
      aria-labelledby={`${id}-title`} aria-describedby={`${id}-status`}
      onCancel={(event) => {
        event.stopPropagation();
        event.preventDefault();
        if (!saving) void dismiss();
      }}
      onClose={(event) => {
        event.stopPropagation();
        if (!event.currentTarget.open) onDismiss();
      }}>
      <header className="provider-add-heading">
        <h2 id={`${id}-title`}>{copy.manageKeys}</h2>
        <Button variant="icon" className="provider-add-close" aria-label={copy.close} data-tooltip={copy.close}
          autoFocus={atLimit} disabled={saving} onClick={() => void dismiss()}>
          <X size={18} aria-hidden="true" />
        </Button>
      </header>
      <p className="personal-hint provider-keys-status" id={`${id}-status`} role="status">
        {copy.keyStatus(enabledCount, keys.length, keys.length, maxProviderKeys)}
      </p>
      <form autoComplete="off" onSubmit={(event) => void submit(event)}>
        <div className="provider-keys-list">
          {keys.map((key, index) => {
            const keyName = key.name.trim() || copy.defaultKey;
            const nameId = `${id}-${key.id}-name`;
            const valueId = `${id}-${key.id}-value`;
            return (
              <fieldset key={key.id} className="provider-key-entry"
                aria-label={keyName} disabled={saving}>
                <Switch label={key.enabled ? copy.disableKey(keyName) : copy.enableKey(keyName)} checked={key.enabled}
                  onToggle={() => toggleKey(key.id)} />
                <input className="provider-input provider-key-name" id={nameId} value={key.name} required
                  aria-label={copy.keyName} placeholder={copy.keyName}
                  onChange={(event) => updateKey(key.id, "name", event.target.value)} />
                <ProviderKeyInput id={valueId} value={key.value} copy={copy}
                  onChange={(value) => updateKey(key.id, "value", value)} />
                <Button className="provider-key-copy" disabled={!key.value}
                  aria-label={copyStatuses[key.id] === "copied" ? copy.copiedKey(keyName)
                    : copyStatuses[key.id] === "failed" ? copy.copyFailed(keyName) : copy.copyKey(keyName)}
                  data-tooltip={copyStatuses[key.id] === "copied" ? copy.copiedKey(keyName)
                    : copyStatuses[key.id] === "failed" ? copy.copyFailed(keyName) : copy.copyKey(keyName)}
                  onClick={() => void copyKey(key.id, key.value)}>
                  {copyStatuses[key.id] === "copied" ? <Check size={16} aria-hidden="true" />
                    : copyStatuses[key.id] === "failed" ? <X size={16} aria-hidden="true" />
                    : <Copy size={16} aria-hidden="true" />}
                </Button>
                <Button id={`${id}-${key.id}-remove`} className="provider-icon-button provider-key-delete"
                  aria-label={copy.removeKey(keyName)} data-tooltip={copy.removeKey(keyName)} onClick={() => removeKey(index)}>
                  <Trash2 size={16} aria-hidden="true" />
                </Button>
              </fieldset>
            );
          })}
        </div>
        <div className="provider-keys-toolbar">
          <Button className="provider-action provider-add-key" ref={addButton} autoFocus={!atLimit}
            disabled={atLimit || saving} onClick={addKey}>
            <Plus size={14} aria-hidden="true" />{copy.addKey}
          </Button>
        </div>
        {saveFailed && <p className="personal-hint" role="alert">{copy.saveError}</p>}
        <div className="personal-actions provider-form-actions">
          <Button disabled={saving} onClick={() => void dismiss()}>{copy.cancel}</Button>
          <Button type="submit" className="provider-add-save" disabled={!canSave || saving}>{copy.save}</Button>
        </div>
      </form>
    </dialog>
  );
}

function ProviderKeyInput({ id, value, copy, onChange }: {
  id: string;
  value: string;
  copy: (typeof copyByLanguage)[Language];
  onChange: (value: string) => void;
}) {
  const [revealed, setRevealed] = useState(false);
  const label = revealed ? copy.hideKey : copy.showKey;
  const toggleReveal = () => setRevealed((current) => !current);
  return (
    <div className="provider-key-field" onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setRevealed(false);
    }} onKeyDown={(event) => {
      if (!event.altKey || event.ctrlKey || event.shiftKey || event.metaKey || event.key !== "F8") return;
      event.preventDefault();
      if (value.length > 0 && !event.repeat) toggleReveal();
    }}>
      <input className="provider-input" id={id} type={revealed ? "text" : "password"} autoComplete="new-password"
        dir="ltr" required aria-label={copy.apiKey} placeholder={copy.apiKey}
        value={value} onChange={(event) => {
          const next = event.target.value;
          if (!next) setRevealed(false);
          onChange(next);
        }} />
      {value.length > 0 && (
        <button type="button" className="provider-key-reveal" aria-label={label} data-tooltip={label} aria-controls={id} aria-keyshortcuts="Alt+F8"
          onMouseDown={(event) => event.preventDefault()} onClick={toggleReveal}>
          {revealed ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
        </button>
      )}
    </div>
  );
}

function normalizeHeaders(headers: Header[]) {
  if (headers.some(({ value }) => /[\r\n]/.test(value))) return null;
  const normalized = headers.map(({ name, value }) => ({ name: name.trim(), value: value.trim() }))
    .filter(({ name, value }) => name || value);
  const names = new Set<string>();
  for (const { name } of normalized) {
    const key = name.toLowerCase();
    if (!/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(key) || names.has(key)) return null;
    names.add(key);
  }
  return normalized;
}

function parseHeadersJson(text: string): Header[] | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return null;

  const values = new Map<string, unknown>(Object.entries(parsed));
  const headers: Header[] = [];
  // Read the original key order and reject duplicates that JSON.parse would collapse.
  for (const [, property, colon] of text.matchAll(/("(?:[^"\\]|\\.)*")(\s*:)?/gs)) {
    if (!colon) continue;
    const name: string = JSON.parse(property);
    const value = values.get(name);
    if (typeof value !== "string" || !name.trim()) return null;
    headers.push({ name, value });
    values.delete(name);
  }
  return values.size === 0 ? headers : null;
}

function readHeadersDraft(draft: HeadersDraft) {
  const rows = draft.mode === "list" ? draft.rows : parseHeadersJson(draft.text);
  return rows && normalizeHeaders(rows);
}

function ProviderHeadersEditor({ copy, draft, onChange }: {
  copy: (typeof copyByLanguage)[Language];
  draft: HeadersDraft;
  onChange: (draft: HeadersDraft) => void;
}) {
  const id = useId();
  const rows = draft.mode === "list" ? draft.rows : parseHeadersJson(draft.text);
  const normalized = rows && normalizeHeaders(rows);
  const error = rows ? copy.invalidHeaders : copy.invalidHeadersJson;
  const modeLabel = draft.mode === "json" ? copy.editHeadersList : copy.editHeadersJson;
  const ModeIcon = draft.mode === "json" ? List : Braces;

  function switchMode() {
    if (!normalized) return;
    if (draft.mode === "json") {
      onChange({ mode: "list", rows: normalized });
    } else {
      const properties = normalized.map(({ name, value }) => [name, value] as const);
      const text = JSON.stringify(Object.fromEntries(properties), normalized.map(({ name }) => name), 2);
      onChange({ mode: "json", text });
    }
  }

  function updateRow(index: number, field: keyof Header, value: string, rows: Header[]) {
    onChange({ mode: "list", rows: rows.map((row, position) => position === index ? { ...row, [field]: value } : row) });
  }

  return (
    <div className="provider-headers" role="group" aria-labelledby={`${id}-label`}>
      <div className="provider-headers-heading">
        <span id={`${id}-label`}>{copy.headers}</span>
        <Button variant="icon" className="provider-headers-mode" aria-label={modeLabel} data-tooltip={modeLabel}
          disabled={!normalized} onClick={switchMode}>
          <ModeIcon size={16} aria-hidden="true" />
        </Button>
      </div>
      {draft.mode === "json" ? (
        <textarea className="provider-input provider-headers-json" dir="ltr" rows={5}
          aria-label={copy.headersJson} aria-invalid={!normalized}
          aria-describedby={normalized ? undefined : `${id}-error`}
          spellCheck={false} autoComplete="off" value={draft.text}
          onChange={(event) => onChange({ mode: "json", text: event.target.value })} />
      ) : (
        <>
          {draft.rows.map(({ name, value }, index) => (
            <div className="provider-header" key={index}>
              <input className="provider-input" aria-label={`${copy.headerName} ${index + 1}`} placeholder={copy.headerName} value={name}
                onChange={(event) => updateRow(index, "name", event.target.value, draft.rows)} />
              <input className="provider-input" type="password" autoComplete="new-password" aria-label={`${copy.headerValue} ${index + 1}`}
                placeholder={copy.headerValue} value={value} onChange={(event) => updateRow(index, "value", event.target.value, draft.rows)} />
              <Button className="provider-icon-button" aria-label={`${copy.removeHeader} ${index + 1}`}
                data-tooltip={`${copy.removeHeader} ${index + 1}`}
                onClick={() => onChange({ mode: "list", rows: draft.rows.filter((_, position) => position !== index) })}>
                <X size={16} aria-hidden="true" />
              </Button>
            </div>
          ))}
          <Button className="provider-action provider-add-header"
            onClick={() => onChange({ mode: "list", rows: [...draft.rows, { name: "", value: "" }] })}>
            <Plus size={14} aria-hidden="true" />{copy.addHeader}
          </Button>
        </>
      )}
      {!normalized && <p className="personal-hint" id={`${id}-error`} role="status">{error}</p>}
    </div>
  );
}

function AddProviderDialog({ language, saving, onDismiss, onSave }: {
  language: Language;
  saving: boolean;
  onDismiss: () => void;
  onSave: (provider: Provider) => Promise<boolean>;
}) {
  const copy = copyByLanguage[language];
  const dialog = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState("");
  const [protocol, setProtocol] = useState<Protocol>("CHAT_COMPLETIONS");
  const [endpoint, setEndpoint] = useState("");
  const [apiKeys, setApiKeys] = useState<ApiKey[]>([]);
  const [managingKeys, setManagingKeys] = useState(false);
  const [headers, setHeaders] = useState<HeadersDraft>({ mode: "list", rows: [] });
  const [error, setError] = useState<{ id: string; kind: "invalidUrl" | "saveError" } | null>(null);

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => { element?.close(); };
  }, []);

  const normalizedHeaders = readHeadersDraft(headers);
  const complete = !!name.trim() && normalizedHeaders !== null
    && (headers.mode === "json" || headers.rows.every(({ name }) => !!name.trim()));

  const dismiss = () => closeProviderDialog(dialog.current);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!complete || !normalizedHeaders || saving || dialog.current?.dataset.closing) return;
    const resolvedEndpoint = endpoint.trim() || protocols[protocol][1];
    if (!validProviderEndpoint(resolvedEndpoint)) {
      setError({ id: crypto.randomUUID(), kind: "invalidUrl" });
      return;
    }
    const saved = await onSave({
      id: crypto.randomUUID(), name: name.trim(), protocol, endpoint: resolvedEndpoint,
      apiKeys, headers: normalizedHeaders, enabled: true,
    });
    if (saved) void dismiss();
    else setError({ id: crypto.randomUUID(), kind: "saveError" });
  }

  return (
    <dialog ref={dialog} className="provider-add-dialog personal-settings" aria-labelledby="provider-add-title"
      onMouseDown={startWindowDragFromDialogBackdrop}
      onCancel={(event) => { event.preventDefault(); if (!saving) void dismiss(); }}
      onClose={(event) => { if (!event.currentTarget.open) onDismiss(); }}>
      <header className="provider-add-heading">
        <h2 id="provider-add-title">{copy.add}</h2>
        <Button variant="icon" className="provider-add-close" aria-label={copy.close} data-tooltip={copy.close}
          disabled={saving} onClick={() => void dismiss()}>
          <X size={18} aria-hidden="true" />
        </Button>
      </header>
      <form autoComplete="off" onSubmit={(event) => void submit(event)}>
        <div className="provider-add-blocks">
          <fieldset disabled={saving}>
            <legend><label htmlFor="new-provider-name">{copy.name}</label></legend>
            <input autoFocus className="provider-input" id="new-provider-name" value={name} onChange={(event) => setName(event.target.value)} />
          </fieldset>
          <fieldset disabled={saving}>
            <legend><span id="new-provider-protocol-label">{copy.protocol}</span></legend>
            <SettingsDropdown id="new-provider-protocol" labelId="new-provider-protocol-label" className="provider-protocol-trigger"
              value={protocol} options={protocolOptions} labelFor={protocolLabel} disabled={saving} onChange={setProtocol} />
          </fieldset>
          <fieldset disabled={saving}>
            <legend><label htmlFor="new-provider-endpoint">{copy.endpoint}</label></legend>
            <input className="provider-input" id="new-provider-endpoint" dir="ltr" value={endpoint}
              placeholder={protocols[protocol][1]} onChange={(event) => {
                setEndpoint(event.target.value);
                if (error?.kind === "invalidUrl") setError(null);
              }} />
          </fieldset>
          <fieldset disabled={saving}>
            <legend>{copy.apiKey}</legend>
            <Button className="provider-manage-keys" aria-haspopup="dialog"
              onClick={() => setManagingKeys(true)}>{copy.manageKeys}</Button>
          </fieldset>
          <fieldset disabled={saving}>
            <ProviderHeadersEditor copy={copy} draft={headers} onChange={setHeaders} />
          </fieldset>
        </div>
        <div className="personal-actions provider-form-actions">
          <Button disabled={saving} onClick={() => void dismiss()}>{copy.cancel}</Button>
          <Button type="submit" className="provider-add-save" disabled={!complete || saving}>{copy.save}</Button>
        </div>
      </form>
      <Alert topLayer closeLabel={copy.close} notices={error ? [{ ...error, message: copy[error.kind] }] : []}
        onDismiss={(id) => setError((current) => current?.id === id ? null : current)} />
      {managingKeys && (
        <ManageProviderKeysDialog copy={copy} initialKeys={apiKeys}
          onDismiss={() => setManagingKeys(false)} onSave={(keys) => { setApiKeys(keys); return true; }} />
      )}
    </dialog>
  );
}
