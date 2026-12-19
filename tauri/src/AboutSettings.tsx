import { invoke, isTauri } from "@tauri-apps/api/core";
import { ChevronRight, ExternalLink } from "lucide-react";
import { useId, useState } from "react";
import { productName, version as bundleVersion } from "../src-tauri/tauri.conf.json";
import appIcon from "../src-tauri/icons/128x128.png";
import type { Language } from "./appearance";
import { Button, SettingsCard, SettingsRow } from "./components";
import { AboutResourceLogo } from "./components/AboutResourceLogo";
import apache from "./licenses/apache-2.0.txt?raw";
import lexical from "./licenses/lexical.txt?raw";
import lucide from "./licenses/lucide.txt?raw";
import materialIcons from "./licenses/material-icon-theme.txt?raw";
import mdxeditor from "./licenses/mdxeditor.txt?raw";
import react from "./licenses/react.txt?raw";
import reactMarkdown from "./licenses/react-markdown.txt?raw";
import rust from "./licenses/rust-mit.txt?raw";
import tauri from "./licenses/tauri-mit.txt?raw";
import "./AboutSettings.css";

export const aboutSettingsTitle = { zh: "关于", en: "About" };
export const creditsSettingsTitle = { zh: "鸣谢", en: "Acknowledgments" };

const labels = {
  zh: { viewCredits: "查看", license: "许可证", author: "作者", text: "许可证全文", openFailed: "无法打开链接，请重试。" },
  en: { viewCredits: "View", license: "License", author: "Author", text: "Full license text", openFailed: "Could not open the link. Try again." },
};

const resourceUrls = {
  changeNotes: "https://irio.relithy.space/releases",
  repository: "https://github.com/Mirikawww/Irio-for-Windows",
} as const;

type Resource = keyof typeof resourceUrls;
type License = { name: string; text: string };
const mit = (text: string): License => ({ name: "MIT", text });
const apacheLicense = { name: "Apache-2.0", text: apache };
const credits = [
  { name: "Tauri", author: "Tauri Apps Contributors", licenses: [mit(tauri), apacheLicense] },
  { name: "Rust", author: "The Rust Project Developers", licenses: [mit(rust), apacheLicense] },
  { name: "React / React DOM", author: "Meta Platforms, Inc. and affiliates", licenses: [mit(react)] },
  { name: "Lexical", author: "Meta Platforms, Inc. and affiliates", licenses: [mit(lexical)] },
  { name: "MDXEditor", author: "Petyo Ivanov", licenses: [mit(mdxeditor)] },
  { name: "react-markdown", author: "Espen Hovlandsdal", licenses: [mit(reactMarkdown)] },
  { name: "Lucide", author: "Eric Fennis · Lucide Icons and Contributors", licenses: [{ name: "ISC", text: lucide }] },
  { name: "Material Icon Theme", author: "Material Extensions contributors", licenses: [mit(materialIcons)] },
];

export function AboutSettings({ language, version = bundleVersion, onOpenCredits, onOpenWhatsNew }: {
  language: Language;
  version?: string;
  onOpenCredits: () => void;
  onOpenWhatsNew?: () => void;
}) {
  const copy = labels[language];
  const [openFailed, setOpenFailed] = useState(false);
  const desktop = isTauri();
  const resources: { resource: Resource; label: string }[] = [
    { resource: "repository", label: "GitHub" },
    { resource: "changeNotes", label: "Change Notes" },
  ];

  async function openResource(resource: Resource) {
    setOpenFailed(false);
    try {
      await invoke("open_about_resource", { resource });
    } catch {
      setOpenFailed(true);
    }
  }

  return (
    <div className="personal-settings about-settings">
      <SettingsCard className="about-product">
        <div className="about-identity">
          <img src={appIcon} alt="" width={64} height={64} />
          <div className="about-product-details">
            <h2 className="about-product-name">{productName}</h2>
            <span className="about-version">{version}</span>
          </div>
        </div>
        <div className="about-resources">
          {resources.map(({ resource, label }) => (
            <a key={resource} className="personal-button about-resource" href={resourceUrls[resource]}
              data-tooltip={resourceUrls[resource]}
              target="_blank" rel="noopener noreferrer" onClick={(event) => {
                if (!desktop) return;
                event.preventDefault();
                void openResource(resource);
              }}>
              <AboutResourceLogo resource={resource} />{label}<ExternalLink size={14} aria-hidden="true" />
            </a>
          ))}
        </div>
        {openFailed && <p className="personal-hint" role="status">{copy.openFailed}</p>}
      </SettingsCard>
      <SettingsCard>
        {onOpenWhatsNew && <SettingsRow label={<span className="personal-field-label">{language === "zh" ? "更新内容" : "What's New"}</span>}>
          <Button onClick={onOpenWhatsNew}>{copy.viewCredits}</Button>
        </SettingsRow>}
        <SettingsRow label={<span id="about-credits-label" className="personal-field-label">{creditsSettingsTitle[language]}</span>}>
          <Button aria-labelledby="about-credits-view about-credits-label" onClick={onOpenCredits}>
            <span id="about-credits-view">{copy.viewCredits}</span>
          </Button>
        </SettingsRow>
      </SettingsCard>
    </div>
  );
}

export function CreditsSettings({ language }: { language: Language }) {
  const copy = labels[language];
  return (
    <div className="personal-settings credits-settings">
      <SettingsCard>
        {credits.map((credit) => (
          <CreditRow key={credit.name} credit={credit} copy={copy} />
        ))}
      </SettingsCard>
    </div>
  );
}

function CreditRow({ credit: { name, author, licenses }, copy }: {
  credit: (typeof credits)[number];
  copy: (typeof labels)[Language];
}) {
  const licenseId = useId();
  const [expanded, setExpanded] = useState(false);

  return (
    <section className="personal-row credits-row">
      <div className="credits-info">
        <h2>{name}</h2>
        <dl>
          <div><dt>{copy.author}</dt><dd>{author}</dd></div>
          <div><dt>{copy.license}</dt><dd>{licenses.map(({ name }) => name).join(" / ")}</dd></div>
        </dl>
      </div>
      <Button className="credits-license-toggle"
        aria-expanded={expanded} aria-controls={licenseId} onClick={() => setExpanded(!expanded)}>
        {copy.text}<ChevronRight size={14} aria-hidden="true" />
      </Button>
      <div id={licenseId} className="credits-license-content" inert={!expanded}>
        <div className="credits-license-body">
          {licenses.map(({ name, text }) => (
            <div className="credits-license" key={name}>
              <h3>{name}</h3>
              <pre>{text.trim()}</pre>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
