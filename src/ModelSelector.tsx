import { useId, useLayoutEffect, useRef, useState } from "react";
import { Check, ChevronDown, X } from "lucide-react";
import { ModelIcon } from "@lobehub/icons";
import type { Language } from "./appearance";
import type { ComposerModel } from "./providerStore";
import { modelSelectorLabels, type ModelSelection } from "./modelSelection";
import { EffortSlider } from "./components/EffortSlider";
import "./ModelSelector.css";

type Props = { language: Language; selection: ModelSelection; onConfigure: () => void };

export function ModelOptionContent({ model, selected }: { model: Pick<ComposerModel, "name" | "modelId">; selected: boolean }) {
  return <>
    <ModelIcon model={model.modelId} type="color" size={16} />
    <span className="model-name">{model.name}</span>
    {selected && <Check size={15} aria-hidden="true" />}
  </>;
}

export function ModelSelector({ language, selection, onConfigure }: Props) {
  const { models, selected, effort, choose, status } = selection;
  const copy = modelSelectorLabels[language];
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const terms = query.trim().toLowerCase().split(/\s+/);
  const results = query.trim() ? models.filter((model) => {
    const text = `${model.name} ${model.modelId} ${model.provider} ${model.keyName}`.toLowerCase();
    return terms.every((term) => text.includes(term));
  }) : models;
  const active = Math.min(cursor, results.length - 1);
  type KeyGroup = { index: number; name: string; start: number; items: ComposerModel[] };
  const providers: { id: string; name: string; keys: KeyGroup[] }[] = [];
  if (open) results.forEach((model, index) => {
    let provider = providers[providers.length - 1];
    if (provider?.id !== model.providerId) {
      provider = { id: model.providerId, name: model.provider, keys: [] };
      providers.push(provider);
    }
    let key = provider.keys[provider.keys.length - 1];
    if (key?.index !== model.keyIndex) {
      const name = model.keyName || (language === "zh" ? "默认密钥" : "Default key");
      key = { index: model.keyIndex, name, start: index, items: [] };
      provider.keys.push(key);
    }
    key.items.push(model);
  });

  function fitPanel() {
    if (!trigger.current || !panel.current) return;
    const bounds = trigger.current.getBoundingClientRect();
    const titlebar = document.querySelector(".window-titlebar")?.getBoundingClientRect().bottom ?? 0;
    const above = bounds.top - titlebar - 14;
    const below = window.innerHeight - bounds.bottom - 14;
    const flip = above < 200 && below > above;
    panel.current.toggleAttribute("data-below", flip);
    panel.current.style.maxHeight = Math.min(404, flip ? below : above) + "px";
  }

  useLayoutEffect(() => {
    if (!open) return;
    search.current?.focus({ preventScroll: true });
    window.addEventListener("resize", fitPanel);
    return () => window.removeEventListener("resize", fitPanel);
  }, [open]);
  useLayoutEffect(() => {
    if (open && active >= 0) document.getElementById(`${id}-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [open, active, query, id]);

  function select(model: ComposerModel) {
    choose(model, effort);
    panel.current?.hidePopover();
    trigger.current?.focus();
  }
  function filter(text: string) {
    setQuery(text);
    setCursor(0);
  }

  return (
    <>
      <button ref={trigger} type="button" className="model-trigger" popoverTarget={id}
        aria-haspopup="dialog" aria-expanded={open} aria-controls={id}>
        {selected && <span className="model-trigger-logo" aria-hidden="true"><ModelIcon model={selected.modelId} type="color" size={16} /></span>}
        <span className="model-name">{selected?.name ?? copy.choose}</span>
        {selected && <span className="model-effort">{effort}</span>}
        <ChevronDown size={13} aria-hidden="true" />
      </button>
      <div ref={panel} id={id} popover="auto" role="dialog" aria-label={copy.choose} className="model-panel"
        onBeforeToggle={(event) => { if (event.newState === "open") fitPanel(); }}
        onToggle={(event) => {
          const expanded = event.newState === "open";
          setOpen(expanded);
          if (expanded) {
            setQuery("");
            setCursor(selected ? models.indexOf(selected) : 0);
          }
        }}>
        <div className="model-search">
          <input ref={search} role="combobox" autoComplete="off" spellCheck={false} aria-label={copy.search}
            placeholder={copy.search} aria-expanded={open} aria-controls={`${id}-models`}
            aria-activedescendant={active >= 0 ? `${id}-${active}` : undefined}
            value={query} onChange={(event) => filter(event.target.value)}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
              if (event.key === "Enter") {
                event.preventDefault();
                if (results[active]) select(results[active]);
              } else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
                event.preventDefault();
                if (results.length) setCursor((active + (event.key === "ArrowDown" ? 1 : -1) + results.length) % results.length);
              }
            }} />
          {query && <button type="button" className="icon-button" aria-label={copy.clear}
            onClick={() => { filter(""); search.current?.focus(); }}><X size={14} /></button>}
        </div>
        <div className="model-results" id={`${id}-models`} role="listbox" aria-label={copy.choose}>
          {providers.map((provider) => (
            <div key={provider.id} className="model-provider-group" role="presentation">
              <div className="model-group-title" aria-hidden="true">{provider.name}</div>
              {provider.keys.map((group) => (
                <div role="group" key={group.index} aria-label={provider.name + " / " + group.name}>
                  <div className="model-group-title model-key-title" aria-hidden="true">{group.name}</div>
                  {group.items.map((model, index) => (
                    <button type="button" role="option" tabIndex={-1} key={model.modelId}
                      id={id + "-" + (group.start + index)} aria-selected={model === selected}
                      data-active={group.start + index === active || undefined} onClick={() => select(model)}>
                      <ModelOptionContent model={model} selected={model === selected} />
                    </button>
                  ))}
                </div>
              ))}
            </div>
          ))}
        </div>
        {!results.length && <div className="model-empty">
          <span role="status">{status !== "ready" ? copy[status] : models.length ? copy.noResults : copy.empty}</span>
          {!models.length && status !== "loading" && <button type="button" className="personal-button" onClick={() => {
            panel.current?.hidePopover();
            onConfigure();
          }}>{copy.configure}</button>}
        </div>}
        {selected && <EffortSlider label={copy.effort} value={effort} onChange={(level) => choose(selected, level)} />}
      </div>
    </>
  );
}
