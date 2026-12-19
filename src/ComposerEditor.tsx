import {
  MDXEditor, codeBlockPlugin, codeMirrorPlugin, defaultSvgIcons, headingsPlugin, linkPlugin,
  listsPlugin, markdownShortcutPlugin, quotePlugin, thematicBreakPlugin,
} from "@mdxeditor/editor";
import type { MDXEditorMethods } from "@mdxeditor/editor";
import type { Ref } from "react";
import { ChevronDown, Trash2 } from "lucide-react";
import "@mdxeditor/editor/style.css";
import { hardBreakRulePlugin } from "./hardBreakRulePlugin";
import { composerMathPlugin } from "./composerMathPlugin";
import { composerTextHandler } from "./composerMath";
import { interfaceCopy } from "./appearance";
import type { Language } from "./appearance";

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
  composerMathPlugin(),
];

type ComposerEditorProps = {
  editorRef: Ref<MDXEditorMethods>;
  markdown: string;
  onChange: (markdown: string) => void;
  language: Language;
};

export function ComposerEditor({ editorRef, markdown, onChange, language }: ComposerEditorProps) {
  const copy = interfaceCopy[language];
  return (
    <MDXEditor
      ref={editorRef}
      className="composer-editor"
      contentEditableClassName="composer-editable"
      markdown={markdown}
      onChange={onChange}
      toMarkdownOptions={{ handlers: { text: composerTextHandler } }}
      placeholder={copy.placeholder}
      translation={(key, fallback) => key === "contentArea.editableMarkdown" ? copy.input : fallback}
      plugins={plugins}
      iconComponentFor={(name) => {
        if (name === "arrow_drop_down") return <ChevronDown size={24} aria-hidden="true" />;
        if (name === "delete_small") return <Trash2 size={24} aria-hidden="true" />;
        return defaultSvgIcons[name];
      }}
      suppressHtmlProcessing
    />
  );
}
