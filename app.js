/* Рацион — логика приложения. Статика: IndexedDB, без бэкенда и сборки. */
'use strict';
const $=s=>document.querySelector(s);
const M=['Завтрак','Обед','Ужин','Перекусы'];
const N={k:'Калории',p:'Белки',f:'Жиры',c:'Углеводы'};
const K=['k','p','f','c'];
const MACRO_COL={p:'#4f8ff7',f:'#f59e2e',c:'#b07fe8'};
const MONTHS_RU=['января','февраля','марта','апреля','мая','июня','июля','августа','сентября','октября','ноября','декабря'];
const REDUCED=()=>matchMedia('(prefers-reduced-motion:reduce)').matches;

/* ————— встроенная база (ядро) + foods.js ————— */
const BASE=`Куриная грудка, варёная chicken breast boiled|165|31|3.6|0
Куриная грудка, жареная chicken fried|197|30|8|0.5
Куриная грудка, запечённая chicken baked|165|31|3.6|0
Куриное бедро, запечённое chicken thigh|209|26|11|0
Крылья куриные, жареные (курица) wings|290|27|19|0
Курица на гриле grilled chicken|190|29|7.5|0
Куриный фарш, сырой|143|17.4|8|0
Говядина, тушёная beef|232|27|13|0
Свинина, жареная pork|290|26|20|0
Лосось, запечённый salmon|206|22|12|0
Треска, варёная cod|105|23|0.9|0
Креветки, варёные shrimp|99|24|0.3|0.2
Яйцо варёное egg boiled|155|12.6|10.6|1.1
Яичница egg fried|196|13.6|15|0.8
Омлет, скрэмбл scrambled eggs|149|10|11|1.6
Творог 5% cottage cheese|121|17|5|3
Молоко 2,5% milk|52|2.9|2.5|4.7
Кефир 1% kefir|40|3|1|4
Сыр российский cheese|363|23|30|0
Гречка варёная buckwheat|110|4.2|1.1|21
Гречка сухая|343|13|3.4|72
Рис белый варёный rice|130|2.7|0.3|28
Рис белый сухой|365|7|0.7|80
Рис бурый варёный brown rice|123|2.7|1|26
Рис жареный fried rice|174|4|6|26
Овсянка на воде oatmeal|71|2.5|1.5|12
Макароны варёные pasta|158|5.8|0.9|31
Картофель варёный potato|87|1.9|0.1|20
Хлеб ржаной bread|259|8.5|3.3|48
Хлеб белый|265|9|3.2|49
Помидор tomato|18|0.9|0.2|3.9
Огурец cucumber|15|0.7|0.1|3.6
Брокколи варёная broccoli|35|2.4|0.4|7
Банан banana|89|1.1|0.3|23
Яблоко apple|52|0.3|0.2|14
Грецкий орех walnut|654|15|65|14
Оливковое масло olive oil|884|0|100|0
Майонез mayonnaise|680|1|75|1
Шоколад молочный chocolate|535|7.6|30|59
Чай без сахара tea|1|0|0|0.2
Борщ|57|2.5|2.5|6
Пельмени варёные|250|11|12|24
Пицца маргарита pizza|266|11|10|33
Бургер burger|254|13|10|29`.split('\n').map(l=>{let [n,k,p,f,c]=l.split('|');return{n,k:+k,p:+p,f:+f,c:+c}});
const CORE=new Set(BASE.map(p=>p.n));
if(window.FOODS)BASE.push(...String(window.FOODS).split('\n').map(l=>{let [n,k,p,f,c]=l.split('|');return{n,k:+k,p:+p,f:+f,c:+c}}).filter(p=>p.n&&Number.isFinite(p.k)));
const clean=n=>/(варён|жарен|запечён|тушён|на пару|на гриле|под грилем|печён|отварн)/.test(n)?n.replace(/, приготовленн(ый|ая|ое|ые)(?=,)/,''):n;
BASE.forEach(p=>p.n=clean(p.n));

/* ————— локальный поиск: раскладка, стемминг, ранжирование ————— */
let query='';
const lay=x=>[...x].map(c=>'йцукенгшщзхъфывапролджэячсмитьбю'['qwertyuiop[]asdfghjkl;\''.indexOf(c)]||c).join('');
const norm=x=>String(x||'').toLowerCase().replace(/ё/g,'е');
const SYN={помидор:'томат',гречк:'греч',курин:'куриц',говяж:'говядин',свинин:'свинин',картошк:'картоф',яиц:'яйц',макарошк:'макарон'};
const stem=w=>{for(let k in SYN)if(w.startsWith(k))return[w,SYN[k]];return[w,w.length>4?w.slice(0,-2):w]};
const hit=(n,q)=>q.every(a=>a.some(w=>n.includes(w)));

/* ————— состояние и миграции (совместимо с копиями v1) ————— */
function iso(d){return new Date(d-d.getTimezoneOffset()*6e4).toISOString().slice(0,10)}
const shift=(s,n)=>{let d=new Date(s+'T12:00');d.setDate(d.getDate()+n);return iso(d)};
const DEFAULTS={
  v:1,days:{},mine:[],fav:[],recent:[],
  goals:{k:2400,p:140,f:80,c:280},
  theme:'auto',usda:'',backup:'',
  appearance:{mode:'auto',accent:'violet',custom:'#8b5cf6'},
  profile:{name:'',sex:'',age:'',height:'',weight:'',activity:'moderate'}
};
const ACCENTS={
  violet:{label:'Фиолетовый',light:{ac:'#7c5cfc',ac2:'#a06bff',on:'#ffffff'},dark:{ac:'#b79cff',ac2:'#8b5cf6',on:'#241245'}},
  purple:{label:'Пурпурный',light:{ac:'#a21caf',ac2:'#d946ef',on:'#ffffff'},dark:{ac:'#e879f9',ac2:'#c026d3',on:'#3b0a45'}},
  emerald:{label:'Изумрудный',light:{ac:'#059669',ac2:'#10b981',on:'#ffffff'},dark:{ac:'#34d399',ac2:'#10b981',on:'#04301f'}},
  red:{label:'Красный',light:{ac:'#dc2626',ac2:'#f0564a',on:'#ffffff'},dark:{ac:'#ff7a6b',ac2:'#f0564a',on:'#3d0a08'}},
  orange:{label:'Оранжевый',light:{ac:'#ea580c',ac2:'#f59e0b',on:'#ffffff'},dark:{ac:'#ffb020',ac2:'#f97316',on:'#3a1e00'}},
  yellow:{label:'Жёлтый',light:{ac:'#d99a00',ac2:'#f5c400',on:'#3a2c00'},dark:{ac:'#ffd84d',ac2:'#f5b800',on:'#332600'}},
  blue:{label:'Синий',light:{ac:'#2563eb',ac2:'#4c9aff',on:'#ffffff'},dark:{ac:'#6cb2ff',ac2:'#3b82f6',on:'#0a2a52'}},
  pink:{label:'Розовый',light:{ac:'#db2777',ac2:'#f472b6',on:'#ffffff'},dark:{ac:'#ff8fb5',ac2:'#ec4899',on:'#3d0a20'}}
};
const ACCENT_IDS=Object.keys(ACCENTS);
function migrate(raw){
  const S={...DEFAULTS,...(raw||{})};
  S.days=(raw&&raw.days&&typeof raw.days==='object')?raw.days:{};
  S.mine=Array.isArray(raw&&raw.mine)?raw.mine:[];
  S.fav=Array.isArray(raw&&raw.fav)?raw.fav:[];
  S.recent=Array.isArray(raw&&raw.recent)?raw.recent:[];
  S.goals={...DEFAULTS.goals,...((raw&&raw.goals)||{})};
  K.forEach(x=>{if(!(S.goals[x]>0))S.goals[x]=DEFAULTS.goals[x]});
  const ap={...DEFAULTS.appearance,...((raw&&raw.appearance)||{})};
  if(raw&&raw.theme&&(!raw.appearance||!raw.appearance.mode))ap.mode=raw.theme;
  if(!['auto','light','dark'].includes(ap.mode))ap.mode='auto';
  if(!ACCENT_IDS.includes(ap.accent)&&ap.accent!=='custom')ap.accent='violet';
  if(!/^#[0-9a-f]{6}$/i.test(ap.custom||''))ap.custom='#8b5cf6';
  S.appearance=ap;S.theme=ap.mode;
  S.profile={...DEFAULTS.profile,...((raw&&raw.profile)||{})};
  S.usda=String((raw&&raw.usda)||'');
  S.backup=String((raw&&raw.backup)||'');
  S.v=1; /* экспорт остаётся v1: старые версии читают такие копии */
  return S;
}
let S=migrate(null);
let db=null,today=iso(new Date()),day=today,tab=0,profPage=null;
let meal=0,basket=[],found=[],sel=null,edit=null;
let statPeriod='week',statDay=today,statMetric='k';
let last='',timer=null,oldPct=0;
const esc=s=>String(s).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt()+';');
const num=s=>{s=String(s).trim().replace(',','.');return /^(\d+\.?\d*|\.\d+)$/.test(s)?Math.min(+s,1e5):0};
const r=x=>{const v=Math.round((+x||0)*10)/10;return Number.isInteger(v)?String(v):v.toLocaleString('ru')};
const fmtDate=s=>{const d=new Date(s+'T12:00');return d.getDate()+' '+MONTHS_RU[d.getMonth()]};
const fmtDateFull=s=>{const d=new Date(s+'T12:00');return d.toLocaleDateString('ru',{weekday:'long',day:'numeric',month:'long'})};
const name=p=>esc(String(p.n||'').replace(/( [a-z][a-z ]*)$/i,''));
const sum=a=>a.reduce((t,e)=>{const g=+e.g||0;K.forEach(x=>t[x]+=(+e[x]||0)*g/100);return t},{k:0,p:0,f:0,c:0});
const list=(d=day)=>S.days[d]||[];
const macros=t=>`Б ${r(t.p)} · Ж ${r(t.f)} · У ${r(t.c)}`;
const unit=p=>p.u||(/^(напиток|алкоголь|сок|молоко|кефир|чай|кофе|вода)(?![а-я])/i.test(p.n||'')&&!/сух|порош|сгущ|концентр/i.test(p.n||'')?'мл':'г');
const lastq=p=>S.recent.find(x=>x.n==p.n)?.q;
function save(){
  if(!db)return;
  try{const tx=db.transaction('kv','readwrite');tx.objectStore('kv').put(S,'s');
    tx.onerror=tx.onabort=()=>alertDlg('Не удалось сохранить данные','Проверьте, что браузеру разрешено хранить данные, и попробуйте ещё раз.');}catch(e){}
}
const btn=(a,t,i='',c='')=>`<button data-a="${a}" data-i="${i}"${c?` class="${c}"`:''}>${t}</button>`;
const mark=()=>{S.backup=iso(new Date());save()};
const anim=x=>{if(REDUCED())return;const v=$('#v');if(v&&v.animate)v.animate([{opacity:.35,transform:`translateX(${x}px)`},{opacity:1,transform:'none'}],{duration:240,easing:'cubic-bezier(.2,.8,.2,1)'})};
const pageIn=()=>{const v=$('#v');v.classList.remove('page-in');void v.offsetWidth;v.classList.add('page-in')};

