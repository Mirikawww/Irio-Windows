import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { File, Plus, X } from "lucide-react";
import type { Language } from "./appearance";
import { interfaceCopy } from "./appearance";
import { attachmentCopy } from "./attachmentCopy";
import { Button } from "./components";
import "./ChatAttachments.css";
// File icons from Material Icon Theme 5.41.0. The Kotlin mark is from kotlinlang.org/docs/kotlin-brand-assets.html.
import audioIcon from "./assets/material-icons/audio.svg";
import cssIcon from "./assets/material-icons/css.svg";
import databaseIcon from "./assets/material-icons/database.svg";
import documentIcon from "./assets/material-icons/document.svg";
import gitIcon from "./assets/material-icons/git.svg";
import gradleIcon from "./assets/material-icons/gradle.svg";
import htmlIcon from "./assets/material-icons/html.svg";
import imageIcon from "./assets/material-icons/image.svg";
import javaIcon from "./assets/material-icons/java.svg";
import javascriptIcon from "./assets/material-icons/javascript.svg";
import jsonIcon from "./assets/material-icons/json.svg";
import kotlinIcon from "./assets/kotlin.svg";
import markdownIcon from "./assets/material-icons/markdown.svg";
import pdfIcon from "./assets/material-icons/pdf.svg";
import phpIcon from "./assets/material-icons/php.svg";
import powerpointIcon from "./assets/material-icons/powerpoint.svg";
import pythonIcon from "./assets/material-icons/python.svg";
import reactIcon from "./assets/material-icons/react.svg";
import rustIcon from "./assets/material-icons/rust.svg";
import svgIcon from "./assets/material-icons/svg.svg";
import tableIcon from "./assets/material-icons/table.svg";
import tomlIcon from "./assets/material-icons/toml.svg";
import typescriptIcon from "./assets/material-icons/typescript.svg";
import videoIcon from "./assets/material-icons/video.svg";
import wordIcon from "./assets/material-icons/word.svg";
import xmlIcon from "./assets/material-icons/xml.svg";
import yamlIcon from "./assets/material-icons/yaml.svg";
import zipIcon from "./assets/material-icons/zip.svg";

export type ChatAttachment = { id: number; file: File };

const gitFileNames = new Set([".gitignore", ".gitattributes", ".gitmodules", ".gitkeep", ".gitconfig"]);
const gradleFileNames = new Set(["gradlew", "gradlew.bat", "gradle.properties", "gradle-wrapper.properties", "gradle-wrapper.jar"]);

const fileIcons: Record<string, string> = {
  avi: videoIcon,
  avif: imageIcon,
  bmp: imageIcon,
  bz2: zipIcon,
  cjs: javascriptIcon,
  css: cssIcon,
  csv: tableIcon,
  db: databaseIcon,
  doc: wordIcon,
  docm: wordIcon,
  docx: wordIcon,
  dot: wordIcon,
  dotx: wordIcon,
  flac: audioIcon,
  gradle: gradleIcon,
  gif: imageIcon,
  gz: zipIcon,
  htm: htmlIcon,
  html: htmlIcon,
  jpg: imageIcon,
  jar: javaIcon,
  java: javaIcon,
  jpeg: imageIcon,
  json: jsonIcon,
  js: javascriptIcon,
  jsx: reactIcon,
  kt: kotlinIcon,
  kts: kotlinIcon,
  log: documentIcon,
  md: markdownIcon,
  markdown: markdownIcon,
  m4a: audioIcon,
  mkv: videoIcon,
  mjs: javascriptIcon,
  mov: videoIcon,
  mp3: audioIcon,
  mp4: videoIcon,
  ogg: audioIcon,
  odt: wordIcon,
  ods: tableIcon,
  odp: powerpointIcon,
  pdf: pdfIcon,
  php: phpIcon,
  png: imageIcon,
  ppt: powerpointIcon,
  pptm: powerpointIcon,
  pptx: powerpointIcon,
  py: pythonIcon,
  rar: zipIcon,
  rs: rustIcon,
  rtf: wordIcon,
  sqlite: databaseIcon,
  sqlite3: databaseIcon,
  svg: svgIcon,
  tar: zipIcon,
  tgz: zipIcon,
  toml: tomlIcon,
  ts: typescriptIcon,
  tsx: reactIcon,
  txt: documentIcon,
  wav: audioIcon,
  webm: videoIcon,
  webp: imageIcon,
  xls: tableIcon,
  xlsm: tableIcon,
  xlsx: tableIcon,
  xml: xmlIcon,
  yaml: yamlIcon,
  yml: yamlIcon,
  zip: zipIcon,
  '7z': zipIcon,
};

