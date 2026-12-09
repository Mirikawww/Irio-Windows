import type { Language } from "./appearance";
import { maxChatAttachments } from "./attachmentSelection";
import type { AttachmentFeedback } from "./attachmentSelection";

export const attachmentCopy = {
  zh: {
    upload: "上传附件", attachments: "附件", remove: "移除附件",
    limit: `每条消息最多添加 ${maxChatAttachments} 个附件`,
    overflow: `每条消息最多添加 ${maxChatAttachments} 个附件，超出的文件未添加`,
    duplicate: "已跳过内容相同的附件", readError: "无法读取部分附件，已跳过",
  },
  en: {
    upload: "Upload attachments", attachments: "Attachments", remove: "Remove attachment",
    limit: `You can attach up to ${maxChatAttachments} files per message`,
    overflow: `You can attach up to ${maxChatAttachments} files per message, so extra files were skipped`,
    duplicate: "Attachments with identical contents were skipped", readError: "Some attachments could not be read and were skipped",
  },
};

export function attachmentFeedbackMessage(language: Language, kind: keyof AttachmentFeedback) {
  return attachmentCopy[language][kind];
}
