import Markdown from "react-markdown";

export type Message = {
  role: "user" | "assistant";
  text: string;
};

export function ChatMessage({ role, text }: Message) {
  const layoutClass = role === "user" ? "user-bubble" : "assistant-reply";
  return (
    <div className={`message-markdown ${layoutClass}`}>
      <Markdown>{text}</Markdown>
    </div>
  );
}
