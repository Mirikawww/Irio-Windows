import { useEffect, useState } from "react";
import { loadComposerModels } from "./providerStore";
import type { ComposerModel } from "./providerStore";
import { effortLevels, type Effort } from "./components/EffortSlider";

export type ModelChoice = Pick<ComposerModel, "providerId" | "keyIndex" | "modelId"> & { effort: Effort };
const storageKey = "irio.modelChoice";
export const modelSelectorLabels = {
  zh: { choose: "选择模型", search: "搜索模型、提供商或密钥名称", effort: "思考强度", clear: "清除搜索", empty: "暂无已启用的模型", configure: "管理模型提供商", failed: "无法读取模型列表", loading: "正在读取模型…", noResults: "没有匹配的模型" },
  en: { choose: "Select model", search: "Search models, providers or key names", effort: "Reasoning effort", clear: "Clear search", empty: "No enabled models", configure: "Manage model providers", failed: "Could not load models", loading: "Loading models…", noResults: "No matching models" },
};

function savedChoice(): ModelChoice | null {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey) ?? "null");
    if (typeof value?.providerId === "string" && typeof value.modelId === "string" && effortLevels.includes(value.effort)) {
      return { providerId: value.providerId, keyIndex: value.keyIndex ?? 0, modelId: value.modelId, effort: value.effort };
    }
  } catch { /* Ignore a malformed preference. */ }
  return null;
}

export function useModelSelection(settingsOpen: boolean) {
  const [models, setModels] = useState<ComposerModel[]>([]);
  const [status, setStatus] = useState<"loading" | "failed" | "ready">("loading");
  const [preferred, setPreferred] = useState(savedChoice);
  useEffect(() => {
    if (settingsOpen) return;
    let active = true;
    setStatus("loading");
    loadComposerModels().then((items) => {
      if (!active) return;
      setModels(items);
      setStatus("ready");
    }, () => {
      if (active) { setModels([]); setStatus("failed"); }
    });
    return () => { active = false; };
  }, [settingsOpen]);

  const selected = status === "ready"
    ? models.find((item) => item.providerId === preferred?.providerId && item.keyIndex === preferred.keyIndex
      && item.modelId === preferred.modelId) ?? models[0]
    : undefined;
  const effort = preferred?.effort ?? "Medium";
  function choose(model: ComposerModel, level: Effort) {
    const choice = { providerId: model.providerId, keyIndex: model.keyIndex, modelId: model.modelId, effort: level };
    setPreferred(choice);
    localStorage.setItem(storageKey, JSON.stringify(choice));
  }
  return { models, selected, effort, status, choose };
}

export type ModelSelection = ReturnType<typeof useModelSelection>;
