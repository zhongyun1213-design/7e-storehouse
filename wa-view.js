// Local controls are only contacted after a deliberate action on this PC.
const $=id=>document.getElementById(id);
const pairKey='polyu.wa.pair.v1';
const fields=['称呼','英文名','课程号','班级','小组','专业','学院','学校'];
const base='http://127.0.0.1:18765';
const maxAge=30*86400000;

export function initWhatsApp({el,state,commit,toast,sync}){
  const inputs=fields.map(name=>{
    const input=el('input',{type:'text',maxlength:200,autocomplete:'off'});
    $('waProfile').append(el('label',{class:'field'},el('span',{},name),input));
    return input;
  });
  const status=s=>{
    $('waStatus').textContent=s;
    if($('settingsDialog').open)$('waStatus').scrollIntoView({block:'center'});
  };
  async function call(path,body={}){
    const res=await fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json','X-Memo-Pair':localStorage[pairKey]||''},
      body:JSON.stringify(body),credentials:'omit',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(path==='/pair'?90000:8000)});
    if(res.status===403){
      localStorage.removeItem(pairKey);
      $('waFields').hidden=true;
      throw Error('连接未获准，请重新配对');
    }
    if(res.status===409)throw Error('这台电脑绑定的同步 Gist 与 Memo 不一致，未开启。');
    if(!res.ok)throw Error('请检查群名、密钥和输入长度，再试一次。');
    return res.json();
  }
  function show(cfg){
    $('waFields').hidden=false;
    $('pairWa').textContent='刷新状态';
    $('waGroups').value=cfg.groups.join('\n');
    inputs.forEach((input,i)=>input.value=cfg.profile[fields[i]]||'');
    $('waKey').value='';
    $('waKey').placeholder=cfg.hasKey?'已加密保存 · 留空不更改':'输入自己的 DeepSeek API Key';
    $('waEnabled').checked=cfg.enabled;
    status((cfg.enabled?'已开启 · '+cfg.activity+' · 待处理 '+cfg.pending+' 条':'未开启')+
      (cfg.enabled?' · '+cfg.source:'')+(cfg.checked?' · 上次检查 '+new Date(cfg.checked*1000).toLocaleTimeString():''));
  }
  function action(id,fn){
    const button=$(id);
    button.onclick=async()=>{
      button.disabled=true;
      try{await fn()}catch(err){
        status(err instanceof TypeError||err.name==='TimeoutError'?'请先双击电脑桌面的「PolyU Memo WhatsApp」，并允许浏览器访问本机网络。':err.message);
      }finally{button.disabled=false}
    };
  }
  action('pairWa',async()=>{
    if(!localStorage[pairKey]){
      const code=String(crypto.getRandomValues(new Uint32Array(1))[0]%1000000).padStart(6,'0');
      status('配对码 '+code+' · 在 Windows 弹窗核对相同号码后选择「是」。');
      const result=await call('/pair',{code});
      localStorage[pairKey]=result.pair;
    }
    show(await call('/status'));
  });
  action('saveWa',async()=>{
    const groups=$('waGroups').value.trim(),key=$('waKey').value.trim(),enabled=$('waEnabled').checked;
    if(enabled&&!groups)return status('请先填写完整群名。');
    if(enabled&&(!state().settings.sync.gistId||!state().settings.sync.token))return status('请先在设置连接当前 Memo 使用的同步 Gist。');
    const profile=Object.fromEntries(fields.map((name,i)=>[name,inputs[i].value.trim()]));
    const cfg=await call('/save',{groups,key,profile,enabled,gist:state().settings.sync.gistId});
    show(cfg);
    if(enabled)status('设置已保存，开始等待指定群的新通知。');
  });
  action('forgetWa',async()=>{
    if(!confirm('停止监听，清除本机配对、密钥、群名、档案和待处理队列？已同步的记录会保留。'))return;
    await call('/forget');localStorage.removeItem(pairKey);
    $('waFields').hidden=true;$('pairWa').textContent='连接这台电脑';status('已清除本机配置。');
    $('waKey').value=$('waGroups').value='';inputs.forEach(x=>x.value='');
  });
  $('settingsDialog').addEventListener('close',()=>{$('waKey').value=''});
  $('waRefresh').onclick=()=>sync(true);
  $('waSetup').onclick=()=>{
    $('settingsBtn').click();
    $('waSettings').open=true;
    $('waSettings').scrollIntoView({block:'start'});
  };
  function resolve(r,task){
    const s=state();
    const id='wa-auto-'+r.id;
    if(task&&!s.items.some(x=>x.id===id||(x.title===task.title&&x.date===task.date&&(x.time||'')===task.time))){
      const now=Date.now();
      s.items.push({...task,id,category:'study',lead:30,note:'来自 WhatsApp · 已确认',done:false,createdAt:now,updatedAt:now});
    }else if(task)return toast('该事项已存在，请选择忽略或修改标题。');
    s.waSeen[r.id]=Date.now();
    commit(task?'已加入倒计时':'已忽略');
  }
  function card(r){
    const title=el('input',{type:'text',value:r.title,maxlength:80,required:true});
    const date=el('input',{type:'date',value:r.date,required:true});
    const time=el('input',{type:'time',value:r.time});
    const field=(label,input)=>el('label',{class:'field'},el('span',{},label),input);
    return el('form',{class:'wa-entry',dataset:{id:r.id},onsubmit:e=>{
      e.preventDefault();
      if(!title.value.trim())return toast('请填写标题');
      resolve(r,{title:title.value.trim(),date:date.value,time:time.value});
    }},el('p',{class:'plan-caption'},r.reason||'请确认是否与你有关'),field('标题',title),
      el('div',{class:'field-row'},field('日期',date),field('时间',time)),
      el('div',{class:'plan-actions'},el('button',{class:'btn ghost',type:'button',onclick:()=>resolve(r,null)},'忽略'),
        el('button',{class:'btn primary',type:'submit'},'确认加入倒计时')));
  }
  return function render(){
    const s=state();
    const rows=(s.waInbox||[]).filter(r=>r&&/^[a-f0-9]{32}$/.test(r.id)&&typeof r.title==='string'&&Date.now()-r.at<maxAge&&!s.waSeen?.[r.id]);
    $('waCount').textContent=rows.length?' · '+rows.length:'';
    $('waBadge').hidden=!rows.length;
    $('waBadge').textContent=String(rows.length);
    $('waEmpty').hidden=!!rows.length;
    const list=$('waCards');
    const ids=rows.map(r=>r.id).join(',');
    if(list.dataset.ids===ids)return;
    const old=new Map([...list.children].map(c=>[c.dataset.id,c]));
    list.replaceChildren(...rows.map(r=>old.get(r.id)||card(r)));
    list.dataset.ids=ids;
  };
}
