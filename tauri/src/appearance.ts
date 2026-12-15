import { invoke, isTauri } from "@tauri-apps/api/core";

export const interfaceCopy = {
  zh: { user: "用户", avatar: "用户头像", defaultAvatar: "默认用户头像", settings: "设置", language: "语言", back: "返回", minimizeWindow: "最小化", maximizeWindow: "最大化", restoreWindow: "还原", closeWindow: "关闭", newChat: "新建对话", untitledChat: "新对话", conversations: "对话列表", load: "无法读取本地对话。", save: "对话未能保存到本地。", generation: "模型请求失败，请重试。", thinking: "正在思考…", connecting: "连接", stopGeneration: "停止回复", messages: "消息", add: "添加", send: "发送", input: "消息内容", placeholder: "输入消息…", expand: "展开侧边栏", collapse: "收起侧边栏", resize: "调整侧边栏宽度" },
  en: { user: "User", avatar: "User avatar", defaultAvatar: "Default user avatar", settings: "Settings", language: "Language", back: "Back", minimizeWindow: "Minimize", maximizeWindow: "Maximize", restoreWindow: "Restore", closeWindow: "Close", newChat: "New chat", untitledChat: "New chat", conversations: "Conversations", load: "Could not load local conversations.", save: "Could not save the conversation locally.", generation: "The model request failed. Try again.", thinking: "Thinking…", connecting: "Connecting", stopGeneration: "Stop response", messages: "Messages", add: "Add", send: "Send", input: "Message", placeholder: "Type a message…", expand: "Expand sidebar", collapse: "Collapse sidebar", resize: "Resize sidebar" },
};

export type Language = keyof typeof interfaceCopy;
export type LanguagePreference = Language | "system";
export type ThemePreference = "system" | "light" | "dark";
export type MotionPreference = "system" | "reduce" | "full";
export type InterfaceDensity = "comfortable" | "compact";

export async function readSystemLanguage(): Promise<Language> {
  const displayLocale = isTauri()
    ? await invoke<string | null>("system_display_locale").catch(() => null)
    : null;
  const locale = displayLocale || navigator.language;
  return /^(zh|cmn|yue)([-_]|$)/i.test(locale) ? "zh" : "en";
}
