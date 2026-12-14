import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import { isTauri } from "@tauri-apps/api/core";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import "katex/dist/katex.min.css";
import { normalizeDisplayMathDelimiters } from "./markdownMath";
import type { Language } from "./appearance";
import { MessageAttachments } from "./ChatAttachments";
import type { ChatAttachment } from "./ChatAttachments";
import type { ModelChoice } from "./ModelSelector";
import { Button } from "./components";

export type Message = { text: string } & (
  | { role: "user"; sentAt: number; attachments?: ChatAttachment[]; model?: ModelChoice }
  | { role: "assistant" }
);

const sendTimeFormat = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
});

const copyLabels = {
  zh: { idle: "复制消息", copied: "已复制", failed: "复制失败" },
  en: { idle: "Copy message", copied: "Copied", failed: "Couldn't copy message" },
};

export function ChatMessage(message: Message & { language: Language }) {
  if (message.role === "user") return <UserBubble {...message} />;
  return (
    <div className="message-markdown assistant-reply">
      <Markdown remarkPlugins={[remarkGfm, remarkMath]} rehypePlugins={[rehypeKatex]}>{normalizeDisplayMathDelimiters(message.text)}</Markdown>
    </div>
  );
}

function UserBubble({ text, sentAt, attachments, language }: {
  text: string;
  sentAt: number;
  attachments?: ChatAttachment[];
  language: Language;
}) {
  const [status, setStatus] = useState<"idle" | "copied" | "failed">("idle");
  const resetTimer = useRef<number>(undefined);
  const labels = copyLabels[language];

  useEffect(() => () => window.clearTimeout(resetTimer.current), []);

  async function copyMessage() {
    try {
      if (isTauri()) await writeText(text);
      else await navigator.clipboard.writeText(text);
      setStatus("copied");
    } catch {
      setStatus("failed");
    }
    window.clearTimeout(resetTimer.current);
    resetTimer.current = window.setTimeout(() => setStatus("idle"), 1800);
  }

  return (
    <div className="user-message">
      <div className="user-bubble">
        {attachments && attachments.length > 0 && <MessageAttachments attachments={attachments} language={language} />}
        {text && <div className="message-markdown"><Markdown remarkPlugins={[remarkGfm, remarkMath]} rehypePlugins={[rehypeKatex]}>{normalizeDisplayMathDelimiters(text)}</Markdown></div>}
      </div>
      <div className="user-message-meta">
        <time dateTime={new Date(sentAt).toISOString()}>{sendTimeFormat.format(sentAt)}</time>
        {text && <Button
          variant="icon"
          className="message-copy"
          onClick={copyMessage}
          aria-label={labels.idle}
          data-tooltip={labels[status]}
        >
          {status === "copied" ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
        </Button>}
        <span className="message-copy-status" role="status">
          {status === "idle" ? "" : labels[status]}
        </span>
      </div>
    </div>
  );
}
