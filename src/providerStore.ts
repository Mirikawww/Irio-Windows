import { invoke, isTauri } from "@tauri-apps/api/core";

export const protocols = {
  CHAT_COMPLETIONS: ["OpenAI Chat Completions", "https://api.openai.com/v1"],
  RESPONSES: ["OpenAI Responses", "https://api.openai.com/v1"],
  ANTHROPIC: ["Anthropic Messages", "https://api.anthropic.com"],
  GEMINI: ["Google Gemini generateContent API", "https://generativelanguage.googleapis.com/v1beta"],
  GEMINI_INTERACTIONS: ["Google Gemini Interactions API", "https://generativelanguage.googleapis.com/v1beta"],
  MINIMAX_VIDEO: ["MiniMax Video Generation V2", "https://api.minimax.io"],
} as const;

export type Protocol = keyof typeof protocols;
export const protocolOptions = Object.keys(protocols) as Protocol[];
export const protocolLabel = (protocol: Protocol) => protocols[protocol][0];
export type ProviderError = "saveError" | "invalidName" | "invalidUrl";
export type Header = { name: string; value: string };
export type HeadersDraft = { mode: "list"; rows: Header[] } | { mode: "json"; text: string };
export type ModelMetadata = {
  name?: string;
};
export type ModelListCache = { models: string[]; metadata?: Record<string, ModelMetadata>; disabledModels?: string[] };
export type ApiKey = { name: string; value: string; enabled: boolean; modelCache?: ModelListCache };
export const maxProviderKeys = 10;
export type Provider = {
  id: string;
  name: string;
  protocol: Protocol;
  endpoint: string;
  apiKeys: ApiKey[];
  headers: Header[];
  enabled: boolean;
  avatarHue?: number;
};
export type ProviderDraft = Omit<Provider, "headers"> & { headers: HeadersDraft };
export type ComposerModel = {
  providerId: string; provider: string; keyIndex: number; keyName: string; modelId: string; name: string;
};

// Browser previews keep credentials in memory for the current session.
export const providerStore: { previewProviders: Provider[]; pendingWrite: Promise<unknown> } = {
  previewProviders: [],
  pendingWrite: Promise.resolve(),
};

export function loadProviders() {
  return providerStore.pendingWrite.catch(() => {}).then(() =>
    isTauri() ? invoke<Provider[]>("load_provider_settings") : providerStore.previewProviders);
}

export function modelDisplayName(name: string) {
  const separator = name.indexOf(": ");
  return separator >= 0 ? name.slice(separator + 2) : name;
}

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
