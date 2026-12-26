// Preview-only adapters. Keep production files untouched and reuse the client's JSX.
export default {
  name: 'offline-tour', enforce: 'pre',
  transform(code, id) {
    if (id.endsWith('/src/BuildStatusIndicator.tsx')) {
      code = code.replaceAll('\r\n', '\n');
      const start = code.indexOf('export function BuildStatusIndicator(');
      const view = code.indexOf('  if (!build) return null;', start);
      const actions = code.indexOf('  const startDownload = async', view);
      const render = code.indexOf('  return (\n    <div\n      className="window-build-status"', actions);
      if (start < 0 || view < start || actions < view || render < actions) throw Error('Build indicator changed');
      return code.slice(0,start) + `export function BuildStatusIndicator({language,reducedMotion,frame}) {
        const progressSteps = [0,8,16,32,51,66,77,93,100];
        const readyPrompt = frame >= progressSteps.length - 1;
        const build = {progress:progressSteps[frame] ?? 100,status:readyPrompt?'success':frame?'running':'queued',
          version:readyPrompt?'0.1.0-nightly.26122501':null, phase:''};
        const isDownloading=frame>=9 && frame<16;
        const download={kind:frame>=16?'done':isDownloading?'downloading':'idle'};
        const displayPct=useSteppedDownloadPercent([12,28,49,66,82,96,100][frame-9]??0,isDownloading,reducedMotion);
        const actionError='';
        const startDownload=()=>{},cancelDownload=()=>{},runInstallerAction=()=>{};
      ` + code.slice(view,actions) + code.slice(render);
    }
    if (!id.endsWith('/src/WhatsNewDialog.tsx')) return;
    return `import {DemoPointer} from '../ops/tour/DemoPointer';
      import {ExtraPreview} from '../ops/tour/ExtraPreview';
      import {Alert,SettingsCard,SettingsRow,SettingsDropdown} from './components';
      import {updateChannels,updateChannelLabels} from './updateChannel';
      import {BuildStatusIndicator} from './BuildStatusIndicator';
      function ChannelDemo({frame,zh}) {
        const card = useRef(null);
        const open=frame===1 || frame===2;
        useLayoutEffect(()=>{
          const menu=card.current.querySelector('[popover]');
          if (!open) return;
          menu.showPopover();
          return ()=>{if(menu.matches(':popover-open')) menu.hidePopover()};
        },[open]);
        const checking=frame===4;
        const downloading=frame>=6 && frame<13;
        const complete=frame>=13;
        const progress=[0,12,28,49,66,82,100][frame-6];
        return <div className="channel-demo" ref={card} data-frame={frame}>
          <Alert notices={frame>=5?[{
            kind:'about-update-nightly',id:'demo',persistent:true,
            message:'0.1.0-nightly.26122501',detail:complete?(zh?'安装包已下载完成':'Ready to install'):downloading?(zh?'正在下载安装包':'Downloading installer'):(zh?'发现新版本':'New version'),
            progress:downloading?progress:undefined,
            action:{label:complete?(zh?'安装':'Install'):downloading?(zh?'取消':'Cancel'):(zh?'下载':'Download'),onClick:()=>{}}
          }]:[]} closeLabel={zh?'关闭提示':'Dismiss notification'} onDismiss={()=>{}} />
          <SettingsCard><SettingsRow label={<span id="about-updates-label" className="personal-field-label">{zh?'软件更新':'Updates'}</span>}>
            <SettingsDropdown id="about-update-channel" labelId="about-updates-label" value={frame<3?'release':'nightly'} options={updateChannels} labelFor={key=>updateChannelLabels[key]} onChange={()=>{}} disabled={downloading}/>
            <Button disabled={checking||downloading} aria-busy={checking||undefined}>{checking?(zh?'检查中':'Checking'):(zh?'检查更新':'Check for updates')}</Button>
          </SettingsRow></SettingsCard>
        </div>
      }
    ` + code
      .replace('[pageIndex, setPageIndex] = useState(0)', '[pageIndex, setPageIndex] = useState(1)')
      .replace('function navigate(next: number) {', `function navigate(next: number) {
        if(next===0){if(parent!==window) parent.postMessage({type:'back',tour:release.version},'*');return;}`)
      .replace('{pageIndex > 0 && <Button', '{(pageIndex > 1 || parent!==window) && <Button')
      .replace('<FeaturePreview feature=', '<FeaturePreview key={page.feature.id} feature=')
      .replace('<FeaturePreview key=', '<FeaturePreview dark={dark} key=')
      .replace('function FeaturePreview({ feature,', 'function FeaturePreview({ dark, feature,')
      .replace('providers: [720, 1350, 2000]', 'providers: [1200, 2450, 3650]')
      .replace(/<\/div>}\s*<\/div>;\s*}\s*$/, '</div>}{!reducedMotion && <DemoPointer kind={feature.preview} frame={frame} dark={dark}/>}</div>; }')
      .replace('markdown: [],', 'markdown: [], sidebar:[1350,2900], appearance:[1350,2900], attachments:[600,1450,2000,2950,3250,4750], details:[950,2050,2600], updates:[1200,2050,2700,3950,5100,6500,6800,7250,7750,8200,8600,9100,9550], "build-status":[500,900,1300,1700,2100,2500,2900,3400,4850,5200,5600,6150,6600,7100,7500,8050],')
      .replace('{feature.preview === "conversation" ?', `{["sidebar","appearance","attachments","details"].includes(feature.preview) ? <ExtraPreview kind={feature.preview} language={language} frame={frame} dark={dark}/> : feature.preview === "updates" ? <ChannelDemo frame={frame} zh={zh}/> :
        feature.preview === "build-status" ? <BuildStatusIndicator frame={frame} language={language} reducedMotion={reducedMotion}/> :
        feature.preview === "conversation" ?`);
  }
};