/* ————— акцентные цвета ————— */
const hexRgb=h=>{const m=/^#?([0-9a-f]{6})$/i.exec(h||'');if(!m)return[124,92,252];const v=parseInt(m[1],16);return[(v>>16)&255,(v>>8)&255,v&255]};
const rgbStr=(c,a=1)=>a>=1?`rgb(${c[0]},${c[1]},${c[2]})`:`rgba(${c[0]},${c[1]},${c[2]},${a})`;
const rgbHex=c=>'#'+c.map(x=>Math.max(0,Math.min(255,Math.round(x))).toString(16).padStart(2,'0')).join('');
const mixRgb=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t);
const lum=c=>{const f=v=>{v/=255;return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4)};return 0.2126*f(c[0])+0.7152*f(c[1])+0.0722*f(c[2])};
function accentPalette(){
  const ap=S.appearance,dark=isDark();
  if(ap.accent==='custom'){
    let base=hexRgb(ap.custom);
    if(dark&&lum(base)<0.16)base=mixRgb(base,[255,255,255],0.28); /* слишком тёмный на тёмном фоне не виден */
    const ac2=mixRgb(base,[255,255,255],lum(base)>0.35?0.12:0.18);
    const on=lum(base)>0.42?[26,20,8]:[255,255,255];
    return{ac:base,ac2,on};
  }
  const p=ACCENTS[ap.accent]||ACCENTS.violet,v=dark?p.dark:p.light;
  return{ac:hexRgb(v.ac),ac2:hexRgb(v.ac2),on:hexRgb(v.on)};
}
function isDark(){const m=S.appearance.mode;return m==='dark'||(m==='auto'&&matchMedia('(prefers-color-scheme:dark)').matches)}
function applyAppearance(){
  const dark=isDark(),root=document.documentElement;
  root.classList.toggle('dark',dark);
  const pal=accentPalette(),st=root.style;
  st.setProperty('--ac',rgbHex(pal.ac));
  st.setProperty('--ac2',rgbHex(pal.ac2));
  st.setProperty('--on-ac',rgbHex(pal.on));
  st.setProperty('--ac-soft',rgbStr(pal.ac,dark?0.2:0.13));
  st.setProperty('--ac-glow',rgbStr(pal.ac,dark?0.32:0.26));
  st.setProperty('--ac-ring',rgbStr(pal.ac,0.45));
  const meta=$('meta[name=theme-color]');if(meta)meta.content=dark?'#08090c':'#f4f4f6';
  S.theme=S.appearance.mode;
}
const chev=`<svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>`;
const svgCheck=`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 12.5l5 5 10-11"/></svg>`;

/* ————— диалоги вместо confirm/prompt/alert ————— */
let dlgResolve=null,dlgWithInput=false;
function dlgOpen({title,text='',ok='ОК',cancel='Отмена',danger=false,input=false,prefill='',placeholder=''}){
  return new Promise(res=>{
    dlgResolve=res;dlgWithInput=input;
    $('#dlgT').textContent=title;
    $('#dlgX').textContent=text;$('#dlgX').style.display=text?'block':'none';
    const inp=$('#dlgIn');inp.hidden=!input;inp.value=prefill;inp.placeholder=placeholder;
    if(input)setTimeout(()=>{inp.focus();inp.select()},60);
    const okB=$('#dlgOk');okB.textContent=ok;
    okB.className='btn '+(danger?'btn-danger':'btn-pri');
    okB.style.width='';
    const cnB=$('#dlgCancel');cnB.style.display=cancel?'':'none';cnB.textContent=cancel;
    $('#dlg').hidden=false;
  });
}
function dlgClose(val){
  $('#dlg').hidden=true;
  const res=dlgResolve;dlgResolve=null;
  if(res)res(val);
}
const alertDlg=(title,text='')=>dlgOpen({title,text,ok:'Понятно',cancel:''});
const confirmDlg=(title,text='',ok='Удалить',danger=true)=>dlgOpen({title,text,ok,cancel:'Отмена',danger});
const promptDlg=(title,placeholder='')=>dlgOpen({title,ok:'Сохранить',cancel:'Отмена',input:true,placeholder});
$('#dlgOk').addEventListener('click',()=>dlgClose(dlgWithInput?$('#dlgIn').value.trim():(dlgResolve?true:false)&&true));
$('#dlgCancel').addEventListener('click',()=>dlgClose(dlgWithInput?null:false));
$('#dlgIn').addEventListener('keydown',e=>{if(e.key==='Enter')dlgClose(e.target.value.trim())});
$('#dlg').addEventListener('click',e=>{if(e.target.id==='dlg')dlgClose(dlgWithInput?null:false)});

/* ————— спидометр КБЖУ ————— */
let gaugeRAF=null,gaugeShown={k:0,p:0,f:0,c:0},gaugeShownKcal=0,lastGauge=null;
const GAUGE_R={k:134,p:108,f:88,c:68};
function gaugeHTML(t,G){
  const cx=170,cy=170,sweep=240,start=150;
  const C=r=>2*Math.PI*r;
  const trackLen=r=>C(r)*sweep/360;
  const ring=(key,r,stroke,grad)=>{
    const tl=trackLen(r);
    return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="var(--fill)" stroke-width="${stroke}" stroke-linecap="round" stroke-dasharray="${tl} ${C(r)-tl}"/>
    <circle class="gauge-prog" data-ring="${key}" cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${grad}" stroke-width="${stroke}" stroke-linecap="round" stroke-dasharray="0 ${C(r)}"/>`;
  };
  let ticks='';
  for(let a=start;a<=start+sweep;a+=20){
    const rad=a*Math.PI/180,major=(a-start)%60===0;
    const r1=major?150:153,r2=158;
    ticks+=`<line x1="${(cx+r1*Math.cos(rad)).toFixed(1)}" y1="${(cy+r1*Math.sin(rad)).toFixed(1)}" x2="${(cx+r2*Math.cos(rad)).toFixed(1)}" y2="${(cy+r2*Math.sin(rad)).toFixed(1)}" stroke="var(--sep-strong)" stroke-width="${major?2.4:1.6}" stroke-linecap="round"/>`;
  }
  const overK=t.k>G.k;
  const frac=x=>Math.max(0,Math.min(1,x));
  const targets={k:frac(t.k/(G.k||1)),p:frac(t.p/(G.p||1)),f:frac(t.f/(G.f||1)),c:frac(t.c/(G.c||1))};
  const left=Math.round(G.k-t.k),pct=G.k?Math.round(t.k/G.k*100):0;
  const legendRow=(x,col)=>{const l=G[x]-t[x],over=l<0;
    return `<div class="legend-row"><span class="dot" style="background:${col}"></span><span class="legend-name">${N[x]}</span><span class="legend-val">${r(t[x])} <small>из ${r(G[x])} г</small></span><span class="legend-rest${over?' over':''}">${over?'превышение на ':'осталось '}<b>${r(Math.abs(l))} г</b></span></div>`};
  const h=`<div class="glass card gauge-card rise" style="--i:0" id="gaugeCard">
    <div class="gauge-wrap gauge-pop">
      <svg viewBox="0 0 340 340" role="img" aria-label="Калории и БЖУ за день">
        <defs>
          <linearGradient id="gK" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="var(--ac)"/><stop offset="1" stop-color="var(--ac2)"/></linearGradient>
          <linearGradient id="gKover" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#ff8a5c"/><stop offset="1" stop-color="var(--bad)"/></linearGradient>
          <linearGradient id="gP" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7db1ff"/><stop offset="1" stop-color="#3b74e0"/></linearGradient>
          <linearGradient id="gF" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#ffc46b"/><stop offset="1" stop-color="#ee8f1c"/></linearGradient>
          <linearGradient id="gC" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#cf9ef5"/><stop offset="1" stop-color="#9b5de0"/></linearGradient>
        </defs>
        <g transform="rotate(${start} ${cx} ${cy})">
          ${ring('k',GAUGE_R.k,15,overK?'url(#gKover)':'url(#gK)')}
          ${ring('p',GAUGE_R.p,9,'url(#gP)')}
          ${ring('f',GAUGE_R.f,9,'url(#gF)')}
          ${ring('c',GAUGE_R.c,9,'url(#gC)')}
        </g>
        ${ticks}
      </svg>
      <div class="gauge-center">
        <div class="gauge-kcal${overK?' over':''}" id="gaugeNum">${Math.abs(left)}</div>
        <div class="gauge-lab">${overK?'ккал сверх дневной цели':'ккал осталось сегодня'}</div>
        <div class="gauge-sub">${Math.round(t.k)} из ${r(G.k)} ккал</div>
        <div class="gauge-pct${overK?' over':''}">${pct}% цели</div>
      </div>
    </div>
    <div class="legend">${legendRow('p',MACRO_COL.p)}${legendRow('f',MACRO_COL.f)}${legendRow('c',MACRO_COL.c)}</div>
  </div>
`;
  lastGauge={t:{...t},G:{...G},targets};
  return h;
}
/* Анимация дуг и счётчика от текущих к целевым значениям */
function animateGauge(data){
  if(!data)return;
  const {targets,t,G}=data;
  const els={};K.forEach(x=>els[x]=document.querySelector(`[data-ring="${x}"]`));
  const numEl=$('#gaugeNum'),card=$('#gaugeCard');
  if(!els.k){gaugeShown={...targets};gaugeShownKcal=t.k;return}
  const from={...gaugeShown},to={...targets},fromK=gaugeShownKcal,toK=t.k;
  const C=r=>2*Math.PI*r,tl=r=>C(r)*240/360;
  const drawP=p=>{
    const f={};K.forEach(x=>f[x]=from[x]+(to[x]-from[x])*p);
    K.forEach(x=>{if(els[x]){els[x].setAttribute('stroke-dasharray',`${(tl(GAUGE_R[x])*Math.max(0,f[x])).toFixed(1)} ${C(GAUGE_R[x])}`);els[x].style.strokeOpacity=f[x]<0.004?'0':'1'}});
    if(numEl){const curK=fromK+(toK-fromK)*p;numEl.textContent=Math.abs(Math.round(G.k-curK));numEl.classList.toggle('over',curK>G.k)}
  };
  if(REDUCED()){drawP(1);gaugeShown={...to};gaugeShownKcal=toK;return}
  if(gaugeRAF)cancelAnimationFrame(gaugeRAF);
  const t0=performance.now(),dur=750;
  const step=now=>{
    const p=Math.min(1,(now-t0)/dur),e=1-Math.pow(1-p,3);
    drawP(e);
    if(p<1)gaugeRAF=requestAnimationFrame(step);
    else{
      gaugeShown={...to};gaugeShownKcal=toK;
      if(card&&toK>=G.k&&G.k>0&&toK>0){card.classList.remove('flash-goal');void card.offsetWidth;card.classList.add('flash-goal')}
    }
  };
  gaugeRAF=requestAnimationFrame(step);
}

