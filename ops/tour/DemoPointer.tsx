import {useLayoutEffect,useRef} from 'react';
const targets={
  sidebar:['.conversation-list button:last-child','.conversation-list button:first-child'],
  providers:['.model-results button:nth-child(2)','.effort-marks i:nth-child(4)','.effort-marks i:nth-child(5)'],
  updates:['.settings-dropdown-trigger','.settings-dropdown-menu button:last-child','.settings-dropdown-menu button:last-child','.personal-actions > .personal-button','.personal-actions > .personal-button','.snackbar-card .snackbar-action','.snackbar-action','.snackbar-progress'],
  details:['.assistant-output','.assistant-copy','.assistant-duration'],
  'build-status':['.build-status-capsule','.build-stage-list','.dl-main-btn'],
  attachments:['.composer-editable','.composer-add','.composer-add','.composer-add-item','.composer-add-item','.chat-attachment:last-child','.composer-send']
};
export function DemoPointer({kind,frame,dark}) {
  const node=useRef(null);
  const menuPoint=useRef(null);
  const choices=targets[kind];
  const index=kind==='build-status'?(frame<2?0:frame<8?1:2):frame;
  const target=kind==='updates'&&frame===13?'.snackbar-action':kind==='build-status'&&frame>=10&&frame<16?'.build-status-capsule':kind==='appearance'?'.theme-selector-option:has(input[value="'+((frame===0)===dark?'light':'dark')+'"])':choices?.[Math.min(index,choices.length-1)];
  const menu=kind==='updates' && (frame===1 || frame===2);
  const tap=({sidebar:[1,2],providers:[1,2,3],appearance:[1,2],updates:[1,3,4,6],'build-status':[9],attachments:[2,4]})[kind]?.includes(frame);
  useLayoutEffect(()=>{
    const cursor=node.current;
    if(!cursor || !target) return;
    const stage=cursor.parentElement;
    if(frame===0) cursor.style.transform='translate('+(stage.clientWidth*.48)+'px,'+(stage.clientHeight*.52)+'px)';
    if(menu && !cursor.matches(':popover-open')) {
      const trigger=stage.querySelector('.settings-dropdown-trigger').getBoundingClientRect();
      cursor.style.transition='none';cursor.showPopover();
      cursor.style.transform='translate('+(trigger.left+trigger.width*.56)+'px,'+(trigger.top+trigger.height*.62)+'px)';
      cursor.getBoundingClientRect();cursor.style.transition='';
    }
    if(!menu && menuPoint.current) {
      cursor.style.transition='none';
      cursor.style.transform=menuPoint.current;
      cursor.getBoundingClientRect();
      cursor.style.transition='';
      menuPoint.current=null;
    }
    const place=()=>{
      const el=stage.querySelector(target);
      if(!el) return;
      const r=el.getBoundingClientRect(), b=stage.getBoundingClientRect();
      const x=r.left+r.width*.56-(menu?0:b.left),y=r.top+r.height*.62-(menu?0:b.top);
      if(menu) menuPoint.current='translate('+(x-b.left)+'px,'+(y-b.top)+'px)';
      cursor.style.transform='translate('+x+'px,'+y+'px)';
    };
    const delayed=frame===0 || (kind==='sidebar'&&frame===1) || (kind==='appearance'&&frame===1) || (kind==='providers'&&frame<3) || (kind==='updates'&&[1,3,5].includes(frame)) || (kind==='build-status'&&frame===8);
    if(!delayed) place();
    const timer=setTimeout(place,delayed?380:260);
    const observer=new ResizeObserver(place);
    const start=setTimeout(()=>{observer.observe(stage);const form=stage.querySelector('.home-composer');if(form) observer.observe(form)},600);
    window.addEventListener('resize',place);
    return ()=>{clearTimeout(timer);clearTimeout(start);observer.disconnect();window.removeEventListener('resize',place)};
  },[target,frame,menu,kind]);
  if(!target) return null;
  return <span ref={node} className="tour-pointer" popover={menu?'manual':undefined} aria-hidden="true">
    <svg key={tap?frame:'idle'} data-tap={tap||undefined} viewBox="0 0 24 26" width="23" height="25"><path d="M2 2 20 15 12 16 8 23Z" fill="#161616" stroke="white" strokeWidth="1.8" strokeLinejoin="round"/></svg>
  </span>;
}