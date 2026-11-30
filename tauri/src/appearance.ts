export const interfaceCopy = {
  zh: { user: "用户", avatar: "用户头像", defaultAvatar: "默认用户头像", profile: "用户菜单", dark: "深色模式", settings: "设置", language: "语言", version: "版本", back: "返回", minimizeWindow: "最小化", maximizeWindow: "最大化", restoreWindow: "还原", closeWindow: "关闭", messages: "消息", send: "发送", input: "消息内容", placeholder: "输入消息…", expand: "展开侧边栏", collapse: "收起侧边栏", resize: "调整侧边栏宽度" },
  en: { user: "User", avatar: "User avatar", defaultAvatar: "Default user avatar", profile: "User menu", dark: "Dark mode", settings: "Settings", language: "Language", version: "Version", back: "Back", minimizeWindow: "Minimize", maximizeWindow: "Maximize", restoreWindow: "Restore", closeWindow: "Close", messages: "Messages", send: "Send", input: "Message", placeholder: "Type a message…", expand: "Expand sidebar", collapse: "Collapse sidebar", resize: "Resize sidebar" },
};

export type Language = keyof typeof interfaceCopy;
