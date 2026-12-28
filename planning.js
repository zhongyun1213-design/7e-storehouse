// Calendar arithmetic uses local civil days, like the countdown tab.
export const clock = n => String(Math.floor(n / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0');
export const mins = t => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const stamp = d => [d.getFullYear(), String(d.getMonth()+1).padStart(2,'0'), String(d.getDate()).padStart(2,'0')].join('-');
function shift(d, n) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()+n);
}
function date(y,m,d) {
  const dt = new Date(y,m-1,d);
  return dt.getMonth() === m-1 && dt.getDate() === d ? stamp(dt) : '';
}

const numeric = /\b(?:(\d{4})[年./-])?(\d{1,2})[月./-](\d{1,2})(?:日|号|[./-](\d{2,4})\b)?(?!\d)/;
const relative = /大后天|后天|後天|明天|明晚|明早|聽日|今天|今晚|今日|\b(?:today|tonight|tomorrow|tmr|tmrw)\b/i;
const weekday = /(本|这|這|下)?(?:周|星期|週|礼拜)([日天一二三四五六])|\b(next\s+)?(sun|mon|tue|wed|thu|fri|sat)(?:day|sday|nesday|rsday|urday)?\b/i;
const month = 'jan feb mar apr may jun jul aug sep oct nov dec';
const english = /\b(?:(\d{1,2})(?:st|nd|rd|th)?\s+)?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*(?:\s+(\d{1,2})(?![\d:]))?(?:,?\s+(\d{4}))?\b/i;
const action = /提交|上交|交功课|截止|截至|交作業|交作业|报名|報名|注册|繳費|缴费|交费|考试|考試|测验|測驗|开会|開會|讲座|講座|答辩|面试|汇报|小组讨论|小組討論|會議|小測|測考|交功課|面試|匯報|註冊|交表|作業|作业|\b(?:due|ddl|submit|deadline|exam|quiz|meeting|interview|assignment|register|presentation|midterm|tutorial|payment|pay|signup|sign up|mid-term|coursework|submission|lab report)\b/i;
function calendar(text,base,order) {
  const x=text.match(numeric), en=text.match(english);
  // For dates without a year, only infer a rollover around New Year.
  const year=m=>base.getFullYear()+Number(base.getMonth()>=10 && m<=2);
  if(x) {
    const [,y,a,b,tail]=x;
    const md=y||x[0].includes('月')||(+a<=12&&(order==='mdy'||+b>12));
    const month=md?+a:+b;
    return date(y?+y:tail?(tail.length===2?2000:0)+Number(tail):year(month),month,md?+b:+a);
  }
  if(en && (en[1]||en[3])){
    const m=month.split(' ').indexOf(en[2].toLowerCase())+1;
    return date(+en[4]||year(m),m,+(en[1]||en[3]));
  }
  const rel=text.match(relative)?.[0];
  if(rel)return stamp(shift(base,/大后/.test(rel)?3:/后|後/.test(rel)?2:/明|聽日|tomorrow|tmr/i.test(rel)?1:0));
  const w=text.match(weekday);
  if(!w)return '';
  const day=w[2]?Math.max(0,'日一二三四五六'.indexOf(w[2])):['sun','mon','tue','wed','thu','fri','sat'].indexOf(w[4].toLowerCase());
  const delta=(day+6)%7-(base.getDay()+6)%7;
  return stamp(shift(base,delta+((w[1]==='下'||w[3]||(!w[1]&&delta<0))?7:0)));
}
function timeOf(text) {
  const m=text.match(/(下午|晚上|今晚|明晚|中午|上午|凌晨|早上)?\s{0,5}(?<!\d)(\d{1,2})\s{0,5}(?:(?:[:：](\d\d)|[点點时](半|\d{1,2})?分?)\s*(am|pm)?|\s*(am|pm)\b)/i);
  if(!m)return /noon/i.test(text)?'12:00':'';
  let h=+m[2];
  const min=m[4]==='半'?30:Number(m[3]||m[4]||0);
  if(h>23||min>59)return '';
  if(/下午|晚|中午|pm/i.test(m[0])&&h<12)h+=12;
  if(/凌晨|am/i.test(m[0])&&h===12)h=0;
  return clock(h*60+min);
}
export function notices(raw, order='dmy', today=new Date()) {
  const rows=[],seen=new Set();
  let base=today, buffer='';
  function flush(){
    const body=buffer.trim();
    buffer='';
    if(!body||!action.test(body))return;
    const parts=body.split(/[\n；;]/).filter(s=>action.test(s)&&[numeric,english,weekday,relative].some(r=>r.test(s)));
    for(const text of parts.length>1?parts:[body]){
      const clean=text.replace(/https?:\/\/\S+/g,'').replace(/\s+/g,' ').trim();
      const title=clean.slice(0,80);
      const due=calendar(clean,base,order), time=timeOf(clean);
      const key=[title,due,time].join('|');
      if(!title||seen.has(key))continue;
      seen.add(key);
      const warning=/取消|延期|改到|更改|延至|cancel|postpon|extend|reschedul/i.test(text)?'有变更，请核对原事项':
        !due?'缺少有效日期':due<stamp(today)?'日期已过，请核对年份':
        (clean.match(new RegExp(numeric.source,'g'))||[]).length>1?'含多个日期，请核对截止日':'';
      rows.push({title,date:due,time,warning,body:body.slice(0,1400)});
    }
  }
  const header=/^\[?(\d{1,4}[年/.-]\d{1,2}[月/.-]\d{1,4}日?)[,，]?\s+(?:上午|下午)?\s*\d{1,2}[:：]\d{2}(?::\d{2})?\s*(?:am|pm)?(?:\]\s*|\s+-\s+)/i;
  const text=raw.replace(/[\u200e\u200f\u202a-\u202e\ufeff]/g,'').replace(/[\u202f\u00a0]/g,' ');
  const exported=text.split(/\r?\n/).some(line=>header.test(line));
  for(const line of text.split(/\r?\n/)){
    const h=line.match(header);
    if(h){
      flush();
      const iso=calendar(h[1],today,order);
      base=iso?new Date(iso+'T12:00:00'):today;
      buffer=line.slice(h[0].length).replace(/^[^:：]{1,65}[:：]\s*/,'');
    }else if(exported)buffer+='\n'+line;
    else{buffer=line;flush()}
  }
  flush();
  return rows.reverse();
}

