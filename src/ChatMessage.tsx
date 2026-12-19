import { Children, isValidElement, memo, useEffect, useState } from "react";
import type { ComponentProps, ReactElement, ReactNode } from "react";
import { Check, Code2, Copy } from "lucide-react";
import { isTauri } from "@tauri-apps/api/core";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import "katex/dist/katex.min.css";
import { interfaceCopy } from "./appearance";
import type { Language } from "./appearance";
import { MessageAttachments } from "./ChatAttachments";
import type { ChatAttachment } from "./ChatAttachments";
import type { ModelChoice } from "./modelSelection";
import { Button } from "./components";
import { normalizeDisplayMathDelimiters } from "./markdownMath";
import { responseSpeed } from "./generationMetrics";

export type Message = { text: string } & (
  | { role: "user"; sentAt: number; attachments?: ChatAttachment[]; model?: ModelChoice }
  | { role: "assistant"; requestId?: string; streaming?: boolean; connecting?: boolean; error?: string; modelId?: string; modelName?: string; effort?: string; elapsedMs?: number; completedAt?: number; outputTokens?: number; decodeMs?: number; isStreamed?: boolean }
);

const sendTimeFormat = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
});

const copyLabels = {
  zh: { idle: "复制消息", copied: "已复制", failed: "复制失败" },
  en: { idle: "Copy message", copied: "Copied", failed: "Couldn't copy message" },
};

const assistantCopy = {
  zh: { copy: "复制回复", copied: "已复制回复", failed: "复制回复失败", codeCopy: "复制代码", codeCopied: "已复制代码", codeFailed: "复制代码失败", code: "代码", duration: (value: string) => `耗时 ${value}`, completedAt: (time: string, relative: string) => `${relative} · ${time}` },
  en: { copy: "Copy response", copied: "Response copied", failed: "Couldn't copy response", codeCopy: "Copy code", codeCopied: "Code copied", codeFailed: "Couldn't copy code", code: "Code", duration: (value: string) => `Duration ${value}`, completedAt: (time: string, relative: string) => `${relative} · ${time}` },
};

const markdownPlugins = [remarkGfm, remarkMath];
const mathRenderers = [rehypeKatex];
const markdownComponents = { pre: MarkdownCodeBlock };

function useMessageCopy(text: string) {
  const [feedback, setFeedback] = useState<{ status: "copied" | "failed" } | null>(null);

  useEffect(() => {
    if (!feedback) return;
    const timer = window.setTimeout(() => setFeedback(null), 1800);
    return () => window.clearTimeout(timer);
  }, [feedback]);

  async function copyMessage() {
    try {
      if (isTauri()) await writeText(text);
      else await navigator.clipboard.writeText(text);
      setFeedback({ status: "copied" });
    } catch {
      setFeedback({ status: "failed" });
    }
  }

  return { status: feedback?.status ?? "idle", copyMessage } as const;
}

export const ChatMessage = memo(function ChatMessage(message: Message & {
  language: Language;
  isLatest?: boolean;
  thinkingEntryDurationMs?: number;
}) {
  if (message.role === "user") return <UserBubble {...message} />;
  return (
    <div className="message-markdown assistant-reply" data-streaming={message.streaming || undefined}
      data-latest={message.isLatest || undefined}
      data-thinking-entry={message.thinkingEntryDurationMs || undefined}>
      {message.text
        ? <div className="assistant-output">
            <Markdown remarkPlugins={markdownPlugins} rehypePlugins={mathRenderers} components={markdownComponents}>
              {normalizeDisplayMathDelimiters(message.text)}
            </Markdown>
          </div>
        : message.streaming ? <span className="assistant-status" data-connecting={Boolean(message.connecting)}
            role="status" aria-label={message.connecting ? interfaceCopy[message.language].connecting : interfaceCopy[message.language].thinking}>
            <span className="assistant-thinking assistant-status-connecting" aria-hidden="true">{interfaceCopy[message.language].connecting}</span>
            <span className="assistant-thinking assistant-status-thinking" aria-hidden="true">{interfaceCopy[message.language].thinking}</span>
          </span> : null}
      {message.error && <p className="assistant-generation-error" role="alert">{message.error}</p>}
      {!message.streaming && !message.error && message.modelId && <AssistantMessageFooter {...message} language={message.language} />}
    </div>
  );
});

