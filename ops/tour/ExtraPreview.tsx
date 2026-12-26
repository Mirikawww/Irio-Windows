import {useEffect,useState,useRef} from 'react';
import {TooltipLayer} from '../../src/components/TooltipLayer';
import {ComposerEditor} from '../../src/ComposerEditor';
import {ModelSelector} from '../../src/ModelSelector';
import {attachmentCopy} from '../../src/attachmentCopy';
const model={name:'GPT-4.1',modelId:'gpt-4.1'};
function AttachmentDemo({frame,language}) {
  const zh=language==='zh';
  return <div className="home-page tour-files" data-phase={frame}>
    <div className="home-composer" data-empty-conversation="true">
      <DraftAttachments attachments={frame>=5?files:[]} language={language} checking={false} onRemove={()=>{}}/>
      <ComposerEditor language={language} editorRef={null} markdown={zh?'帮我把这两份文件整理成行程表。':'Turn these files into an itinerary.'} onChange={()=>{}}/>
      <div className="composer-actions">
        <Button variant="icon" className="composer-add"><Plus size={18}/></Button>
        {frame>=2 && frame<=4 && <div className="composer-add-menu">
          <Button className="composer-add-item"><span>{attachmentCopy[language].upload}</span><span className="composer-add-shortcut"><kbd>Ctrl</kbd><kbd>U</kbd></span></Button>
        </div>}
        <ModelSelector language={language} selection={{models:[model],selected:model,effort:'Medium',choose:()=>{},status:'ready'}} onConfigure={()=>{}}/>
        <Button variant="icon" className="composer-send"><ArrowUp size={18}/></Button>
      </div>
    </div>

  </div>;
}
import { SettingsEntry } from '../../src/components/SettingsEntry';
import { Button, SettingsCard, SettingsRow, ThemeSelector } from '../../src/components';
import { SquarePen, Settings, Plus, ArrowUp } from 'lucide-react';
import { ChatMessage } from '../../src/ChatMessage';
import { DraftAttachments } from '../../src/ChatAttachments';

const files = ['notes.md','schedule.csv'].map((name,id)=>({id,file:new File([],name,{type:id?'text/csv':'text/markdown'})}));
export function ExtraPreview({kind,frame,language,dark}) {
  const zh=language==='zh';
  if(kind==='sidebar') {
    const chats=zh?[['周末徒步','周六早上八点，从北门出发。'],['行李清单','带上雨衣、水和一份地图。']]:[['Weekend hike','Start at the north gate at 8 am on Saturday.'],['Packing list','Pack a raincoat, water and a map.']];
    const current=frame%2;
    return <div className="tour-sidebar">
      <div className="settings-navigation chat-navigation">
        <SettingsEntry leading={<SquarePen/>}>{zh?'新建对话':'New chat'}</SettingsEntry>
        <SettingsEntry leading={<Settings/>}>{zh?'设置':'Settings'}</SettingsEntry>
        <nav className="conversation-list">{chats.map(([title],i)=><SettingsEntry key={title} leading={null} aria-current={current===i?'page':undefined}>{title}</SettingsEntry>)}</nav>
      </div>
      <div key={current} className="tour-answer"><ChatMessage role="assistant" language={language} text={chats[current][1]}/></div>
    </div>;
  }
  if(kind==='appearance') {
    const labels=zh?{system:'跟随系统',manual:'手动',light:'浅色',dark:'深色'}:{system:'System',manual:'Manual',light:'Light',dark:'Dark'};
    const theme=frame===0?'system':(frame===2)===dark?'dark':'light';
    return <div className="tour-theme" style={{colorScheme:theme==='system'?(dark?'dark':'light'):theme}}>
      <SettingsCard><SettingsRow label={<span id="demo-theme" className="personal-field-label">{zh?'主题':'Theme'}</span>}>
        <ThemeSelector labelId="demo-theme" value={theme} labels={labels} onChange={()=>{}}/>
      </SettingsRow></SettingsCard>
    </div>;
  }
  if(kind==='attachments') return <AttachmentDemo language={language} frame={frame}/>;
  return <ReplyDemo frame={frame} language={language}/>;
}
function ReplyDemo({frame,language}) {
  const stats=useRef(null);
  const [completedAt]=useState(()=>Date.now()-120000);
  const zh=language==='zh';
  useEffect(()=>{
    if(frame!==3) return;
    const duration=stats.current.querySelector('.assistant-duration');
    duration.dispatchEvent(new PointerEvent('pointerover',{bubbles:true,pointerType:'mouse'}));
  },[frame]);
  return <div className="tour-stats" ref={stats} data-step={frame}>
    <ChatMessage role="assistant" language={language} text={zh?'全程约 12 公里，预计用时 4 小时。':'The 12 km hike should take about four hours.'} modelId="gpt-4.1" modelName="GPT-4.1" elapsedMs={1600} completedAt={completedAt} outputTokens={24} decodeMs={800} isStreamed />
    {frame===3 && <TooltipLayer/>}
  </div>;
}