/* ————— дневник ————— */
function entryRow(e){
  const et=sum([e]);
  return `<button class="entry" data-a="ent" data-i="${e.id}" aria-label="Изменить: ${esc(e.n)}">
    <span style="min-width:0"><span class="entry-name">${name(e)}</span><span class="entry-sub">${r(e.g)} ${e.u||unit(e)} · ${macros(et)}</span></span>
    <span class="entry-kcal">${Math.round(et.k)}<small>ккал</small></span></button>`;
}
function renderDiary(){
  const t=sum(list()),G=S.goals;
  const dLabel=fmtDate(day),wd=new Date(day+'T12:00').toLocaleDateString('ru',{weekday:'long'});
  const monday=shift(day,-(new Date(day+'T12:00').getDay()+6)%7);
  const week=[0,1,2,3,4,5,6].map(i=>{const x=shift(monday,i),o=new Date(x+'T12:00');
    return btn('go',`<small>${o.toLocaleDateString('ru',{weekday:'short'})}</small><b>${o.getDate()}</b><span class="wdot"></span>`,x,(x==day?'on ':'')+(list(x).length?'has':''))}).join('');
  let h=`<div class="topbar rise" style="--i:0">
      ${btn('day','<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round"><path d="M15 5l-7 7 7 7"/></svg>',-1,'ibtn')}
      <div class="date-label"><label class="dt" title="Выбрать дату">${dLabel}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg><input type="date" id="dp" value="${day}" aria-label="Выбрать дату"></label></div>
      ${btn('day','<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round"><path d="M9 5l7 7-7 7"/></svg>',1,'ibtn')}
    </div>
    <div class="week rise" style="--i:1">${week}</div>
    ${day!=today?`<div style="text-align:center"><button class="btn btn-ghost btn-sm today-btn" data-a="today">Сегодня</button></div>`:''}
    <p class="m" style="text-align:center;font-size:13px;font-weight:600;margin:2px 0 0;text-transform:capitalize">${wd}</p>`;
  h+=gaugeHTML(t,G);
  M.forEach((m,i)=>{
    const a=list().filter(e=>e.meal==i),mt=sum(a);
    const prevDay=Object.keys(S.days).filter(d=>d<day&&list(d).some(e=>e.meal==i)).sort().pop();
    h+=`<section class="glass meal-card rise" style="--i:${i+2}" aria-label="${m}">
      <div class="meal-head"><h2>${m}</h2><span class="meal-kcal">${Math.round(mt.k)}<small>ккал</small></span>${btn('add','<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',i,'ibtn ibtn-accent')}</div>
      ${a.map(entryRow).join('')}
      ${!a.length&&prevDay?`<button class="btn btn-ghost repeat-btn" data-a="rep" data-i="${i}">↺ Повторить ${fmtDate(prevDay)}</button>`:''}
      ${!a.length&&!prevDay?'<p class="m" style="padding:4px 2px 10px;font-size:13.5px">Пока пусто — нажмите +, чтобы добавить.</p>':''}
    </section>`;
  });
  if(list(shift(day,-1)).length)h+=`<button class="btn btn-ghost btn-block rise" style="--i:7" data-a="copy">Скопировать вчерашний день</button>`;
  return h;
}

/* ————— статистика ————— */
const daySum=d=>sum(list(d));
const hasDay=d=>list(d).length>0;
const avgKey=(ds,x)=>{const l=ds.filter(hasDay);return l.length?l.reduce((a,d)=>a+daySum(d)[x],0)/l.length:0};
const totalKey=(ds,x)=>ds.reduce((a,d)=>a+daySum(d)[x],0);
const goalHitK=d=>{if(!hasDay(d))return false;const k=daySum(d).k,g=S.goals.k;return k>=g*0.9&&k<=g*1.1};
function macroAvgRows(ds){
  return ['p','f','c'].map(x=>{
    const a=avgKey(ds,x),g=S.goals[x],pct=g?Math.min(100,a/g*100):0,over=a>g;
    return `<div class="macro-stat-row"><div class="ms-top"><span class="dot" style="background:${MACRO_COL[x]}"></span><b>${N[x]}</b><span class="m" style="font-size:12.5px">цель ${r(g)} г</span><span class="ms-val">${r(a)} <small class="m">г / день</small></span></div><div class="mini-bar"><i style="width:${pct}%;background:${over?'var(--bad)':MACRO_COL[x]}"></i></div></div>`;
  }).join('');
}
function barChart(ds,metric){
  const G=S.goals,vals=ds.map(d=>daySum(d)[metric]),goal=G[metric];
  const max=Math.max(goal*1.15,...vals,1);
  const unit=metric=='k'?'ккал':'г';
  const long=ds.length>14;
  const bars=ds.map((d,i)=>{
    const v=vals[i],h=Math.max(1.5,v/max*100);
    const lab=`${fmtDate(d)}: ${r(v)} ${unit}`;
    return `<button class="bcol${d==today?' today':''}${metric=='k'&&goalHitK(d)?' hit':''}" data-a="bar" data-i="${esc(lab)}" aria-label="${esc(lab)}"><i style="height:${h}%;animation-delay:${(i%14)*28}ms"></i></button>`;
  }).join('');
  const lab=long
    ?`<span>${new Date(ds[0]+'T12:00').getDate()} ${MONTHS_RU[new Date(ds[0]+'T12:00').getMonth()].slice(0,3)}</span><span>сегодня</span>`
    :ds.map(d=>`<span>${new Date(d+'T12:00').toLocaleDateString('ru',{weekday:'short'})}</span>`).join('');
  return `<div class="chart-wrap glass rise" style="--i:2">
    <div class="chart-head"><span class="c-val">${r(avgKey(ds,metric))}</span><span class="m">${unit} в день · цель ${r(goal)} ${unit}</span></div>
    <div class="chart"><div class="goal-line" style="bottom:${goal/max*100}%"><span>цель</span></div>${bars}</div>
    <div class="chart-lab">${lab}</div>
    <p id="bi" class="m" style="margin-top:10px;font-size:13px" aria-live="polite">Нажмите на столбец, чтобы увидеть значение дня</p>
  </div>`;
}
function emptyState(title,text,btnHtml=''){
  return `<div class="glass empty rise" style="--i:2"><div class="e-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg></div><h3>${title}</h3><p>${text}</p>${btnHtml}</div>`;
}
function renderStats(){
  const seg=`<div class="seg" role="tablist" aria-label="Период">
    ${[['day','День'],['week','Неделя'],['month','Месяц']].map(([v,l])=>`<button data-a="sper" data-i="${v}" class="${statPeriod==v?'on':''}" role="tab" aria-selected="${statPeriod==v}">${l}</button>`).join('')}</div>`;
  let h=`<h1>Статистика</h1>${seg}`;
  if(statPeriod==='day'){
    const t=daySum(statDay),G=S.goals,pct=G.k?Math.round(t.k/G.k*100):0,over=t.k>G.k;
    const left=Math.round(Math.abs(G.k-t.k));
    h+=`<div class="topbar rise" style="--i:1">
      ${btn('sday','<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round"><path d="M15 5l-7 7 7 7"/></svg>',-1,'ibtn')}
      <div class="date-label" style="font-size:18px"><label class="dt">${fmtDate(statDay)}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg><input type="date" id="sdp" value="${statDay}" aria-label="Выбрать дату"></label></div>
      ${btn('sday','<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round"><path d="M9 5l7 7-7 7"/></svg>',1,'ibtn')}
    </div>
    <div class="tiles">
      <div class="glass tile-stat rise" style="--i:2"><div class="t-lab">Калории за день</div><div class="t-val">${Math.round(t.k)} <small>ккал</small></div><div class="t-sub">${over?'+':''}${over?left+' сверх цели':left+' до цели'} · ${pct}%</div></div>
      <div class="glass tile-stat rise" style="--i:3"><div class="t-lab">Записей</div><div class="t-val">${list(statDay).length}</div><div class="t-sub">${goalHitK(statDay)?'Цель дня достигнута':'норма 90–110% цели'}</div></div>
    </div>
    <div class="glass group" style="padding:6px 0">
      ${['p','f','c'].map(x=>{const l=G[x]-t[x],o=l<0;return `<div class="macro-stat-row"><div class="ms-top"><span class="dot" style="background:${MACRO_COL[x]}"></span><b>${N[x]}</b><span class="m" style="font-size:12.5px">цель ${r(G[x])} г</span><span class="ms-val">${r(t[x])} <small class="m">г</small></span></div><div class="mini-bar"><i style="width:${Math.min(100,t[x]/G[x]*100||0)}%;background:${o?'var(--bad)':MACRO_COL[x]}"></i></div><div class="m" style="font-size:12px;margin-top:5px">${o?'превышение на '+r(Math.abs(l))+' г':'осталось '+r(l)+' г'}</div></div>`}).join('')}
    </div>`;
    if(hasDay(statDay)){
      h+=`<div class="sec-title">По приёмам пищи</div><div class="glass group">${M.map((m,i)=>{const a=list(statDay).filter(e=>e.meal==i);if(!a.length)return'';const mt=sum(a);return `<div class="stat-row"><span><span class="s-date">${m}</span><span class="s-sub">${a.length} зап. · ${macros(mt)}</span></span><span class="s-val">${Math.round(mt.k)}<span class="s-sub">ккал</span></span></div>`}).join('')}</div>`;
    }else{
      h+=emptyState('За этот день нет записей','Когда появятся записи в дневнике, здесь будут калории, БЖУ и разбивка по приёмам пищи.',`<button class="btn btn-ghost" data-a="gotoadd">Добавить еду</button>`);
    }
    return h;
  }
  const metricChips=`<div class="chips" style="margin:2px 0 0">${K.map(x=>`<button data-a="smet" data-i="${x}" class="${statMetric==x?'on':''}">${N[x]}</button>`).join('')}</div>`;
  if(statPeriod==='week'){
    const ds=[...Array(7)].map((_,i)=>shift(today,i-6));
    const logged=ds.filter(hasDay),hits=ds.filter(goalHitK).length;
    h+=metricChips+barChart(ds,statMetric)+`
    <div class="tiles">
      <div class="glass tile-stat rise" style="--i:3"><div class="t-lab">Всего за неделю</div><div class="t-val">${Math.round(totalKey(ds,'k'))} <small>ккал</small></div><div class="t-sub">7 дней · ${totalKey(ds,'k')>0?'цель недели '+r(S.goals.k*7)+' ккал':''}</div></div>
      <div class="glass tile-stat rise" style="--i:4"><div class="t-lab">В среднем</div><div class="t-val">${Math.round(avgKey(ds,'k'))} <small>ккал / день</small></div><div class="t-sub">по дням с записями (${logged.length} из 7)</div></div>
      <div class="glass tile-stat rise" style="--i:5"><div class="t-lab">Дней в цели</div><div class="t-val">${hits} <small>из ${logged.length}</small></div><div class="t-sub">калории в пределах ±10%</div></div>
      <div class="glass tile-stat rise" style="--i:6"><div class="t-lab">Лучший день</div><div class="t-val">${logged.length?Math.round(Math.max(...logged.map(d=>daySum(d).k))):0} <small>ккал</small></div><div class="t-sub">${logged.length?fmtDate(logged.reduce((b,d)=>daySum(d).k>=daySum(b).k?d:b,logged[0])):'нет данных'}</div></div>
    </div>
    <div class="sec-title">БЖУ в среднем за день</div>
    <div class="glass group" style="padding:6px 0">${macroAvgRows(ds)}</div>
    <div class="sec-title">Каждый день</div>
    <div class="glass group">${logged.length?ds.map(d=>{const t=daySum(d),hit=goalHitK(d);return `<div class="stat-row"><span><span class="s-date">${new Date(d+'T12:00').toLocaleDateString('ru',{weekday:'short',day:'numeric'})}</span><span class="s-sub">${hasDay(d)?macros(t):'нет записей'}</span></span><span class="s-val">${hasDay(d)?Math.round(t.k)+' ккал':'—'}</span>${hit?`<span class="check-ok" title="Цель достигнута">${svgCheck}</span>`:hasDay(d)?`<span class="check-none" title="Вне диапазона цели">–</span>`:`<span class="check-none">·</span>`}</div>`}).join(''):''}</div>
    ${logged.length?'':'<p class="note">Записи появятся здесь после добавления еды в дневник.</p>'}`;
    return h;
  }
  /* месяц: последние 30 дней + сравнение с предыдущими 30 */
  const ds=[...Array(30)].map((_,i)=>shift(today,i-29));
  const prev=[...Array(30)].map((_,i)=>shift(today,i-59));
  const logged=ds.filter(hasDay),avgNow=avgKey(ds,'k'),avgPrev=avgKey(prev,'k');
  const delta=avgPrev>0?Math.round((avgNow-avgPrev)/avgPrev*100):null;
  const blocks=[0,1,2,3].map(b=>[...Array(7)].map((_,i)=>shift(today,-(b*7+(6-i)))));
  h+=metricChips+barChart(ds,statMetric)+`
  <div class="tiles">
    <div class="glass tile-stat rise" style="--i:3"><div class="t-lab">В среднем за день</div><div class="t-val">${Math.round(avgNow)} <small>ккал</small></div><div class="t-sub">по дням с записями · ${logged.length} из 30</div></div>
    <div class="glass tile-stat rise" style="--i:4"><div class="t-lab">Всего за 30 дней</div><div class="t-val">${Math.round(totalKey(ds,'k'))} <small>ккал</small></div><div class="t-sub">${delta==null?'нет данных за прошлый месяц':`к прошлому месяцу: ${delta>0?'+':''}${delta}%`}</div></div>
    <div class="glass tile-stat rise" style="--i:5"><div class="t-lab">Дней в цели</div><div class="t-val">${ds.filter(goalHitK).length} <small>из ${logged.length}</small></div><div class="t-sub">калории в пределах ±10%</div></div>
    <div class="glass tile-stat rise" style="--i:6"><div class="t-lab">Тренд БЖУ</div><div class="t-val" style="font-size:19px;padding-top:5px">${delta==null?'—':delta>0?'рост калорий':delta<0?'снижение калорий':'без изменений'}</div><div class="t-sub">${avgPrev?`среднее было ${Math.round(avgPrev)} ккал`:'недостаточно данных'}</div></div>
  </div>
  <div class="sec-title">БЖУ в среднем за день</div>
  <div class="glass group" style="padding:6px 0">${macroAvgRows(ds)}</div>
  <div class="sec-title">Недели месяца</div>
  <div class="glass group">${blocks.map((bd,b)=>{
    const a=avgKey(bd,'k'),older=blocks[b+1]||[...Array(7)].map((_,i)=>shift(today,-(28+(6-i))));
    const ao=avgKey(older,'k'),dd=ao>0&&a>0?Math.round((a-ao)/ao*100):null;
    const lab=b==0?'Последняя неделя':b==1?'Неделю назад':b==2?'2 недели назад':'3 недели назад';
    return `<div class="stat-row"><span><span class="s-date">${lab}</span><span class="s-sub">${fmtDate(bd[0])} — ${fmtDate(bd[6])} · ${bd.filter(hasDay).length} дн. с записями</span></span>${dd!=null?`<span class="delta ${dd<0?'good':dd>0?'bad':'flat'}">${dd>0?'▲ +'+dd+'%':dd<0?'▼ '+dd+'%':'0%'}</span>`:''}<span class="s-val">${a?Math.round(a)+' ккал':'—'}<span class="s-sub">в день</span></span></div>`;
  }).join('')}</div>
  <p class="note">Средние значения считаются по дням с записями. Данные берутся из вашего дневника за всё время хранения.</p>`;
  return h;
}

