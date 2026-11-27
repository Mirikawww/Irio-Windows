import Markdown from "react-markdown";

export type Message = { text: string } & (
  | { role: "user"; sentAt: number }
  | { role: "assistant" }
);

const sendTimeFormat = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
});

export function ChatMessage(message: Message) {
  if (message.role === "user") return <UserBubble {...message} />;
  return (
    <div className="message-markdown assistant-reply">
      <Markdown>{message.text}</Markdown>
    </div>
  );
}

function UserBubble({ text, sentAt }: { text: string; sentAt: number }) {
  return (
    <div className="user-message">
      <div className="message-markdown user-bubble">
        <Markdown>{text}</Markdown>
      </div>
      <div className="user-message-meta">
        <time dateTime={new Date(sentAt).toISOString()}>{sendTimeFormat.format(sentAt)}</time>
      </div>
    </div>
  );
}
