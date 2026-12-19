import type { Conversation } from "./conversations";
import type { Message } from "./ChatMessage";

export type GenerationEvent = {
  conversationId: string;
  requestId: string;
  kind: "connected" | "delta" | "done" | "stopped" | "error" | "usage";
  delta?: string;
  error?: string;
  outputTokens?: number;
  decodeMs?: number;
  isStreamed?: boolean;
};

export function appendAssistantDelta(conversation: Conversation, requestId: string, delta: string): Conversation {
  const index = conversation.messages.findIndex((message) => message.role === "assistant" && message.requestId === requestId);
  if (index < 0) return conversation;
  const current = conversation.messages[index];
  if (current.role !== "assistant" || !current.streaming) return conversation;
  const messages = conversation.messages.slice();
  messages[index] = { ...current, text: current.text + delta };
  return { ...conversation, messages };
}

export function applyGenerationEvent(conversation: Conversation, activeRequestId: string, event: GenerationEvent): Conversation {
  if (event.kind === "usage") return conversation;
  if (event.conversationId !== conversation.id || event.requestId !== activeRequestId) return conversation;
  const index = conversation.messages.findIndex((message) =>
    message.role === "assistant" && message.requestId === activeRequestId,
  );
  if (index < 0) return conversation;
  const current = conversation.messages[index];
  if (current.role !== "assistant") return conversation;
  if (event.kind === "stopped") {
    if (!current.streaming) return conversation;
    return { ...conversation, messages: conversation.messages.filter((_, messageIndex) => messageIndex !== index) };
  }
  if (event.kind === "connected") {
    if (!current.streaming) return conversation;
    const messages = conversation.messages.slice();
    messages[index] = { ...current, connecting: false };
    return { ...conversation, messages };
  }
  if (event.kind === "delta" && !current.streaming) return conversation;
  const next: Message = event.kind === "delta"
      ? { ...current, connecting: false, text: current.text + (event.delta ?? "") }
      : event.kind === "error"
        ? { ...current, connecting: false, streaming: false, error: event.error ?? "Model request failed" }
      : { ...current, connecting: false, streaming: false };
  const messages = conversation.messages.slice();
  messages[index] = next;
  return { ...conversation, messages };
}
