import { useEffect, useLayoutEffect, useRef, useState, useId } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { X } from 'lucide-react';
import { Button } from './components';
import { activityUrl, tourCommand, tourUrl } from './cloudTour';
import type { Language } from './appearance';
import type { ReleaseRecord } from './whatsNew';
import './TourWelcome.css';

type Props = {
  release: ReleaseRecord; previousVersion?: string; updated: boolean;
  language: Language; dark: boolean; reducedMotion: boolean; onDismiss: () => void;
};

export function WhatsNewDialog({release, previousVersion, language, dark, reducedMotion, onDismiss}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [state, setState] = useState<'welcome'|'loading'|'ready'|'error'>('welcome');
  const [attempt, setAttempt] = useState(0);
  const [total, setTotal] = useState<number>();
  const id = useId();
  const zh = language === 'zh';
  const remote = state === 'ready';
  const welcome = state === 'welcome';
  const closing = useRef(false);
  const src = `${tourUrl(release.version)}#lang=${language}&theme=${dark?'dark':'light'}&motion=${reducedMotion?'reduced':'full'}`;

  useLayoutEffect(() => {
    const el = dialog.current!;
    const previous = document.activeElement;
    el.showModal();
    return () => {
      el.close();
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({preventScroll:true});
    };
  }, []);
  useLayoutEffect(() => {
    if (remote) frame.current?.focus();
    else heading.current?.focus({preventScroll:true});
  }, [state, attempt]);

  async function dismiss() {
    if (closing.current) return;
    closing.current = true;
    const el = dialog.current!;
    if (!reducedMotion) {
      const style = getComputedStyle(el);
      el.dataset.closing = 'true';
      await el.animate([{opacity:style.opacity,transform:style.transform},{opacity:0,transform:'scale(.98)'}],
        {duration:120,easing:'ease-in',fill:'forwards'}).finished.catch(()=>{});
    }
    onDismiss();
  }
  function next() {
    if (state === 'error') setAttempt(n=>n+1);
    if (!remote) setState('loading');
  }
  function back() {
    setState('welcome');
    setAttempt(n=>n+1);
  }
  useEffect(() => {
    if (state !== 'loading') return;
    const timer = window.setTimeout(()=>setState('error'),15000);
    return ()=>window.clearTimeout(timer);
  }, [state,attempt]);

  // Sandboxed documents have opaque origins. Only accept this frame and exact release.
  useLayoutEffect(() => {
    const child = frame.current?.contentWindow;
    if (!child) return;
    function receive(event: MessageEvent) {
      if (event.source !== child || event.origin !== 'null' || closing.current) return;
      const command = tourCommand(event.data,release.version);
      if (command === 'ready') {
        const count = event.data.count;
        if (Number.isInteger(count) && count >= 2 && count <= 64) setTotal(count);
        if (state === 'loading') {
          child?.postMessage('start','*');
          setState('ready');
        }
      }
      if (!remote) return;
      if (command === 'close') void dismiss();
      if (command === 'back') back();
      if (command === 'activity' && navigator.userActivation.isActive && activityUrl(event.data.url)) {
        void invoke('open_release_activity_item',{url:event.data.url}).catch(()=>child?.postMessage('activity-error','*'));
      }
    }
    window.addEventListener('message',receive);
    if (state === 'loading') child.postMessage('start','*');
    return ()=>window.removeEventListener('message',receive);
  }, [state, src, attempt, onDismiss]);

  return <dialog ref={dialog} className="whats-new-dialog" data-theme={dark?'dark':'light'} style={{colorScheme:dark?'dark':'light'}}
    aria-label={remote?(zh?'更新内容':"What's new"):undefined} aria-labelledby={remote?undefined:id}
    onCancel={e=>{e.preventDefault();void dismiss()}} onKeyDown={e=>{
      if(remote || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if(e.key==='ArrowRight') next();
      if(e.key==='ArrowLeft' && !welcome) back();
    }}>
    {state !== 'error' && <iframe ref={frame} key={attempt} className="cloud-tour" title={zh?'更新内容':"What's new"}
      sandbox="allow-scripts" referrerPolicy="no-referrer" src={src} hidden={!remote}
      onLoad={()=>{if(state==='loading') frame.current?.contentWindow?.postMessage('start','*')}}/>}
    {!remote && <>
      <Button variant="icon" className="whats-new-close" aria-label={zh?'关闭':'Close'} onClick={()=>void dismiss()}><X size={18}/></Button>
      <div className="whats-new-body">
        <section className="whats-new-page" data-page={welcome?'updated':'cloud'}>
          <h2 id={id} ref={heading} tabIndex={-1}>{welcome?<>
            <span className="whats-new-product-name">Irio for Windows</span>
            <span className="whats-new-update-status">{zh?'更新完成':'Update complete'}</span>
          </>:zh?'更新内容':"What's new"}</h2>
          {welcome?<div className="whats-new-versions" dir="ltr" data-transition={previousVersion&&!reducedMotion?'upgrade':undefined}>
            {previousVersion && <span className="whats-new-previous"><span className="whats-new-version-label">{zh?'升级前':'Previous'} </span>{previousVersion}</span>}
            <strong><span className="whats-new-version-label">{zh?'当前版本':'Current'} </span>{release.version}</strong>
          </div>:<div role="status" className="whats-new-stats-fetch-state">{state==='error'?(zh?'暂时无法读取更新内容':'Update details are temporarily unavailable'):(zh?'正在获取更新内容':'Fetching update details')}</div>}
        </section>
      </div>
      <footer className="whats-new-footer">
        <div>{!welcome && <Button onClick={back}>{zh?'上一步':'Back'}</Button>}</div>
        <div className="whats-new-progress" aria-hidden="true">{total && Array.from({length:total},(_,i)=><span key={i} data-current={i===0||undefined} data-active={i===0||undefined}/>)}</div>
        <Button className="whats-new-next" disabled={state==='loading'} onClick={next}>{state==='error'?(zh?'重试':'Retry'):(zh?'下一步':'Next')}</Button>
      </footer>
    </>}
  </dialog>;
}