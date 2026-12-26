import {createRoot} from 'react-dom/client';
import {useEffect,useState} from 'react';
import '../../src/App.css';
import {WhatsNewDialog} from '../../src/WhatsNewDialog';
import {releasePages} from '../../src/whatsNew';
import release from './release.json';
import activity from './activity.json';
import notes from './notes.md?raw';
import './tour.css';

const options=new URLSearchParams(location.hash.slice(1));
const language=options.get('lang')==='en'?'en':'zh';
const dark=options.get('theme')!=='light';
const reducedMotion=options.get('motion')==='reduced'||matchMedia('(prefers-reduced-motion: reduce)').matches;
const embedded=parent!==window;
const count=releasePages(release,activity.stats).length;
const notify=(type,url?)=>parent.postMessage({tour:release.version,type,count,url},'*');
document.documentElement.style.colorScheme=dark?'dark':'light';
document.documentElement.lang=language;
document.documentElement.toggleAttribute('data-embedded',embedded);

// The standalone document cannot access desktop APIs. All data comes from this release snapshot.
window.isTauri=true;
window.__TAURI_INTERNALS__={invoke:async(cmd,args)=>{
  switch(cmd){
    case 'fetch_whats_new_release':return release;
    case 'fetch_release_activity':return activity;
    case 'fetch_release_notes':return [{version:release.version,notes}];
    case 'open_release_activity':case 'open_release_activity_item': {
      const url=args.url??`https://github.com/Mirikawww/Irio-for-Windows/compare/${release.activity.fromCommit}...${release.activity.toCommit}`;
      if(embedded) notify('activity',url);
      else location.href=url;
      return;
    }
    default:throw Error('Unknown tour operation');
  }
}};
function Tour(){
  const [open,setOpen]=useState(!embedded);
  useEffect(()=>{
    if(!embedded) return;
    const receive=(event:MessageEvent)=>{
      if(event.source!==parent) return;
      if(event.data==='start'){setOpen(true);notify('ready')}
    };
    window.addEventListener('message',receive);
    notify('ready');
    return ()=>window.removeEventListener('message',receive);
  },[]);
  return <div className="window-layout" data-motion={reducedMotion?'reduced':'full'} data-density="comfortable" style={{colorScheme:dark?'dark':'light'}}>
    {open?<WhatsNewDialog release={{version:release.version}} updated={false} language={language} dark={dark} reducedMotion={reducedMotion} onDismiss={()=>embedded?notify('close'):setOpen(false)}/>
      :!embedded && <button className="personal-button" onClick={()=>setOpen(true)}>{language==='zh'?'重新播放':'Replay'}</button>}
  </div>;
}
createRoot(document.getElementById('root')!).render(<Tour/>);