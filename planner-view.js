import { clock, notices, chatFile, week } from './planning.js';

const key='polyu-memo.availability.v1';
const validTime=t=>/^([01]\d|2[0-3]):[0-5]\d$/.test(t);
const duration=n=>n>=60?Math.floor(n/60)+' 小时'+(n%60?' '+n%60+' 分':''):n+' 分钟';
const label=(a,b)=>clock(a)+' – '+(b===1440?'24:00':clock(b));
const $=id=>document.getElementById(id);

export function mountPlanner({el,items,commit,toast,todayISO,dateFromOffset,dateOf,shortDate,openEditor}){
  let windows={},preview=null,picked=0,draft=new Map(),snapshot='',page=0,candidates=[];
  try{
    const saved=JSON.parse(localStorage.getItem(key))||{};
    for(const [day,times] of Object.entries(saved)){
      if(Array.isArray(times)&&times.length===2&&times.every(validTime)&&times[0]<=times[1])windows[day]=times;
    }
  }catch{}
  const working=()=>items().filter(t=>!t.done&&t.date>=todayISO()&&t.date<=dateFromOffset(6))
    .sort((a,b)=>a.date.localeCompare(b.date));
  const signature=()=>JSON.stringify([todayISO(),...working().map(t=>[t.id,t.date,t.time,t.updatedAt])]);
  const btn=(name,click,cls='')=>el('button',{type:'button',class:'btn '+cls,onclick:click},name);
  const text=(s,cls='plan-caption')=>el('div',{class:cls,text:s});
  const input=(type,value,attrs={})=>el('input',{type,value,...attrs});
  const field=(name,control)=>el('label',{class:'field'},el('span',{},name),control);
  const empty=s=>text(s,'plan-empty');
  const name=d=>'周'+'日一二三四五六'[dateOf(d).getDay()];
  const defaults=t=>({minutes:Number.isInteger(t.minutes)&&t.minutes>=5&&t.minutes<=720?t.minutes:60,fixed:!!(t.fixed&&t.time)});
  function proposed(useDraft=false){
    return week(working().map(t=>({...t,...defaults(t),...(useDraft ? draft.get(t.id) : {})})),windows);
  }
  function render(){
    if(preview&&(signature()!==snapshot||preview[0].date!==todayISO())){
      preview=null;toast('事项有更新，请重新试排');
    }
    const tasks=working();
    const days=preview||proposed();
    const sum=days.reduce((n,d)=>n+d.used,0), gap=days.reduce((n,d)=>n+d.missing,0);
    const risk=days.filter(d=>d.risk).length;
    $('weekTotal').textContent=duration(sum);
    $('weekRisk').textContent=gap?'缺 '+duration(gap):risk?'有时间冲突':tasks.length?'时间充足':'暂无任务';
    $('weekRisk').classList.toggle('over',!!risk);
    $('weekStrip').replaceChildren(...days.map((d,i)=>{
      const fixed=d.blocks.some(b=>b.fixed), ratio=d.capacity?d.used/d.capacity:0;
      const band=d.risk?'冲突':ratio>=.85?'满载':ratio>=.55?'较忙':d.used||fixed?'轻松':'空闲';
      const b=btn(i?name(d.date):'今天',()=>{picked=i;render();$('weekStrip').children[i].focus({preventScroll:true})},'load-day');
      b.setAttribute('aria-pressed',String(i===picked));
      b.setAttribute('aria-label',shortDate(d.date)+' '+band+'，已排 '+duration(d.used));
      b.dataset.load=band;
      const fill=el('i');
      fill.style.height=(d.risk?100:Math.max(fixed?10:0,ratio*100))+'%';
      b.append(el('span',{class:'load-meter'},fill),el('small',{},band));
      return b;
    }));
    const d=days[picked];
    $('loadNote').textContent=shortDate(d.date)+' · 可用 '+duration(d.capacity)+' · 已排 '+duration(d.used)+(d.missing?' · 缺 '+duration(d.missing):'');
    const byId=new Map(tasks.map(t=>[t.id,t]));
    const lines=d.blocks.map(b=>{
      const t=byId.get(b.id);
      const row=btn('',()=>openEditor(t),'plan-slot');
      row.append(el('strong',{},label(b.start,b.end)),el('span',{},t.title),el('small',{},b.conflict?'冲突':b.fixed?'固定':'准备'));
      return row;
    });
    if(d.missing){
      for(const t of tasks.filter(t=>t.date===d.date)){
        const used=days.reduce((n,x)=>n+x.blocks.filter(b=>b.id===t.id).reduce((m,b)=>m+b.end-b.start,0),0);
        const missing=(preview?draft.get(t.id):defaults(t)).minutes-used;
        if(missing>0)lines.push(text(t.title+' · 还差 '+duration(missing),'notice-select'));
      }
    }
    $('daySlots').replaceChildren(...(lines.length?lines:[empty('当天没有排入事项')]));
    $('planMode').textContent=preview?'试排预览':'按当前时间估算';
    $('adoptPlan').hidden=!preview||!tasks.length;
    $('dropPlan').hidden=!preview;
    $('draftResult').textContent=preview?days.map(d=>d.blocks.length||d.missing?
      name(d.date)+'　'+duration(d.used)+(d.blocks.length?' · 最晚 '+clock(Math.max(...d.blocks.map(b=>b.end))):'')+(d.missing?' · 缺 '+duration(d.missing):'')+(d.blocks.some(b=>b.conflict)?' · 冲突':''):'').filter(Boolean).join('\n'):'';
    const saved=[];
    for(const t of tasks){
      if(t.planDue!==t.date+'T'+(t.time||'')||!Array.isArray(t.slots))continue;
      for(const b of t.slots||[]){
        if(b?.date>=todayISO())saved.push({...b,t});
      }
    }
    saved.sort((a,b)=>a.date.localeCompare(b.date)||a.start-b.start);
    $('savedSlots').replaceChildren(...(saved.length?saved.map(b=>btn(shortDate(b.date)+'　'+label(b.start,b.end)+'　'+b.t.title,()=>openEditor(b.t),'saved-slot')):[empty('确认试排后，安排会显示在这里。')]));
    $('clearPlan').hidden=!tasks.some(t=>t.slots?.length);
    $('planCount').textContent=tasks.length+' 项';
  }
  function editPlan(){
    const previous=preview?new Map(draft):new Map();
    draft.clear();preview=null;snapshot=signature();
    const rows=working().map(t=>{
      const data=previous.get(t.id)||defaults(t);
      const n=input('number',data.minutes,{min:5,max:720,step:5,required:true,'aria-label':t.title+' 用时（分钟）'});
      const fixed=input('checkbox','fixed',{checked:data.fixed,disabled:!t.time});
      draft.set(t.id,data);
      n.oninput=()=>{data.minutes=n.valueAsNumber};
      fixed.onchange=()=>{data.fixed=fixed.checked};
      return el('div',{class:'duration-row'},el('div',{},el('strong',{},t.title),text(shortDate(t.date)+' '+(t.time||'全天'))),
        el('label',{},n,' 分'),el('label',{},fixed,'固定'));
    });
    $('planTasks').replaceChildren(...rows);
    const times=Array.from({length:7},(_,i)=>{
      const date=dateFromOffset(i),k=dateOf(date).getDay(),[start,end]=windows[k]||['18:00','23:00'];
      return el('div',{class:'hours-row',dataset:{day:k}},el('strong',{},name(date)),
        input('time',start,{required:true,'aria-label':name(date)+' 开始'}),'至',input('time',end,{required:true,'aria-label':name(date)+' 结束'}));
    });
    $('planHours').replaceChildren(...times);
    $('planDialog').showModal();
    render();
  }
  $('openPlan').onclick=editPlan;
  $('planForm').onsubmit=e=>{
    e.preventDefault();
    if(signature()!==snapshot){$('planDialog').close();render();return toast('任务已更新，请重新试排')}
    const next={};
    for(const row of $('planHours').children){
      const [start,end]=[...row.querySelectorAll('input')].map(x=>x.value);
      if(!validTime(start)||!validTime(end)||start>end){
        row.querySelector('input').setCustomValidity('结束时间应不早于开始时间');
        row.querySelector('input').reportValidity();
        row.querySelector('input').setCustomValidity('');
        return;
      }
      next[row.dataset.day]=[start,end];
    }
    windows=next;
    try{localStorage.setItem(key,JSON.stringify(windows))}catch{toast('可用时段未写入本机')}
    preview=proposed(true);
    $('planDialog').close();
    picked=Math.max(0,preview.findIndex(d=>d.blocks.length||d.risk));
    render();
  };
  $('dropPlan').onclick=()=>{draft.clear();preview=null;render()};
  $('adoptPlan').onclick=()=>{
    if(!preview||signature()!==snapshot||preview[0].date!==todayISO()){preview=null;render();return toast('日期或事项已变化，请重新试排')}
    if(preview.some(d=>d.blocks.some(b=>b.conflict)))return toast('固定时段冲突或跨日，请先调整');
    const first=preview[0].blocks.find(b=>!b.fixed);
    const now=new Date();
    if(first&&first.start<now.getHours()*60+now.getMinutes()){
      preview=proposed(true);render();return toast('刚才的开始时间已过，已更新预览，请重新确认');
    }
    if(preview.some(d=>d.missing)&&!confirm('部分任务来不及完成。只保存能排下的时段？'))return;
    for(const t of working()){
      const slots=preview.flatMap(d=>d.blocks.filter(b=>b.id===t.id).map(({start,end})=>({date:d.date,start,end})));
      Object.assign(t,draft.get(t.id),{slots,planDue:t.date+'T'+(t.time||''),updatedAt:Date.now()});
    }
    draft.clear();preview=null;commit('已保存安排，原截止时间不变');
  };
  $('clearPlan').onclick=()=>{
    if(!confirm('清除未来七天任务的排程？截止日和预计用时会保留。'))return;
    for(const t of working())if(t.slots?.length)Object.assign(t,{slots:[],updatedAt:Date.now()});
    commit('已清除排程');
  };
  $('plusPlan').onclick=()=>openEditor();
  $('openChat').onclick=()=>$('chatDialog').showModal();
  let serial=0;
  $('chatDialog').onclose=()=>{
    serial++;candidates=[];$('chatForm').reset();$('noticeRows').replaceChildren();$('noticeStatus').textContent='';$('importChat').hidden=true;
  };
  const duplicate=(title,date,time)=>items().some(t=>t.title.trim().toLowerCase()===title.trim().toLowerCase()&&t.date===date&&(t.time||'')===time);
  function review(){
    $('noticeRows').replaceChildren();
    $('noticeStatus').textContent=candidates.length?'找到 '+candidates.length+' 条候选，按原文倒序。请核对日期、对象和标题。':'未识别到通知。可粘贴含「提交、考试、due」等关键词的消息。';
    $('importChat').hidden=!candidates.length;
    page=0;more();
  }
  function more(){
    for(const v of candidates.slice(page,page+15)){
      const dupe=duplicate(v.title,v.date,v.time);
      const check=input('checkbox','1',{'aria-label':'选择此通知'});
      const title=input('text',v.title,{maxlength:80,'aria-label':'事项标题'});
      const date=input('date',v.date,{'aria-label':'截止日期'});
      const time=input('time',v.time,{'aria-label':'时间'});
      v.fields={check,title,date,time};
      $('noticeRows').append(el('section',{class:'notice'},
        el('label',{class:'notice-select'},check,dupe?'已存在 · 不重复导入':v.warning||'加入倒计时'),
        el('blockquote',{},v.body),field('事项标题',title),el('div',{class:'field-row'},field('日期',date),field('时间（可留空）',time))));
    }
    page+=15;
    if(page<candidates.length){
      const b=btn('显示更多',()=>{b.remove();more()});$('noticeRows').append(b);
    }
  }
  for(const id of ['chatFile','chatPaste','chatOrder','chatFilter']){
    $(id).oninput=()=>{
      serial++; candidates=[];
      $('noticeRows').replaceChildren();
      $('noticeStatus').textContent='';
      $('importChat').hidden=true;
    };
  }
  $('parseChat').onclick=async()=>{
    const run=++serial;
    const file=$('chatFile').files[0];
    candidates=[];
    $('noticeRows').replaceChildren();
    $('importChat').hidden=true;
    $('noticeStatus').textContent='正在本机识别…';
    try{
      const raw=file?await chatFile(file):$('chatPaste').value;
      if(run!==serial)return;
      const terms=$('chatFilter').value.toLowerCase().trim().split(/\s+/);
      candidates=notices(raw,$('chatOrder').value).filter(v=>terms.some(term=>v.body.toLowerCase().includes(term)));
      review();
    }catch{
      if(run!==serial)return;
      $('noticeRows').replaceChildren();candidates=[];$('importChat').hidden=true;
      $('noticeStatus').textContent='无法读取。请选择不含媒体的 TXT 或 ZIP（12 MB 内）。';
    }
  };
  $('chatForm').onsubmit=e=>{
    e.preventDefault();
    const chosen=candidates.filter(v=>v.fields?.check.checked).map(({fields:f})=>({title:f.title.value.trim(),date:f.date.value,time:f.time.value}));
    if(!chosen.length||chosen.some(t=>!t.title||!t.date)){$('noticeStatus').textContent='请勾选至少一项并补齐标题和日期。';$('noticeStatus').scrollIntoView();return}
    let count=0;
    for(const t of chosen){
      if(duplicate(t.title,t.date,t.time))continue;
      const now=Date.now();
      items().push({...t,id:'wa-'+crypto.randomUUID(),category:'study',createdAt:now,updatedAt:now,done:false,note:'来自 WhatsApp',lead:30});
      count++;
    }
    $('chatDialog').close();
    if(count)commit('已加入 '+count+' 项，跳过重复 '+(chosen.length-count)+' 项');
    else toast('这些事项已存在');
  };
  return render;
}