/* ————— профиль ————— */
const tile=(cls,path)=>`<span class="tile ${cls}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg></span>`;
function profBack(title){
  return `<div class="back-row">${btn('profback','<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>Профиль')}</div><div class="page-title">${title}</div>`;
}
function renderProfile(){
  const P=S.profile,G=S.goals,ap=S.appearance;
  if(profPage==='personal'){
    const acts=[['sedentary','Сидячая · 1.2','Почти без движения, сидячая работа'],['light','Лёгкая · 1.375','Лёгкие тренировки 1–3 раза в неделю'],['moderate','Умеренная · 1.55','Тренировки 3–5 раз в неделю'],['active','Активная · 1.725','Тренировки 6–7 раз в неделю'],['athlete','Очень активная · 1.9','Ежедневные тяжёлые тренировки или физическая работа']];
    return profBack('Личные данные')+`<div class="glass card rise" style="--i:1;padding-top:8px">
      <label class="field"><span>Имя</span><input class="inp" data-pf="name" placeholder="Как к вам обращаться" value="${esc(P.name||'')}" autocomplete="name"></label>
      <label class="field"><span>Пол</span><select class="inp" data-pf="sex">
        <option value="" ${!P.sex?'selected':''}>Не указан</option>
        <option value="female" ${P.sex=='female'?'selected':''}>Женский</option>
        <option value="male" ${P.sex=='male'?'selected':''}>Мужской</option></select></label>
      <div class="form-grid">
        <label class="field"><span>Возраст, лет</span><input class="inp" data-pf="age" inputmode="numeric" placeholder="30" value="${esc(P.age??'')}"></label>
        <label class="field"><span>Рост, см</span><input class="inp" data-pf="height" inputmode="decimal" placeholder="175" value="${esc(P.height??'')}"></label>
      </div>
      <label class="field"><span>Вес, кг</span><input class="inp" data-pf="weight" inputmode="decimal" placeholder="70" value="${esc(P.weight??'')}"></label>
      <label class="field"><span>Уровень активности</span><select class="inp" data-pf="activity">${acts.map(([v,l])=>`<option value="${v}" ${P.activity==v?'selected':''}>${l}</option>`).join('')}</select></label>
      <p class="m" style="font-size:13px;line-height:1.55;margin:6px 2px 14px">${acts.find(a=>a[0]==P.activity)?.[2]||''} Данные нужны только для расчёта нормы — они остаются на устройстве.</p>
      <button class="btn btn-pri" data-a="calcgoal">Рассчитать дневную цель</button>
      <p class="note">Расчёт по формуле Миффлина — Сан Жеора с коэффициентом активности. Результат попадёт в «Цели питания», где его можно поправить вручную.</p>
    </div>`;
  }
  if(profPage==='goals'){
    const kcal19=Math.round(4*G.p+9*G.f+4*G.c);
    const row=(x,lab,unitTag)=>`<div class="goal-row"><span class="g-lab">${lab}<small class="m">в день</small></span><input class="inp inp-num" data-g="${x}" inputmode="decimal" value="${G[x]}" aria-label="${lab}"><span class="unit-tag">${unitTag}</span></div>`;
    return profBack('Цели питания')+`
    <div class="glass group" style="padding:4px 0">${row('k','Калории','ккал')}${row('p','Белки','г')}${row('f','Жиры','г')}${row('c','Углеводы','г')}</div>
    <p class="note">По целям БЖУ выходит примерно <b>${kcal19} ккал</b>. Значения сохраняются автоматически при изменении.</p>
    <div class="sec-title">Распределение калорий</div>
    <div class="chips">${[['30,30,40','Сбалансированно'],['35,25,40','Больше белка'],['25,35,40','Больше жиров'],['20,30,50','Больше углеводов']].map(([v,l])=>`<button data-a="split" data-i="${v}">${l}</button>`).join('')}</div>
    <p class="note">Быстро пересчитает БЖУ от вашей цели калорий в указанной пропорции.</p>`;
  }
  if(profPage==='appearance'){
    const modes=[['auto','Система'],['light','Светлая'],['dark','Тёмная']];
    const pal=accentPalette();
    const sw=(id,css)=>`<button class="sw${ap.accent==id?' on':''}" data-a="accent" data-i="${id}" style="color:${ACCENTS[id].light.ac}" aria-label="${ACCENTS[id].label}"><span class="sw-dot" style="background:${css}">${svgCheck}</span>${ACCENTS[id].label}</button>`;
    return profBack('Внешний вид')+`
    <div class="sec-title">Режим</div>
    <div class="seg">${modes.map(([v,l])=>`<button data-a="appmode" data-i="${v}" class="${ap.mode==v?'on':''}">${l}</button>`).join('')}</div>
    <div class="sec-title">Акцентный цвет</div>
    <div class="glass"><div class="swatches">
      ${ACCENT_IDS.map(id=>sw(id,`linear-gradient(140deg,${ACCENTS[id].light.ac},${ACCENTS[id].light.ac2})`)).join('')}
      <label class="sw sw-custom${ap.accent=='custom'?' on':''}" style="color:${esc(ap.custom)}"><span class="sw-dot"><input type="color" id="customAc" value="${esc(ap.custom)}" aria-label="Свой цвет">${svgCheck}</span>Свой цвет</label>
    </div>
    <p class="note" style="padding:0 18px 16px">Выбран: <b>${ap.accent=='custom'?('свой · '+ap.custom.toUpperCase()):ACCENTS[ap.accent].label}</b>. Цвет применяется к кнопкам, дугам спидометра, графикам и навигации в обеих темах.</p></div>
    <div class="glass preview-card">
      <h3>Предпросмотр</h3>
      <div class="prev-bar"><i></i></div>
      <button class="btn btn-pri" data-a="noop">Пример кнопки</button>
    </div>
    <p class="note">Режим «Система» следует настройке тёмной темы iOS. Тёмная тема построена на глубоком чёрном фоне, светлая — на мягком нейтральном.</p>`;
  }
  if(profPage==='foods'){
    return profBack('Мои продукты')+`
    ${S.mine.length?`<div class="glass group">${S.mine.map((p,i)=>`<div class="grow"><span style="min-width:0"><span class="g-label" style="overflow-wrap:anywhere">${name(p)}</span><span class="g-sub">${p.items?'Рецепт':Math.round(p.k)+' ккал · Б '+r(p.p)+' · Ж '+r(p.f)+' · У '+r(p.c)+' на 100 '+unit(p)}</span></span><span style="margin-left:auto;display:flex;gap:7px;flex:none">${p.items?'':btn('edm','Изменить',i,'mini-btn')}${btn('delm','Удалить',i,'mini-btn danger')}</span></div>`).join('')}</div>
    <p class="note">Чтобы изменить рецепт, откройте его из поиска, поправьте граммы ингредиентов и сохраните под тем же названием из корзины.</p>`
    :emptyState('Своих продуктов пока нет','Создавайте продукты и рецепты через кнопку «+» в дневнике — они появятся здесь.',`<button class="btn btn-ghost" data-a="gotoadd">Добавить еду</button>`)}`;
  }
  if(profPage==='data'){
    return profBack('Данные и резервная копия')+`
    <div class="glass group" style="padding:6px 0">
      <button class="grow" data-a="exp">${tile('tile-blue','M12 3v12M7 10l5 5 5-5M4 21h16')}<span><span class="g-label">Сохранить копию</span><span class="g-sub">все записи, цели и настройки в JSON</span></span></button>
      <label class="grow file-btn">${tile('tile-green','M12 15V3M7 8l5-5 5 5M4 21h16')}<span><span class="g-label">Восстановить из копии</span><span class="g-sub">заменит текущие данные файлом копии</span></span><input type="file" id="imp" accept=".json,application/json"></label>
    </div>
    <p class="note">${S.backup?('Последняя копия сохранена: '+fmtDate(S.backup)+'.'):''} Копии старых версий приложения тоже подходят для восстановления.</p>
    <div class="sec-title">Онлайн-поиск</div>
    <div class="glass card" style="padding-top:8px">
      <label class="field"><span>Ключ USDA API <span class="m">(необязательно)</span></span><input class="inp" id="key" value="${esc(S.usda)}" placeholder="Только для англ. запросов в USDA" autocomplete="off"></label>
      <p class="m" style="font-size:13px;line-height:1.55;margin:2px 2px 6px">Без ключа поиск идёт через Open Food Facts. С ключом англоязычные запросы сначала пробуют USDA, а при неудаче — Open Food Facts.</p>
    </div>
    <div class="sec-title">Опасная зона</div>
    <div class="glass group"><button class="grow grow-danger" data-a="wipe">${tile('tile-red','M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13M10 11v6M14 11v6')}<span class="g-label">Удалить все данные</span></button></div>
    <p class="note">Данные хранятся только в этом браузере на этом устройстве. Очистка данных браузера удалит их, поэтому держите резервную копию.</p>`;
  }
  if(profPage==='about'){
    return profBack('О приложении')+`
    <div class="glass about-app rise" style="--i:1">
      <img src="icon-180.png" alt="Значок приложения Рацион" width="86" height="86">
      <h2>Рацион</h2>
      <p>Дневник питания с локальной базой продуктов, поиском по Open Food Facts и USDA, рецептами и статистикой. Версия 2.0</p>
    </div>
    <div class="glass group">
      <div class="grow"><span><span class="g-label">Хранение данных</span><span class="g-sub">IndexedDB на этом устройстве, без аккаунтов и серверов</span></span></div>
      <div class="grow"><span><span class="g-label">Источники продуктов</span><span class="g-sub">Open Food Facts (ODbL) и USDA FoodData Central</span></span></div>
      <div class="grow"><span><span class="g-label">Работа офлайн</span><span class="g-sub">дневник и встроенная база доступны без сети</span></span></div>
    </div>
    <p class="note">Пищевая ценность из открытых баз может содержать ошибки — проверяйте значения на упаковке для важных решений о здоровье.</p>`;
  }
  /* главная страница профиля */
  const Pname=(P.name||'').trim();
  const modeLab={auto:'Система',light:'Светлая',dark:'Тёмная'}[ap.mode];
  const acLab=ap.accent=='custom'?'Свой цвет':ACCENTS[ap.accent].label;
  const acCss=ap.accent=='custom'?ap.custom:`linear-gradient(140deg,${ACCENTS[ap.accent].light.ac},${ACCENTS[ap.accent].light.ac2})`;
  return `<h1>Профиль</h1>
  <div class="glass profile-head rise" style="--i:0">
    <div class="avatar">${Pname?esc(Pname[0].toUpperCase()):'<svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="3.6"/><path d="M4.5 20c1.4-3.4 4.2-5 7.5-5s6.1 1.6 7.5 5"/></svg>'}</div>
    <div><div class="p-name">${Pname?esc(Pname):'Мой профиль'}</div><div class="p-sub">${P.weight||P.height?`${P.weight?r(num(P.weight))+' кг · ':''}${P.height?r(num(P.height))+' см':''} · ${r(G.k)} ккал в день`:'Личные данные, цели и оформление'}</div></div>
  </div>
  <div class="sec-title">Личное</div>
  <div class="glass group">
    <button class="grow" data-a="profgo" data-i="personal">${tile('tile-blue','M12 12a4 4 0 100-8 4 4 0 000 8zM4.5 20c1.4-3.4 4.2-5 7.5-5s6.1 1.6 7.5 5')}<span><span class="g-label">Личные данные</span><span class="g-sub">${Pname?esc(Pname):'имя, возраст, рост, вес'}</span></span><span class="g-val">${chev}</span></button>
    <button class="grow" data-a="profgo" data-i="goals">${tile('tile-accent','M12 21s-7-4.6-9.3-9A5.2 5.2 0 0112 6.2 5.2 5.2 0 0121.3 12C19 16.4 12 21 12 21z')}<span><span class="g-label">Цели питания</span><span class="g-sub">калории и БЖУ на день</span></span><span class="g-val">${r(G.k)} ккал ${chev}</span></button>
  </div>
  <div class="sec-title">Оформление</div>
  <div class="glass group">
    <button class="grow" data-a="profgo" data-i="appearance">${tile('tile-pink','M12 3a9 9 0 100 18 2.2 2.2 0 002.2-2.2c0-1-.8-1.8-2.2-1.8H12a4 4 0 01-4-4c0-2.2 1.8-4 4-4 1.4 0 2.2-1 2.2-2.2C14.2 4.6 13.2 3 12 3z')}<span><span class="g-label">Внешний вид</span><span class="g-sub">тема и акцентный цвет</span></span><span class="g-val"><span class="dot" style="background:${acCss}"></span>${modeLab} · ${acLab} ${chev}</span></button>
  </div>
  <div class="sec-title">Данные</div>
  <div class="glass group">
    <button class="grow" data-a="profgo" data-i="foods">${tile('tile-orange','M4 7h16M4 12h16M4 17h10')}<span><span class="g-label">Мои продукты и рецепты</span></span><span class="g-val">${S.mine.length} ${chev}</span></button>
    <button class="grow" data-a="profgo" data-i="data">${tile('tile-gray','M12 3v12M7 10l5 5 5-5M4 21h16')}<span><span class="g-label">Резервная копия</span><span class="g-sub">${S.backup?'последняя: '+fmtDate(S.backup):'экспорт и восстановление JSON'}</span></span><span class="g-val">${chev}</span></button>
    <button class="grow" data-a="profgo" data-i="about">${tile('tile-green','M12 21a9 9 0 100-18 9 9 0 000 18zM12 11v5M12 7.8v.2')}<span><span class="g-label">О приложении</span></span><span class="g-val">${chev}</span></button>
  </div>`;
}

