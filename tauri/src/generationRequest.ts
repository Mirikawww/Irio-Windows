import type { Message } from "./ChatMessage";

export type RequestMessage = {
  role: "user" | "assistant";
  text: string;
  attachments?: { name: string; mime: string; data: string }[];
};
const encoded = new WeakMap<File, Promise<{ name: string; mime: string; data: string }>>();
function encode(file: File) {
  let promise = encoded.get(file);
  if (!promise) {
    promise = new Promise<{ name: string; mime: string; data: string }>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const result = String(reader.result);
        const split = result.indexOf(",");
        if (split < 0) return reject(new Error("Could not read attachment"));
        resolve({ name: file.name, mime: file.type || "application/octet-stream", data: result.slice(split + 1) });
      };
      reader.onerror = () => reject(new Error("Could not read attachment"));
      reader.readAsDataURL(file);
    });
    encoded.set(file, promise);
    promise.catch(() => encoded.delete(file));
  }
  return promise;
}
export async function prepareGenerationMessages(messages: Message[]): Promise<RequestMessage[]> {
  return Promise.all(messages.filter((message) => message.role === "user" || message.text && !message.error).map(async (message) => {
    const result: RequestMessage = { role: message.role, text: message.text };
    if (message.role === "user" && message.attachments?.length) {
      result.attachments = await Promise.all(message.attachments.map(({ file }) => encode(file)));
    }
    return result;
  }));
}