// Parse only the chat text entry. No archive paths are ever written to disk.
export async function chatFile(file) {
  const max=12*1024*1024;
  if(file.size>max)throw Error('文件超过 12 MB，请导出不含媒体的聊天。');
  if(/\.txt$/i.test(file.name))return file.text();
  const data=await file.arrayBuffer(), v=new DataView(data);
  const u16=i=>v.getUint16(i,true), u32=i=>v.getUint32(i,true);
  for(let i=data.byteLength-22;i>=Math.max(0,data.byteLength-65557);i--){
    if(u32(i)!==0x06054b50)continue;
    for(let n=u16(i+10),j=u32(i+16);n>0&&u32(j)===0x02014b50;n--){
      const name=new TextDecoder().decode(data.slice(j+46,j+46+u16(j+28)));
      if(/\.txt$/i.test(name)&&!name.startsWith('__MACOSX/')){
        const p=u32(j+42),start=p+30+u16(p+26)+u16(p+28);
        if(u32(p)!==0x04034b50||u32(j+24)>max||![0,8].includes(u16(j+10)))break;
        let stream=new Blob([data.slice(start,start+u32(j+20))]).stream();
        if(u16(j+10)===8)stream=stream.pipeThrough(new DecompressionStream('deflate-raw'));
        const reader=stream.getReader(), chunks=[];
        let size=0;
        for(;;){
          const {done,value}=await reader.read();
          if(done)break;
          if((size+=value.length)>max){await reader.cancel();break}
          chunks.push(value);
        }
        if(size===u32(j+24)&&size<=max)return new Blob(chunks).text();
        break;
      }
      j+=46+u16(j+28)+u16(j+30)+u16(j+32);
    }
    break;
  }
  throw Error('无法读取压缩包，请解压后选择聊天 TXT。');
}

export function week(items,windows,now=new Date()){
  const days=Array.from({length:7},(_,i)=>{
    const day=shift(now,i), date=stamp(day);
    const w=windows[day.getDay()]||['18:00','23:00'];
    const start=Math.max(mins(w[0]),i?0:Math.ceil((now.getHours()*60+now.getMinutes()+now.getSeconds()/60)/5)*5);
    return {date,start,end:mins(w[1]),blocks:[],missing:0,capacity:Math.max(0,mins(w[1])-start)};
  });
  const tasks=items.filter(x=>!x.done&&x.date>=days[0].date&&x.date<=days[6].date)
    .sort((a,b)=>(a.date+(a.time||'24:00')).localeCompare(b.date+(b.time||'24:00'))||a.id.localeCompare(b.id));
  const gaps=(day,end)=>{
    let cursor=day.start;
    const free=[];
    for(const b of day.blocks){
      if(b.start>cursor)free.push([cursor,Math.min(end,b.start)]);
      cursor=Math.max(cursor,b.end);
    }
    free.push([cursor,end]);
    return free.filter(([a,b])=>a<b);
  };
  const insert=(day,b)=>{day.blocks.push(b);day.blocks.sort((a,b)=>a.start-b.start)};
  for(const t of tasks.filter(t=>t.fixed)){
    const day=days.find(d=>d.date===t.date);
    if(!t.time){day.missing+=t.minutes;continue}
    const start=mins(t.time),end=start+t.minutes;
    const b={id:t.id,start,end,fixed:true,conflict:end>1440};
    for(const x of day.blocks)if(start<x.end&&x.start<end)x.conflict=b.conflict=true;
    insert(day,b);
  }
  for(const day of days)day.capacity=gaps(day,day.end).reduce((sum,[a,b])=>sum+b-a,0);
  for(const t of tasks.filter(t=>!t.fixed)){
    let left=t.minutes;
    for(const day of days){
      if(day.date>t.date||!left)break;
      const end=day.date===t.date&&t.time?Math.min(day.end,mins(t.time)):day.end;
      for(const [start,stop] of gaps(day,end)){
        const length=Math.min(stop-start,left);
        if(!length)break;
        insert(day,{id:t.id,start,end:start+length});
        left-=length;
      }
    }
    days.find(d=>d.date===t.date).missing+=left;
  }
  for(const day of days){
    day.used=day.blocks.reduce((n,b)=>n+b.end-b.start,0);
    day.capacity+=day.blocks.reduce((n,b)=>n+(b.fixed?b.end-b.start:0),0);
    day.risk=day.missing>0||day.blocks.some(b=>b.conflict);
  }
  return days;
}