/* ————— главный рендер ————— */
const NAV_ICONS=[
  '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="16" rx="3.5"/><path d="M3.5 10h17M8 3v4M16 3v4M7.5 14.5h3"/></svg>',
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 20V11M12 20V4M19 20v-6M3 20h18"/></svg>',
  '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8.2" r="3.8"/><path d="M4.8 20.2c1.5-3.6 4.3-5.2 7.2-5.2s5.7 1.6 7.2 5.2"/></svg>'
];
function render(keepScroll=false){
  applyAppearance();
  const y=keepScroll?scrollY:0;
  let h=tab==0?renderDiary():tab==1?renderStats():renderProfile();
  $('#v').innerHTML=h;
  last=JSON.stringify(S.days);
  $('#nv').innerHTML=['Дневник','Статистика','Профиль'].map((l,i)=>`<button data-a="tab" data-i="${i}" class="${tab==i?'on':''}"${tab==i?' aria-current="page"':''}>${NAV_ICONS[i]}${l}</button>`).join('');
  $('#fab').hidden=tab!=0;
  if(tab==0)requestAnimationFrame(()=>animateGauge(lastGauge));
  if(keepScroll)requestAnimationFrame(()=>scrollTo(0,y));
}

/* ————— нижний лист: открытие/закрытие ————— */
let sheetFrom='search';
function openSheet(h){
  const sh=$('#sh'),box=$('#box');
  sh.classList.remove('closing');
  box.scrollTop=0;
  document.body.style.overflow='hidden';
  box.innerHTML=h;
  sh.hidden=false;
}
function closeSheet(instant=false){
  abortNet();
  const sh=$('#sh');
  document.body.style.overflow='';
  basket=[];
  if(instant||REDUCED()){sh.hidden=true;sh.classList.remove('closing');return}
  sh.classList.add('closing');
  setTimeout(()=>{sh.hidden=true;sh.classList.remove('closing')},270);
}
const close=closeSheet;

/* ————— поиск по локальной базе ————— */
function basketHTML(){
  if(!basket.length)return'';
  return `<div class="glass basket-panel">
    <h3>В корзине · ${basket.length}</h3>
    ${basket.map((e,i)=>`<div class="b-item"><span class="b-name">${name(e)}</span><input class="inp" data-b="${i}" inputmode="decimal" value="${e.g}" aria-label="Количество, ${e.u||unit(e)}" enterkeyhint="done"><span class="m" style="font-weight:600">${e.u||unit(e)}</span>${btn('rm','<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M5 5l14 14M19 5L5 19"/></svg>',i,'ibtn')}</div>`).join('')}
    <p class="b-sum" id="sum">${basketSum()}</p>
    <div class="sheet-actions" style="margin-top:10px">
      <button class="btn btn-pri" data-a="ok">Добавить в дневник</button>
      <button class="btn btn-ghost" data-a="rec">Сохранить как рецепт</button>
    </div>
  </div>`;
}
const basketSum=()=>`${Math.round(sum(basket).k)} ккал<small>${macros(sum(basket))} · ${M[meal]}</small>`;
function search(){
  sheetFrom='search';
  openSheet(`<div class="sheet-head"><h2>${M[meal]}</h2>${btn('x','<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M5 5l14 14M19 5L5 19"/></svg>','','ibtn')}</div>
  <div class="search-field"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.8-3.8"/></svg><input id="q" class="inp" type="search" placeholder="Найти продукт" aria-label="Найти продукт" enterkeyhint="search" autocomplete="off" autocapitalize="off" value="${esc(query)}"></div>
  <div class="row2" style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
    <button class="btn btn-ghost" data-a="net" id="netBtn"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.6 3.8 5.7 3.8 9S14.5 18.4 12 21c-2.5-2.6-3.8-5.7-3.8-9S9.5 5.6 12 3z"/></svg>В интернете</button>
    <button class="btn btn-ghost" data-a="new"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>Свой продукт</button>
  </div>
  <div id="st" class="net-status" aria-live="polite"></div>
  <div id="netErr"></div>
  <div id="basketBox">${basketHTML()}</div>
  <div id="sug" class="chips"></div>
  <div id="res" class="results"></div>`);
  results();
  if(netState.loading)paintNetLoading(netState);
}
function results(extra,srcLabel=''){
  const qInput=$('#q');if(!qInput)return;
  let q=norm(qInput.value||'').trim();
  const all=[...S.mine,...BASE];
  let w=q.split(/\s+/).filter(Boolean).map(stem);
  const score=p=>{const n=norm(p.n);return(n.startsWith(q)?0:(' '+n).includes(' '+q)?500:n.includes(q)?1000:2000)-(S.fav.some(x=>x.n==p.n)?500:0)-(lastq(p)?300:0)-(CORE.has(p.n)?200:0)+n.length};
  if(q&&!/[а-я]/.test(q)&&!all.some(p=>hit(norm(p.n),w))){q=norm(lay(q));w=q.split(/\s+/).filter(Boolean).map(stem)}
  if(extra){found=extra}
  else if(q){found=all.filter(p=>hit(norm(p.n),w)).map(p=>[score(p),p]).sort((a,b)=>a[0]-b[0]).map(x=>x[1])}
  else{found=[...new Map([...S.fav,...S.recent,...all].map(p=>[p.n,p])).values()].slice(0,60)}
  const sug=$('#sug');
  if(sug)sug.innerHTML=(q&&!extra?[...new Set(found.map(p=>p.n.split(/[ ,]/)[0]))]:['Курица','Гречка','Рис','Яйцо','Творог','Рыба']).slice(0,6).map(x=>btn('sug',esc(x),x)).join('');
  const res=$('#res');if(!res)return;
  const rows=found.map((p,i)=>{
    const fav=S.fav.some(x=>x.n==p.n);
    return `<div style="display:flex;align-items:center;gap:8px">
      <button class="result-row" data-a="pick" data-i="${i}" style="flex:1;min-width:0">
        <span style="min-width:0"><span class="r-name">${fav?'<span class="star">★</span>':''}${name(p)}</span><span class="r-sub">${p.items?'Рецепт · ':''}${Math.round(p.k)} ккал на 100 ${unit(p)} · ${macros(p)}</span></span>
        <span class="r-kcal">${Math.round(p.k)}<small>ккал / 100 ${unit(p)}</small></span>
      </button>
      ${lastq(p)?`<button class="quick-btn" data-a="quick" data-i="${i}" aria-label="Быстро добавить ${r(lastq(p))} ${unit(p)}">+ ${r(lastq(p))} ${unit(p)}</button>`:''}
    </div>`;
  }).join('');
  res.innerHTML=(srcLabel?`<div class="src-label">${esc(srcLabel)}</div>`:'')+(found.length?`<div class="glass group" style="overflow:hidden">${rows}</div>`:'<p class="m" style="padding:14px 4px">Ничего не найдено в локальной базе. Запустите онлайн-поиск кнопкой выше или создайте свой продукт.</p>');
}