export function ComposerAddMenu({ language, atLimit, checking, onFilesSelected }: {
  language: Language;
  atLimit: boolean;
  checking: boolean;
  onFilesSelected: (files: File[]) => void;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const add = interfaceCopy[language].add;
  const upload = attachmentCopy[language].upload;

  function openPicker() {
    menu.current?.hidePopover();
    trigger.current?.focus();
    picker.current?.click();
  }

  useEffect(() => {
    function handleUploadShortcut(event: globalThis.KeyboardEvent) {
      if (
        event.defaultPrevented || event.isComposing || !event.ctrlKey ||
        event.altKey || event.metaKey || event.shiftKey || event.key.toLowerCase() !== "u" ||
        atLimit || checking
      ) return;

      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) openPicker();
    }

    window.addEventListener("keydown", handleUploadShortcut, true);
    return () => window.removeEventListener("keydown", handleUploadShortcut, true);
  }, [atLimit, checking]);

  return (
    <>
      <Button ref={trigger} variant="icon" className="composer-add" aria-label={add}
        data-tooltip={add} popoverTarget="composer-add-menu" disabled={checking}>
        <Plus size={18} aria-hidden="true" />
      </Button>
      <div ref={menu} id="composer-add-menu" className="composer-add-menu" popover="auto" role="group" aria-label={add}>
        <Button className="composer-add-item" autoFocus={!atLimit && !checking} disabled={atLimit || checking}
          aria-keyshortcuts="Control+U" onClick={openPicker}>
          <span>{upload}</span>
          <span className="composer-add-shortcut" aria-hidden="true">
            <kbd>Ctrl</kbd>
            <kbd>U</kbd>
          </span>
        </Button>
      </div>
      <input ref={picker} type="file" multiple hidden onChange={(event) => {
        const files = Array.from(event.currentTarget.files ?? []);
        event.currentTarget.value = "";
        if (files.length) onFilesSelected(files);
      }} />
    </>
  );
}

export function DraftAttachments({ attachments, language, checking, onRemove }: {
  attachments: ChatAttachment[];
  language: Language;
  checking: boolean;
  onRemove: (id: number) => void;
}) {
  const copy = attachmentCopy[language];
  const tray = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLUListElement>(null);

  useLayoutEffect(() => {
    const panel = tray.current;
    const list = content.current;
    if (!panel || !list) return;
    // Observe the natural height, not the animated wrapper, to avoid a resize loop.
    let height = list.getBoundingClientRect().height;
    let motion: Animation | undefined;
    const observer = new ResizeObserver(() => {
      const next = list.getBoundingClientRect().height;
      if (next === height) return;
      const from = motion?.playState === "running" ? panel.getBoundingClientRect().height : height;
      height = next;
      motion?.cancel();
      if (!panel.closest('[data-motion="full"]') || Math.abs(next - from) < 1) return;
      motion = panel.animate([{ height: from + "px" }, { height: next + "px" }], {
        duration: next > from ? 260 : 200, easing: "cubic-bezier(0.22, 0.78, 0.18, 1)",
      });
    });
    observer.observe(list, { box: "border-box" });
    return () => {
      observer.disconnect();
      motion?.cancel();
    };
  }, []);

  return (
    <div className="draft-attachment-tray" ref={tray}>
      <ul ref={content} className="chat-attachments draft-attachments" aria-label={copy.attachments}>
        {attachments.map(({ id, file }) => isImage(file)
          ? <DraftImage key={id} id={id} file={file} language={language} checking={checking} onRemove={onRemove} />
          : (
          <li key={id} className="chat-attachment">
            <AttachmentFileIcon file={file} />
            <span className="chat-attachment-name" data-tooltip={file.name}>{file.name}</span>
            <Button variant="icon" className="draft-attachment-remove" aria-label={`${copy.remove} ${file.name}`}
              data-tooltip={copy.remove} disabled={checking} onClick={() => onRemove(id)}>
              <X size={14} aria-hidden="true" />
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function MessageAttachments({ attachments, language }: { attachments: ChatAttachment[]; language: Language }) {
  return (
    <ul className="chat-attachments" aria-label={attachmentCopy[language].attachments}>
      {attachments.map(({ id, file }) => isImage(file)
        ? <MessageImage key={id} file={file} />
        : <AttachmentLink key={id} file={file} />)}
    </ul>
  );
}

function DraftImage({ id, file, language, checking, onRemove }: {
  id: number;
  file: File;
  language: Language;
  checking: boolean;
  onRemove: (id: number) => void;
}) {
  const src = useObjectUrl(file);
  const label = attachmentCopy[language].remove;

  return (
    <li className="draft-image-attachment">
      <img src={src} alt={file.name} />
      <Button variant="icon" className="draft-attachment-remove" aria-label={`${label} ${file.name}`}
        data-tooltip={label} disabled={checking} onClick={() => onRemove(id)}>
        <X size={14} aria-hidden="true" />
      </Button>
    </li>
  );
}

function MessageImage({ file }: { file: File }) {
  const src = useObjectUrl(file);
  return <li className="message-image-attachment"><img src={src} alt={file.name} /></li>;
}

function AttachmentLink({ file }: { file: File }) {
  const url = useObjectUrl(file);

  return (
    <li className="chat-attachment">
      <AttachmentFileIcon file={file} />
      <a className="chat-attachment-name" href={url} download={file.name} data-tooltip={file.name}>{file.name}</a>
    </li>
  );
}

function AttachmentFileIcon({ file }: { file: File }) {
  const name = file.name.toLowerCase();
  const dot = name.lastIndexOf(".");
  const extension = dot > 0 ? name.slice(dot + 1) : "";
  let icon = Object.prototype.hasOwnProperty.call(fileIcons, extension) ? fileIcons[extension] : undefined;
  if (gradleFileNames.has(name) || name.endsWith(".gradle.kts")) {
    icon = gradleIcon;
  } else if (gitFileNames.has(name)) {
    icon = gitIcon;
  }
  return icon
    ? <img className="chat-attachment-icon" src={icon} alt="" aria-hidden="true" />
    : <File className="chat-attachment-icon chat-attachment-icon-fallback" size={16} aria-hidden="true" />;
}

function useObjectUrl(file: File) {
  const [url, setUrl] = useState<string>();

  useEffect(() => {
    const objectUrl = URL.createObjectURL(file);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [file]);

  return url;
}

function isImage(file: File) {
  return file.type.startsWith("image/");
}
