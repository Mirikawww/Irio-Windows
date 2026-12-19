import { fromMarkdown } from "mdast-util-from-markdown";
import type { Message } from "./ChatMessage";

export type Conversation = { id: string; messages: Message[]; title: string };

export function newConversation(): Conversation {
  return { id: crypto.randomUUID(), messages: [], title: "" };
}

type TitleNode = { type: string; value?: string; alt?: string | null; children?: TitleNode[] };

function titleText(node: TitleNode): string {
  if (node.type === "break") return " ";
  return node.value ?? node.alt ?? node.children?.map(titleText).join(["root", "list", "listItem", "blockquote"].includes(node.type) ? " " : "") ?? "";
}

export function appendMessage(chat: Conversation, message: Message): Conversation {
  const messages = [...chat.messages, message];
  if (chat.messages.length) return { ...chat, messages };
  const text = titleText(fromMarkdown(message.text)).replace(/\s+/g, " ").trim();
  const fileName = message.role === "user" ? message.attachments?.[0]?.file.name : undefined;
  return { ...chat, messages, title: text || fileName || message.text };
}

let database: Promise<IDBDatabase> | undefined;

function openDatabase() {
  if (!database) {
    database = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("irio.conversations", 1);
      request.onupgradeneeded = () => request.result.createObjectStore("chats", { keyPath: "id" });
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    }).catch((error) => {
      database = undefined;
      throw error;
    });
  }
  return database;
}

export async function loadConversations(): Promise<Conversation[]> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const request = db.transaction("chats").objectStore("chats").getAll();
    request.onsuccess = () => {
      const rows: (Conversation & { updatedAt: number })[] = request.result;
      resolve(rows.sort((a, b) => b.updatedAt - a.updatedAt).map(interruptedReply));
    };
    request.onerror = () => reject(request.error);
  });
}

const writes = new Map<string, Promise<void>>();

export function saveConversation(chat: Conversation): Promise<void> {
  const previous = writes.get(chat.id) ?? Promise.resolve();
  const current = previous.catch(() => {}).then(() => writeConversation(chat));
  writes.set(chat.id, current);
  void current.finally(() => { if (writes.get(chat.id) === current) writes.delete(chat.id); }).catch(() => {});
  return current;
}

async function writeConversation(chat: Conversation) {
  if (!chat.messages.length) return;
  const db = await openDatabase();
  return new Promise<void>((resolve, reject) => {
    const transaction = db.transaction("chats", "readwrite");
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error);
    transaction.objectStore("chats").put({ ...chat, updatedAt: Date.now() });
  });
}
function interruptedReply(conversation: Conversation): Conversation {
  return { ...conversation, messages: conversation.messages.map((message) =>
    message.role === "assistant" && message.streaming ? { ...message, streaming: false } : message) };
}