/* ————— карточка продукта / записи ————— */
function card(p,g,e){
  sel=p;edit=e||null;
  sheetFrom=e?'entry':'search';
  const u=unit(p),fav=S.fav.some(x=>x.n==p.n);
  const acts=e
    ?`<label class="field"><span>Приём пищи</span><select id="ml" class="inp" aria-label="Приём пищи">${M.map((m,i)=>`<option value="${i}" ${e.meal==i?'selected':''}>${m}</option>`).join('')}</select></label>
      <div class="sheet-actions"><button class="btn btn-pri" data-a="upd">Сохранить изменения</button><button class="btn btn-danger" data-a="del">Удалить запись</button></div>`
    :`<div class="sheet-actions">
        <button class="btn btn-pri" data-a="now">Добавить в дневник</button>
        <div class="row2">
          <button class="btn btn-ghost" data-a="more">Добавить и выбрать ещё</button>
          ${p.items?btn('parts','По ингредиентам','','btn btn-ghost'):`<button class="btn btn-ghost" data-a="fav">${fav?'Убрать из избранного':'В избранное'}</button>`}
        </div>
        ${p.mine&&!p.items?`<button class="btn btn-ghost" data-a="new" data-i="1">Изменить продукт</button>`:''}
        ${p.mine?`<button class="btn btn-danger" data-a="drop">Удалить продукт</button>`:''}
      </div>`;
  openSheet(`<div class="sheet-head">
      ${btn('back','<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round"><path d="M15 5l-7 7 7 7"/></svg>','','ibtn')}
      <h2>${name(p)}</h2>
      ${e?'':`<button class="ibtn${fav?' on':''}" data-a="fav" aria-label="В избранное"><svg viewBox="0 0 24 24"><path d="M12 3.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8L3.6 9.7l5.8-.8z"/></svg></button>`}
    </div>
    <p class="sheet-sub">${p.items?'Рецепт · ':''}На 100 ${u}: <b>${Math.round(p.k)} ккал</b> · ${macros(p)}</p>
    <div class="grams-row">
      ${btn('step','−',-10,'step-btn')}
      <input id="gr" inputmode="decimal" enterkeyhint="done" autocomplete="off" value="${esc(g)}" aria-label="Количество, ${u}">
      <span class="grams-unit">${u}</span>
      ${btn('step','+',10,'step-btn')}
    </div>
    <div class="chips" style="justify-content:center">${[-1,1,-5,5].map(x=>btn('step',(x>0?'+':'−')+Math.abs(x),x)).join('')}<span style="width:6px"></span>${[50,100,200].map(x=>btn('grampreset',String(x),x)).join('')}</div>
    <div id="tot" class="total-panel" aria-live="polite"></div>
    ${acts}
    ${u=='мл'?'<p class="note">Расчёт приближённый: 1 мл принят за 1 г.</p>':''}`);
  total();
  const gr=$('#gr');setTimeout(()=>{gr.focus();gr.select()},80);
}
function total(){
  const gr=$('#gr'),panel=$('#tot');if(!gr||!panel||!sel)return;
  const g=num(gr.value),t=sum([{...sel,g}]);
  panel.classList.toggle('zero',!g);
  panel.innerHTML=g?`<div class="t-kcal">${r(t.k)} ккал</div><div class="t-mac">${macros(t)} · ${r(g)} ${unit(sel)}</div>`:'Введите количество больше нуля';
  document.querySelectorAll('#box .btn-pri,[data-a=more],[data-a=parts]').forEach(x=>x.disabled=!g);
}

/* ————— свой продукт / рецепт ————— */
function form(p={},fromProf=false){
  sel=p;
  sheetFrom=fromProf?'profile':(sheetFrom==='profile'?'profile':'search');
  openSheet(`<div class="sheet-head">${btn('back','<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round"><path d="M15 5l-7 7 7 7"/></svg>','','ibtn')}<h2>${Object.keys(p).length?'Изменить продукт':'Свой продукт'}</h2></div>
  <label class="field"><span>Название (и бренд)</span><input id="n0" class="inp" placeholder="Например, Йогурт греческий 2%" value="${esc(p.n||'')}" autocomplete="off"></label>
  <div class="form-grid">
    ${K.map(x=>`<label class="field"><span>${N[x]} на 100 г</span><input id="n${x}" class="inp" inputmode="decimal" enterkeyhint="next" placeholder="0" value="${p[x]??''}"></label>`).join('')}
  </div>
  <p class="m" id="khint" style="font-size:13px;margin:4px 2px 0;font-weight:600"></p>
  <div class="sheet-actions"><button class="btn btn-pri" data-a="keep">Сохранить продукт</button></div>
  <p class="note">Если калории не указаны, они посчитаются по БЖУ: 4·Б + 9·Ж + 4·У.</p>`);
  setTimeout(()=>$('#n0')?.focus(),80);
}
function updateKhint(){
  const h=$('#khint');if(!h)return;
  const p=num($('#np')?.value),f=num($('#nf')?.value),c=num($('#nc')?.value),k=num($('#nk')?.value);
  h.textContent=k?`Указано ${r(k)} ккал на 100 г`:(p||f||c)?`Калории посчитаются автоматически: ≈ ${Math.round(4*p+9*f+4*c)} ккал`:'';
}

/* ————— добавление в дневник ————— */
const push=(a,d=day)=>{S.days[d]=[...list(d),...a.map(e=>({n:e.n,k:+e.k||0,p:+e.p||0,f:+e.f||0,c:+e.c||0,g:+e.g||0,meal:e.meal??meal,u:e.u,id:crypto.randomUUID()}))]};
function done(){
  const b=last;save();closeSheet();render();navigator.vibrate?.(15);
  const t=$('#toast');t.hidden=false;t.innerHTML='Дневник обновлён'+btn('undo','Отменить','');
  t.dataset.b=b;clearTimeout(timer);timer=setTimeout(()=>t.hidden=true,6000);
}
function addBasket(){
  const gr=$('#gr');if(!gr)return false;
  const g=num(gr.value);if(!g)return false;
  basket.push({...sel,g,meal,u:unit(sel)});
  S.recent=[{n:sel.n,k:sel.k,p:sel.p,f:sel.f,c:sel.c,u:unit(sel),q:g,mine:sel.mine,items:sel.items},...S.recent.filter(p=>p.n!=sel.n)].slice(0,12);
  return true;
}

/* ————— онлайн-поиск: устойчивые сетевые запросы —————
   Причины прежних сбоев: медленный legacy-эндпоинт Open Food Facts при таймауте 9 c
   и мгновенном повторе того же запроса; AbortSignal.timeout отсутствовал в старых
   Safari и бросал ошибку до отправки запроса; не было защиты от дублей и кэша,
   а лимит поиска OFF — 10 запросов/мин с одного IP. */
const sleep=ms=>new Promise(res=>setTimeout(res,ms));
const abortError=()=>{const e=new Error('Запрос отменён');e.name='AbortError';return e};
let netState={seq:0,loading:false,controller:null,key:'',promise:null,label:''};
const netCache=new Map(); /* ключ запроса -> {out, src, at}; защищает от лимита OFF и повторов */
const NET_BTN_HTML='<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.6 3.8 5.7 3.8 9S14.5 18.4 12 21c-2.5-2.6-3.8-5.7-3.8-9S9.5 5.6 12 3z"/></svg>В интернете';

