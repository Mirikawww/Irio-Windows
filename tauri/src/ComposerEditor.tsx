import {
  MDXEditor, codeBlockPlugin, codeMirrorPlugin, headingsPlugin, linkPlugin,
  listsPlugin, markdownShortcutPlugin, quotePlugin, thematicBreakPlugin,
} from "@mdxeditor/editor";
import type { MDXEditorMethods } from "@mdxeditor/editor";
import type { Ref } from "react";
import "@mdxeditor/editor/style.css";
import { hardBreakRulePlugin } from "./hardBreakRulePlugin";

const plugins = [
  headingsPlugin(),
  listsPlugin(),
  quotePlugin(),
  linkPlugin(),
  thematicBreakPlugin(),
  codeBlockPlugin(),
  codeMirrorPlugin({ codeBlockLanguages: { "": "纯文本", js: "JavaScript", ts: "TypeScript", python: "Python" } }),
  markdownShortcutPlugin(),
  hardBreakRulePlugin(),
];

type ComposerEditorProps = {
  editorRef: Ref<MDXEditorMethods>;
  markdown: string;
  onChange: (markdown: string) => void;
};

export function ComposerEditor({ editorRef, markdown, onChange }: ComposerEditorProps) {
  return (
    <MDXEditor
      ref={editorRef}
      className="composer-editor"
      contentEditableClassName="composer-editable"
      markdown={markdown}
      onChange={onChange}
      placeholder="输入消息…"
      translation={(key, fallback) => key === "contentArea.editableMarkdown" ? "消息内容" : fallback}
      plugins={plugins}
      suppressHtmlProcessing
    />
  );
}