function UserBubble({ text, sentAt, attachments, language, isLatest }: {
  text: string;
  sentAt: number;
  attachments?: ChatAttachment[];
  language: Language;
  isLatest?: boolean;
}) {
  const { status, copyMessage } = useMessageCopy(text);
  const labels = copyLabels[language];

  return (
    <div className="user-message" data-latest={isLatest || undefined}>
      <div className="user-bubble">
        {attachments && attachments.length > 0 && <MessageAttachments attachments={attachments} language={language} />}
        {text && <div className="message-markdown"><Markdown remarkPlugins={markdownPlugins} rehypePlugins={mathRenderers} components={markdownComponents}>
          {normalizeDisplayMathDelimiters(text)}
        </Markdown></div>}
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

function MarkdownCodeBlock({ children }: ComponentProps<"pre">) {
  const codeElement = Children.toArray(children).find(isValidElement) as ReactElement<{
    className?: string;
    children?: ReactNode;
  }> | undefined;
  const code = codeElement ? String(codeElement.props.children ?? "") : "";
  const languageClass = codeElement?.props.className?.split(/\s+/).find((name) => name.startsWith("language-"));
  const language = languageClass?.slice("language-".length) || assistantCopy.en.code;
  const { status, copyMessage } = useMessageCopy(code);
  const labels = assistantCopy[document.documentElement.lang.startsWith("zh") ? "zh" : "en"];
  const tooltip = status === "copied" ? labels.codeCopied : status === "failed" ? labels.codeFailed : labels.codeCopy;

  return (
    <div className="markdown-codeblock">
      <div className="markdown-codeblock-header">
        <span className="markdown-codeblock-language"><Code2 size={14} aria-hidden="true" />{language}</span>
        <Button variant="icon" className="markdown-codeblock-copy" onClick={copyMessage}
          aria-label={labels.codeCopy} data-tooltip={tooltip}>
          {status === "copied" ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
        </Button>
      </div>
      <pre><code className={languageClass}>{code}</code></pre>
    </div>
  );
}

function AssistantMessageFooter({ text, modelName, effort, elapsedMs, completedAt, outputTokens, decodeMs, isStreamed, language }: Extract<Message, { role: "assistant" }> & { language: Language }) {
  const { status, copyMessage } = useMessageCopy(text);
  const labels = assistantCopy[language];
  const completedTime = completedAt === undefined ? "" : new Intl.DateTimeFormat(language === "zh" ? "zh-CN" : "en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(completedAt);
  const relativeTime = completedAt === undefined ? "" : formatRelativeTime(completedAt, language);
  const elapsedSeconds = elapsedMs === undefined ? 0 : elapsedMs / 1000;
  const speed = isStreamed === false ? null : responseSpeed({ text, outputTokens, decodeMs, elapsedMs });

  return (
    <div className="assistant-message-footer">
      <Button variant="icon" className="assistant-copy" onClick={copyMessage} aria-label={labels.copy}
        data-tooltip={status === "copied" ? labels.copied : status === "failed" ? labels.failed : labels.copy}>
        {status === "copied" ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
      </Button>
      <span className="assistant-message-meta">
        {(modelName || effort) && <span className="assistant-model-info">{modelName}{modelName && effort ? " " : ""}{effort}</span>}
        {elapsedMs !== undefined && <time className="assistant-stat assistant-duration" tabIndex={0}
          dateTime={completedAt === undefined ? undefined : new Date(completedAt).toISOString()}
          aria-label={labels.duration(`${elapsedSeconds.toFixed(1)}s`)}
          data-tooltip={completedTime ? labels.completedAt(completedTime, relativeTime) : undefined}>
          {elapsedSeconds.toFixed(1)}s
        </time>}
        {speed !== null && <span className="assistant-stat"
          data-tooltip={speed.estimated ? (language === "zh" ? "估算速度，缺失用量时按文本估算 token，缺失流式计时时使用总耗时" : "Estimated speed using text when token usage is missing and total duration when stream timing is missing") : undefined}>
          {speed.value} tok/s
        </span>}
      </span>
      <span className="assistant-copy-status" role="status">{status === "idle" ? "" : status === "copied" ? labels.copied : labels.failed}</span>
    </div>
  );
}

function formatRelativeTime(timestamp: number, language: Language): string {
  const secondsAgo = Math.max(0, Math.round((Date.now() - timestamp) / 1000));
  const formatter = new Intl.RelativeTimeFormat(language === "zh" ? "zh-CN" : "en-GB", { numeric: "auto" });
  if (secondsAgo < 60) return formatter.format(-secondsAgo, "second");
  const minutesAgo = Math.round(secondsAgo / 60);
  if (minutesAgo < 60) return formatter.format(-minutesAgo, "minute");
  const hoursAgo = Math.round(minutesAgo / 60);
  if (hoursAgo < 24) return formatter.format(-hoursAgo, "hour");
  return formatter.format(-Math.round(hoursAgo / 24), "day");
}