function abortNet(){
  netState.seq++;
  if(netState.controller){try{netState.controller.abort()}catch(e){}}
  netState.controller=null;netState.loading=false;netState.promise=null;
}
async function fetchJsonRetry(url,{timeoutMs=20000,attempts=3,onAttempt=null,shouldAbort=null}={}){
  let lastErr=null;
  for(let attempt=1;attempt<=attempts;attempt++){
    if(shouldAbort&&shouldAbort())throw abortError();
    if(onAttempt)onAttempt(attempt,attempts);
    const ctl=new AbortController(); /* свой контроллер: AbortSignal.timeout нет в старых Safari */
    netState.controller=ctl;
    const to=setTimeout(()=>{try{ctl.abort()}catch(e){}},timeoutMs);
    try{
      const res=await fetch(url,{signal:ctl.signal,headers:{Accept:'application/json'},credentials:'omit'});
      clearTimeout(to);
      if(res.status===429||res.status>=500){
        const e=new Error('HTTP '+res.status);e.status=res.status;e.retryAfter=res.headers.get('Retry-After');throw e;
      }
      if(!res.ok){const e=new Error('HTTP '+res.status);e.status=res.status;e.noRetry=true;throw e}
      return await res.json();
    }catch(err){
      clearTimeout(to);lastErr=err;
      if(shouldAbort&&shouldAbort())throw abortError();
      if(err&&err.noRetry)throw err;
      if(attempt>=attempts)throw err;
      let wait=700*Math.pow(2,attempt-1)+Math.random()*450; /* экспоненциальная пауза + джиттер */
      if(err&&err.retryAfter){
        const s=parseFloat(err.retryAfter);
        if(Number.isFinite(s))wait=Math.max(wait,Math.min(8000,s*1000));
        else{const dt=Date.parse(err.retryAfter);if(!isNaN(dt))wait=Math.max(wait,Math.min(8000,Math.max(0,dt-Date.now())))}
      }
      await sleep(wait);
    }
  }
  throw lastErr||new Error('Сеть недоступна');
}
function normOFF(x){
  const u=x.nutriments||{};
  let brands=x.brands;
  if(Array.isArray(brands))brands=brands.map(b=>String(b).replace(/^[a-z]{2}:/i,'')).filter(Boolean).join(', ');
  else brands=String(brands||'');
  const nm=[x.product_name_ru||x.product_name,brands].filter(Boolean).join(', ').trim();
  if(!nm)return null;
  let k=u['energy-kcal_100g']??(u.energy_100g!=null?Math.round(+u.energy_100g/4.184):null);
  let p=u.proteins_100g,f=u.fat_100g,c=u.carbohydrates_100g;
  const known=[p,f,c].some(v=>v!=null&&Number.isFinite(+v));
  if((k==null||!Number.isFinite(+k))&&known)k=Math.round(4*(+p||0)+9*(+f||0)+4*(+c||0));
  if(k==null||!Number.isFinite(+k))return null;
  const out={n:nm,k:+k,p:Number.isFinite(+p)?+p:0,f:Number.isFinite(+f)?+f:0,c:Number.isFinite(+c)?+c:0};
  if(out.k<=0||out.k>900||out.p+out.f+out.c>105)return null;
  return out;
}
async function searchOFFsal(q,opts){ /* Search-a-licious: быстрый полнотекстовый поиск OFF */
  const params=new URLSearchParams({q,langs:'en,ru',page_size:'24',fields:'product_name,brands,nutriments,code'});
  const j=await fetchJsonRetry('https://search.openfoodfacts.org/search?'+params.toString(),{timeoutMs:20000,attempts:3,...opts});
  const hits=Array.isArray(j&&j.hits)?j.hits:[];
  return {hitsCount:hits.length,out:hits.map(normOFF).filter(Boolean)};
}
async function searchOFFlegacy(q,opts){ /* резерв: классический эндпоинт, медленнее */
  const params=new URLSearchParams({search_terms:q,search_simple:'1',action:'process',json:'1',page_size:'24',fields:'product_name,product_name_ru,brands,nutriments'});
  const j=await fetchJsonRetry('https://world.openfoodfacts.org/cgi/search.pl?'+params.toString(),{timeoutMs:25000,attempts:2,...opts});
  const products=Array.isArray(j&&j.products)?j.products:[];
  return products.map(normOFF).filter(Boolean);
}
async function searchUSDA(q,opts){
  const params=new URLSearchParams({api_key:S.usda,query:q,pageSize:'25',dataType:'Foundation,SR Legacy'});
  const j=await fetchJsonRetry('https://api.nal.usda.gov/fdc/v1/foods/search?'+params.toString(),{timeoutMs:15000,attempts:2,...opts});
  const foods=Array.isArray(j&&j.foods)?j.foods:[];
  const v=(x,id)=>{const n=(x.foodNutrients||[]).find(n=>n.nutrientId==id);return n?+n.value:0};
  return foods.map(x=>({n:String(x.description||''),k:v(x,1008),p:v(x,1003),f:v(x,1004),c:v(x,1005)}))
    .filter(p=>p.n&&Number.isFinite(p.k)&&p.k>0&&p.k<=900&&p.p+p.f+p.c<=105);
}
function paintNetLoading(st){
  const b=$('#netBtn'),s=$('#st');
  if(b){b.disabled=true;b.innerHTML=`<span class="spin" style="width:16px;height:16px;border-width:2px"></span>Ищем…`}
  if(s)s.innerHTML=`<span class="spin"></span><span>${esc(st&&st.label||'Ищем…')}</span>`;
}
function paintNetError(text){
  const s=$('#st'),e=$('#netErr');
  if(s)s.innerHTML='';
  if(e)e.innerHTML=`<div class="err-panel" role="alert"><svg viewBox="0 0 24 24"><path d="M12 4L2.5 20h19L12 4zM12 10v5M12 18.2v.2"/></svg><span class="e-txt"><b>Онлайн-поиск не выполнился</b>${esc(text)}</span><button class="btn btn-ghost btn-sm" data-a="net">Повторить</button></div>`;
  const b=$('#netBtn');if(b){b.disabled=false;b.innerHTML=NET_BTN_HTML}
}
async function net(){
  const qEl=$('#q');if(!qEl)return;
  const q=qEl.value.trim(),st=$('#st'),errBox=$('#netErr');
  if(!q){if(st)st.textContent='Введите название продукта';qEl.focus();return}
  const key=norm(q);
  const cached=netCache.get(key);
  if(cached&&Date.now()-cached.at<5*60e3){
    if(errBox)errBox.innerHTML='';
    results(cached.out,cached.src);
    if(st)st.textContent=cached.out.length?`Найдено в интернете: ${cached.out.length}`:'В открытых базах ничего не найдено по этому запросу.';
    return;
  }
  if(netState.loading&&netState.key===key&&netState.promise){paintNetLoading(netState);await netState.promise;return}
  if(netState.controller){try{netState.controller.abort()}catch(e){}}
  const seq=++netState.seq;
  netState={seq,loading:true,controller:null,key,promise:null,label:'Соединяемся с базой продуктов…'};
  const searchedQ=q;
  const task=(async()=>{
    try{
      if(typeof navigator!=='undefined'&&navigator.onLine===false)throw Object.assign(new Error('offline'),{offline:true});
      let out=null,src='';
      const shouldAbort=()=>seq!==netState.seq;
      const att=sname=>(a,n)=>{if(seq===netState.seq){netState.label=`${sname} — попытка ${a} из ${n}, подождите…`;paintNetLoading(netState)}};
      if(S.usda&&/^[a-z ]+$/i.test(q)){
        try{const r=await searchUSDA(q,{shouldAbort,onAttempt:att('USDA')});
          if(r.length){out=r;src='Результаты USDA FoodData Central'}
        }catch(e){if(shouldAbort())throw abortError()} /* неудача USDA — не конец: идём в OFF */
      }
      if(!out){
        try{
          const r=await searchOFFsal(q,{shouldAbort,onAttempt:att('Open Food Facts')});
          if(shouldAbort())return;
          if(r.hitsCount===0){out=[];src='Open Food Facts'}
          else if(r.out.length){out=r.out;src='Результаты Open Food Facts'}
        }catch(e){if(shouldAbort())throw abortError()}
      }
      if(!out){ /* хиты были, но без пищевой ценности, или основной поиск лёг — резервный источник */
        const r=await searchOFFlegacy(q,{shouldAbort,onAttempt:(a,n)=>{if(seq===netState.seq){netState.label=`Основной поиск недоступен — резервный источник, попытка ${a} из ${n}…`;paintNetLoading(netState)}}});
        out=r;src='Результаты Open Food Facts';
      }
      if(shouldAbort())return;
      netCache.set(key,{out,src,at:Date.now()});
      if(!st)return;
      const curQ=norm((($('#q')&&$('#q').value)||'').trim());
      if(curQ!==key){st.innerHTML=`<span>Результаты для «${esc(searchedQ)}» сохранены — изменился запрос, верните прежний текст, если нужен этот поиск.</span>`;return}
      if(errBox)errBox.innerHTML='';
      results(out,src);
      st.textContent=out.length?`Найдено в интернете: ${out.length}`:'В открытых базах ничего не найдено. Попробуйте другое название или создайте свой продукт ниже.';
    }catch(e){
      if(seq!==netState.seq)return;
      const offline=(e&&e.offline)||(typeof navigator!=='undefined'&&navigator.onLine===false);
      paintNetError(offline
        ?'Сейчас нет соединения с интернетом. Локальный поиск вверху продолжает работать — повторите онлайн-поиск, когда сеть появится.'
        :'Базы продуктов не ответили после нескольких попыток. Проверьте соединение и, если задан, ключ USDA, затем нажмите «Повторить». Частые запросы подряд Open Food Facts может временно ограничивать, поэтому повтор делается с паузами.');
    }finally{
      if(seq===netState.seq){
        netState.loading=false;netState.promise=null;
        const b=$('#netBtn');if(b){b.disabled=false;b.innerHTML=NET_BTN_HTML}
      }
    }
  })();
  netState.promise=task;
  paintNetLoading(netState);
  await task;
}

/* ————— действия ————— */
const ACT_MULT={sedentary:1.2,light:1.375,moderate:1.55,active:1.725,athlete:1.9};
let formProf=false;
function openAdd(){
  const h=new Date().getHours();
  meal=h<11?0:h<16?1:h<21?2:3;
  basket=[];query='';search();
}
const A={
  day:i=>{day=shift(day,+i);render();anim(+i<0?-1:1)},
  go:x=>{day=x;render();anim(0)},
  today:()=>{day=today;render();anim(0)},
  sday:i=>{const n=shift(statDay,+i);if(n<=today){statDay=n;render()}},
  sper:i=>{statPeriod=i;render();scrollTo(0,0)},
  smet:i=>{statMetric=i;render(true)},
  bar:x=>{const b=$('#bi');if(b)b.textContent=x},
  tab:i=>{tab=+i;if(tab!=2)profPage=null;render();scrollTo(0,0);pageIn()},
  profgo:i=>{profPage=i;render();scrollTo(0,0);pageIn()},
  profback:()=>{profPage=null;render();scrollTo(0,0);pageIn()},
  fab:openAdd,
  gotoadd:()=>{tab=0;profPage=null;day=today;render();openAdd()},
  add:i=>{query='';meal=+i;basket=[];search()},
  x:async()=>{if(!basket.length||await confirmDlg('Закрыть без добавления?','Выбранные продукты не попадут в дневник.','Закрыть',false))closeSheet()},
  back:()=>{if(sheetFrom==='entry')closeSheet();else if(sheetFrom==='profile'){closeSheet(true);render()}else search()},
  undo:()=>{try{S.days=JSON.parse($('#toast').dataset.b||'{}')}catch(e){S.days={}}$('#toast').hidden=true;save();render()},
  sug:x=>{query=x;const q=$('#q');if(q){q.value=x;results()}},
  net:()=>{net()},
  new:i=>{const fromProf=false;form(i?sel:{},fromProf)},
  pick:i=>{const p=found[+i];if(!p)return;card(p,lastq(p)||(p.items?Math.round(p.items.reduce((a,e)=>a+e.g,0)*100)/100:100))},
  quick:i=>{const p=found[+i];if(!p)return;basket.push({...p,g:lastq(p),u:unit(p),meal});push(basket);done()},
  rm:i=>{basket.splice(+i,1);const b=$('#basketBox');if(b)b.innerHTML=basketHTML();else search()},
  ok:()=>{if(basket.length){push(basket);done()}},
  rec:async()=>{
    const n=await promptDlg('Название рецепта','То же название заменит сохранённый рецепт');
    if(!n)return;
    const g=basket.reduce((a,e)=>a+e.g,0);if(!g)return;
    const t=sum(basket),p={n,mine:1,items:basket.map(e=>({...e}))};
    K.forEach(x=>p[x]=g?t[x]/g*100:0);
    S.mine=[p,...S.mine.filter(x=>x.n!=n)];save();search();
  },
  step:i=>{const gr=$('#gr');if(!gr)return;gr.value=Math.max(0,Math.round((num(gr.value)+ +i)*100)/100);total()},
  grampreset:i=>{const gr=$('#gr');if(gr){gr.value=i;total()}},
  now:()=>{if(addBasket()){push(basket);done()}},
  more:()=>{if(addBasket()){query='';save();search()}},
  parts:()=>{
    if(!sel||!sel.items)return;
    const totalG=sel.items.reduce((a,e)=>a+e.g,0);if(!totalG)return;
    const k=num($('#gr').value)/totalG;if(!k)return;
    basket.push(...sel.items.map(e=>({...e,g:Math.round(e.g*k*100)/100,meal})));
    search();
  },
  fav:()=>{
    if(!sel)return;
    const has=S.fav.some(x=>x.n==sel.n);
    S.fav=has?S.fav.filter(x=>x.n!=sel.n):[{n:sel.n,k:sel.k,p:sel.p,f:sel.f,c:sel.c,u:unit(sel),mine:sel.mine,items:sel.items},...S.fav];
    save();
    document.querySelectorAll('#box [data-a="fav"]').forEach(el=>{
      if(el.classList.contains('ibtn'))el.classList.toggle('on',!has);
      else el.textContent=has?'В избранное':'Убрать из избранного';
    });
  },
  ent:id=>{const e=list().find(e=>e.id==id);if(e)card(e,e.g,e)},
  upd:async()=>{const g=num($('#gr').value);if(!g){await alertDlg('Количество','Введите количество больше нуля.');return}edit.g=g;edit.meal=+$('#ml').value;done()},
  del:()=>{S.days[day]=list().filter(e=>e!==edit);done()},
  rep:i=>{const d=Object.keys(S.days).filter(d=>d<day&&list(d).some(e=>e.meal==i)).sort().pop();if(!d)return;push(list(d).filter(e=>e.meal==i));done()},
  copy:async()=>{const a=list(shift(day,-1));if(!a.length){await alertDlg('Вчерашний день пуст','За вчера записей не было.');return}if(!list().length||await confirmDlg('Скопировать вчера?','Вчерашние записи добавятся к уже имеющимся сегодня.','Добавить',false)){push(a);done()}},
  edm:i=>{formProf=true;form(S.mine[+i],true)},
  delm:async i=>{
    const p=S.mine[+i];if(!p)return;
    if(await confirmDlg('Удалить продукт?',`«${p.n}» будет удалён из ваших продуктов.`,'Удалить')){
      S.mine.splice(+i,1);save();render(true);
    }
  },
  keep:async()=>{
    const p={n:$('#n0').value.trim(),mine:1};
    if(!p.n){await alertDlg('Нет названия','Введите название продукта (и бренд).');return}
    K.forEach(x=>p[x]=num($('#n'+x).value));
    if(!p.k)p.k=Math.round(4*p.p+9*p.f+4*p.c);
    if(p.p+p.f+p.c>100||p.k>900){await alertDlg('Проверьте значения','На 100 г: БЖУ вместе не больше 100 г, калории не больше 900.');return}
    S.mine=[p,...S.mine.filter(x=>x.n!=p.n&&x.n!=sel.n)];
    S.fav=S.fav.filter(x=>x.n!=sel.n);S.recent=S.recent.filter(x=>x.n!=sel.n);
    save();
    if(formProf){formProf=false;closeSheet(true);render()}else card(p,100);
  },
  drop:async()=>{
    if(await confirmDlg('Удалить продукт?',`«${sel.n}» будет удалён.`,'Удалить')){
      for(const k of['mine','fav','recent'])S[k]=S[k].filter(x=>x.n!=sel.n);
      save();search();
    }
  },
  calcgoal:async()=>{
    const P=S.profile,w=num(P.weight),h=num(P.height),a=num(P.age);
    const miss=[];
    if(!P.sex)miss.push('пол');if(!w)miss.push('вес');if(!h)miss.push('рост');if(!a)miss.push('возраст');
    if(miss.length){await alertDlg('Не хватает данных','Заполните: '+miss.join(', ')+'. Тогда цель можно рассчитать автоматически.');return}
    const bmr=(10*w+6.25*h-5*a+(P.sex=='male'?5:-161))*(ACT_MULT[P.activity]||1.55);
    const kcal=Math.max(1200,Math.round(bmr/10)*10);
    S.goals.k=kcal;
    S.goals.p=Math.round(kcal*0.30/4);S.goals.f=Math.round(kcal*0.30/9);S.goals.c=Math.round(kcal*0.40/4);
    save();profPage='goals';render();scrollTo(0,0);
    await alertDlg('Цель рассчитана',`Дневная норма: ${kcal} ккал.\nБелки ${S.goals.p} г · Жиры ${S.goals.f} г · Углеводы ${S.goals.c} г.\nЗначения можно поправить вручную на этой странице.`);
  },
  split:i=>{
    const [pp,fp,cp]=String(i).split(',').map(Number),kcal=S.goals.k;
    S.goals.p=Math.round(kcal*pp/100/4);S.goals.f=Math.round(kcal*fp/100/9);S.goals.c=Math.round(kcal*cp/100/4);
    save();render(true);
  },
  appmode:i=>{S.appearance.mode=i;save();applyAppearance();render(true)},
  accent:i=>{S.appearance.accent=i;save();applyAppearance();render(true)},
  noop:()=>{},
  exp:()=>{
    const payload=JSON.stringify(S);
    const file=new File([payload],`racion-${iso(new Date())}.json`,{type:'application/json'});
    const download=()=>{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([payload],{type:'application/json'}));a.download=file.name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),4000);mark()};
    if(/iPhone|iPad/.test(navigator.userAgent)&&navigator.canShare?.({files:[file]})){
      navigator.share({files:[file]}).then(mark,()=>{});
    }else download();
  },
  wipe:async()=>{
    if(!await confirmDlg('Удалить все данные?','Дневник, продукты, рецепты и настройки будут удалены без возможности восстановления. Сначала сохраните копию, если она нужна.','Удалить всё'))return;
    try{if(db){db.close();db=null}}catch(e){}
    const req=indexedDB.deleteDatabase('racion');
    req.onsuccess=req.onerror=req.onblocked=()=>location.reload();
    setTimeout(()=>location.reload(),1200);
  }
};
/* форма из профиля помечается отдельно (кнопка «Изменить» в списке) */
const _form=form;
form=(p={},fromProf=false)=>{formProf=!!fromProf;_form(p,fromProf)};

onclick=e=>{
  const b=e.target.closest('[data-a]');
  if(b&&A[b.dataset.a]){e.preventDefault?.();A[b.dataset.a](b.dataset.i)}
};
oninput=e=>{
  const t=e.target;
  if(t.inputMode=='decimal'){
    const v=t.value.replace(/[^\d.,]/g,'').replace(/^([^.,]*[.,])|[.,]/g,(m,a)=>a||'');
    if(v!=t.value)t.value=v;
  }
  if(t.dataset&&t.dataset.b!=null&&num(t.value)){basket[+t.dataset.b].g=num(t.value);const s=$('#sum');if(s)s.innerHTML=basketSum()}
  if(t.id=='q'){query=t.value;const st=$('#st');if(st&&!netState.loading)st.textContent='';results()}
  if(t.id=='gr')total();
  if(/^n[kpfc]$/.test(t.id))updateKhint();
};
onchange=async e=>{
  const t=e.target;
  if(t.dataset&&t.dataset.b!=null){t.value=basket[+t.dataset.b]?.g??t.value;return}
  if(t.dataset&&t.dataset.pf!=null){
    S.profile[t.dataset.pf]=t.value;save();
    if(t.dataset.pf==='activity')render(true);
    return;
  }
  if(t.dataset&&t.dataset.g!=null){
    const v=num(t.value);
    if(v)S.goals[t.dataset.g]=v;
    save();render(true);return;
  }
  if(t.id=='dp'){if(t.value){day=t.value;render()}return}
  if(t.id=='sdp'){if(t.value&&t.value<=today){statDay=t.value;render()}return}
  if(t.id=='key'){S.usda=t.value.trim();save();return}
  if(t.id=='customAc'){S.appearance.accent='custom';S.appearance.custom=t.value;save();applyAppearance();render(true);return}
  if(t.id=='imp'){
    const f=t.files&&t.files[0];if(!f)return;
    try{
      const j=JSON.parse(await f.text());
      if(!j||(j.v!=1&&j.v!=2)||!j.days||typeof j.days!=='object'||!j.goals||!Array.isArray(j.mine))throw 0;
      if(!await confirmDlg('Заменить текущие данные?','Все текущие записи и настройки будут заменены содержимым этой копии.','Восстановить',false))return;
      S=migrate(j);$('#toast').hidden=true;profPage=null;save();render();scrollTo(0,0);
    }catch(err){await alertDlg('Неподходящий файл','Это не файл копии приложения Рацион, или он повреждён.')}
    t.value='';
    return;
  }
};
onkeydown=e=>{
  if(e.key=='Escape'){
    if(!$('#dlg').hidden){dlgClose(dlgWithInput?null:false);return}
    if(!$('#sh').hidden)A.x();
  }
  if(e.key=='Enter'&&e.target.id=='q')e.target.blur();
  if(e.key=='Enter'&&e.target.id=='gr'){const p=$('#box .btn-pri');if(p)p.click()}
};
$('#sh').addEventListener('click',e=>{if(e.target.id=='sh')A.x()});
addEventListener('click',e=>{if(e.target.id=='dp'||e.target.id=='sdp')try{e.target.showPicker()}catch(err){}});
document.onvisibilitychange=()=>{
  const n=iso(new Date());
  if(!document.hidden&&n!=today){
    if(day==today)day=n;
    if(statDay==today)statDay=n;
    today=n;render();
  }
};
matchMedia('(prefers-color-scheme:dark)').onchange=()=>{applyAppearance();render(true)};
const fitViewport=()=>{
  const vv=visualViewport,sh=$('#sh');if(!vv||!sh)return;
  sh.style.height=vv.height+'px';sh.style.top=vv.offsetTop+'px';sh.style.bottom='auto';
};
visualViewport?.addEventListener('resize',fitViewport);
visualViewport?.addEventListener('scroll',fitViewport);
let sx=0,sy=0,sb=0;
addEventListener('touchstart',e=>{
  const t=e.touches[0];if(!t)return;sx=t.clientX;sy=t.clientY;sb=$('#box').scrollTop;
},{passive:true});
addEventListener('touchend',e=>{
  const t=e.changedTouches[0];if(!t)return;
  const x=t.clientX-sx,y=t.clientY-sy;
  if(e.target.closest('input,select,.chips'))return;
  if(!$('#sh').hidden){if(y>110&&Math.abs(x)<60&&sb<=0&&e.target.closest('#box'))A.x()}
  else if(tab==0&&db&&Math.abs(x)>80&&Math.abs(y)<40)A.day(x<0?1:-1);
},{passive:true});

/* ————— хранилище (та же БД, ключ и версия — миграции не требуется) ————— */
let _dbReq;
try{
  _dbReq=indexedDB.open('racion',1);
  _dbReq.onupgradeneeded=()=>_dbReq.result.createObjectStore('kv');
  _dbReq.onerror=()=>{$('#v').innerHTML='<div class="glass empty"><h3>Не удалось открыть хранилище</h3><p>Отключите частный доступ в браузере и обновите страницу.</p></div>'};
  _dbReq.onsuccess=()=>{
    db=_dbReq.result;
    db.onversionchange=()=>db.close();
    let q;
    try{q=db.transaction('kv').objectStore('kv').get('s')}catch(e){render();return}
    q.onsuccess=()=>{
      if(q.result)S=migrate(q.result);
      for(const p of[...S.fav,...S.recent])if(!p.mine)p.n=clean(p.n);
      render();
      try{navigator.storage?.persist?.()}catch(e){}
    };
    q.onerror=()=>render();
  };
}catch(e){render()}
if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js').catch(()=>{});
