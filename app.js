/* Рацион — логика приложения. Статика: IndexedDB, без бэкенда и сборки. */
'use strict';
const $=s=>document.querySelector(s);
const M=['Завтрак','Обед','Ужин','Перекусы'];
const N={k:'Калории',p:'Белки',f:'Жиры',c:'Углеводы'};
const K=['k','p','f','c'];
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
if(window.COMMON_FOODS)BASE.push(...String(window.COMMON_FOODS).split('\n').map(l=>{let [n,k,p,f,c]=l.split('|');return{n,k:+k,p:+p,f:+f,c:+c,common:1}}).filter(p=>p.n&&Number.isFinite(p.k)));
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
  violet:{label:'Фиолетовый',light:{ac:'#6C4CE0',ac2:'#8B6FF0',on:'#FFFFFF'},dark:{ac:'#9D7BFF',ac2:'#B79CFF',on:'#1E1145'}},
  purple:{label:'Пурпурный',light:{ac:'#A21CAF',ac2:'#C026D3',on:'#FFFFFF'},dark:{ac:'#E879F9',ac2:'#F0A6FF',on:'#3B0A45'}},
  green:{label:'Зелёный',light:{ac:'#0C8A5F',ac2:'#12A594',on:'#FFFFFF'},dark:{ac:'#35C48D',ac2:'#5BD6A8',on:'#04301F'}},
  red:{label:'Красный',light:{ac:'#D92D20',ac2:'#E85A4C',on:'#FFFFFF'},dark:{ac:'#FF7A6B',ac2:'#FF9688',on:'#3D0A08'}},
  orange:{label:'Оранжевый',light:{ac:'#DE6A0A',ac2:'#EE8A24',on:'#FFFFFF'},dark:{ac:'#FF9E2C',ac2:'#FFB45E',on:'#381B00'}},
  yellow:{label:'Жёлтый',light:{ac:'#D99E06',ac2:'#EAB308',on:'#2A1E00'},dark:{ac:'#FFD23E',ac2:'#FFE066',on:'#332600'}},
  blue:{label:'Синий',light:{ac:'#1F6FEB',ac2:'#3B82F6',on:'#FFFFFF'},dark:{ac:'#6CB2FF',ac2:'#93C5FF',on:'#0A2A52'}}
};
const ACCENT_IDS=Object.keys(ACCENTS);
const uid=()=>(typeof crypto!=='undefined'&&crypto.randomUUID)?crypto.randomUUID():'id'+Date.now().toString(36)+Math.random().toString(36).slice(2,10);
function migrate(raw){
  const S={...DEFAULTS,...(raw||{})};
  S.days=(raw&&raw.days&&typeof raw.days==='object')?raw.days:{};
  for(const d in S.days)S.days[d]=(Array.isArray(S.days[d])?S.days[d]:[]).map(e=>e&&e.id?e:{...e,id:uid()}); /* записи старых версий без id */
  S.mine=Array.isArray(raw&&raw.mine)?raw.mine:[];
  S.fav=Array.isArray(raw&&raw.fav)?raw.fav:[];
  S.recent=Array.isArray(raw&&raw.recent)?raw.recent:[];
  S.goals={...DEFAULTS.goals,...((raw&&raw.goals)||{})};
  K.forEach(x=>{if(!(S.goals[x]>0))S.goals[x]=DEFAULTS.goals[x]});
  const ap={...DEFAULTS.appearance,...((raw&&raw.appearance)||{})};
  if(raw&&raw.theme&&(!raw.appearance||!raw.appearance.mode))ap.mode=raw.theme;
  if(!['auto','light','dark'].includes(ap.mode))ap.mode='auto';
  if(ap.accent==='emerald')ap.accent='green';
  if(ap.accent==='pink')ap.accent='purple';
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
let statFrom=shift(today,-29),statTo=today;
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
  const meta=$('meta[name=theme-color]');if(meta)meta.content=dark?'#000000':'#F2F2F4';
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

/* ————— полукруг за день —————
   Одна полуокружность одной толщины. Длина дуги = калории за день / цель (не больше 100 %).
   Три сегмента лежат на той же дуге: доля каждого макроса в калориях (белки и углеводы 4 ккал/г,
   жиры 9 ккал/г). Сумма сегментов равна дуге, поэтому дуга и число на экране всегда совпадают. */
const GAUGE={w:300,h:186,cx:150,cy:162,r:126,sw:24};
const GARC=`M ${GAUGE.cx-GAUGE.r} ${GAUGE.cy} A ${GAUGE.r} ${GAUGE.r} 0 0 1 ${GAUGE.cx+GAUGE.r} ${GAUGE.cy}`;
let lastGauge=null;
function gaugeSegs(t,G){
  const frac=G.k>0?Math.min(1,t.k/G.k):0;
  const parts=[['p',4*t.p],['f',9*t.f],['c',4*t.c]];
  const sum=parts.reduce((a,x)=>a+x[1],0);
  if(!(sum>0)||!(frac>0))return[];
  let start=0;const out=[];
  for(const[x,kc]of parts){const len=kc/sum*frac*100;if(len>0){out.push({x,start,len});start+=len}}
  return out;
}
function gaugeHTML(t,G){
  const over=t.k>G.k,left=Math.round(G.k-t.k);
  const segs=gaugeSegs(t,G);
  const segEls=segs.map(s=>`<path class="g-seg" d="${GARC}" pathLength="100" stroke="var(--c-${s.x})" stroke-dasharray="0 100" stroke-dashoffset="${(-s.start).toFixed(3)}" data-len="${s.len.toFixed(3)}"/>`).join('');
  const mac=x=>{
    const l=G[x]-t[x],o=l<0;
    return `<div class="mcol"><span class="mc-name"><span class="mc-dot" style="background:var(--c-${x})"></span>${N[x]}</span><b class="mc-v">${r(t[x])} г</b><span class="mc-s${o?' over':''}">${o?'+'+r(-l)+' г сверх':'из '+r(G[x])+' г'}</span></div>`;
  };
  lastGauge=true;
  return `<section class="summary rise" style="--i:1" id="gaugeCard" aria-label="Калории и БЖУ за день">
    <div class="gauge">
      <svg viewBox="0 0 ${GAUGE.w} ${GAUGE.h}" role="img" aria-label="Калории ${Math.round(t.k)} из ${r(G.k)}. Белки ${r(t.p)} г, жиры ${r(t.f)} г, углеводы ${r(t.c)} г">
        <path class="g-track" d="${GARC}" pathLength="100"/>
        ${segEls}
      </svg>
      <div class="gauge-center">
        <div class="gauge-kcal num" id="gaugeNum">${Math.round(t.k)}</div>
        <div class="gauge-lab">ккал сегодня</div>
        <div class="gauge-sub"><span>цель ${r(G.k)} ккал</span><span class="${over?'over':''}">${over?`превышение ${Math.abs(left)} ккал`:`осталось ${left} ккал`}</span></div>
      </div>
    </div>
    <div class="mcols">${mac('p')}${mac('f')}${mac('c')}</div>
  </section>`;
}
/* Плавное появление дуги от нуля. Длины сегментов уже в данных (data-len). */
function animateGauge(){
  const segs=[...document.querySelectorAll('#gaugeCard .g-seg')];
  if(!segs.length)return;
  const apply=k=>segs.forEach(el=>{const len=(+el.dataset.len)*k;el.setAttribute('stroke-dasharray',`${len.toFixed(3)} ${(100-len).toFixed(3)}`)});
  if(REDUCED()){apply(1);return}
  const t0=performance.now(),dur=850;
  const step=now=>{const p=Math.min(1,(now-t0)/dur),e=1-Math.pow(1-p,3);apply(e);if(p<1)requestAnimationFrame(step)};
  requestAnimationFrame(step);
}

/* ————— дневник ————— */
function entryRow(e){
  const et=sum([e]);
  return `<button class="entry" data-a="ent" data-i="${e.id}" aria-label="Изменить: ${esc(e.n)}">
    <span style="min-width:0"><span class="entry-name">${name(e)}</span><span class="entry-sub">${r(e.g)} ${e.u||unit(e)} · ${macros(et)}</span></span>
    <span class="entry-kcal">${Math.round(et.k)}<small>ккал</small></span></button>`;
}
const ICON_REPEAT='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12a9 9 0 1 0 2.6-6.32L3 8"/><path d="M3 3v5h5"/></svg>';
const ICON_CHEV_L='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14.5 5.5L8 12l6.5 6.5"/></svg>';
const ICON_CHEV_R='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9.5 5.5L16 12l-6.5 6.5"/></svg>';
function renderDiary(){
  const t=sum(list()),G=S.goals;
  const wdLong=new Date(day+'T12:00').toLocaleDateString('ru',{weekday:'long'});
  const monday=shift(day,-(new Date(day+'T12:00').getDay()+6)%7);
  const week=[0,1,2,3,4,5,6].map(i=>{const x=shift(monday,i),o=new Date(x+'T12:00');
    return btn('go',`<small>${o.toLocaleDateString('ru',{weekday:'short'})}</small><span class="wd-num">${o.getDate()}</span><span class="wd-bar"></span><span class="wdot"></span>`,x,(x==day?'on ':'')+(list(x).length?'has':''))}).join('');
  let h=`<div class="day-head rise" style="--i:0">
      <div><div class="dh-wd">${wdLong}</div><div class="dh-date"><label class="dt">${fmtDate(day)}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg><input type="date" id="dp" value="${day}" aria-label="Выбрать дату"></label></div></div>
      <div class="dh-btns">${btn('day',ICON_CHEV_L,-1,'ibtn')}${btn('day',ICON_CHEV_R,1,'ibtn')}</div>
    </div>
    `;
  h+=gaugeHTML(t,G);
  h+=`<div class="week rise" style="--i:2">${week}</div>
    ${day!=today?`<div style="text-align:center"><button class="btn btn-ghost today-btn" data-a="today">Сегодня</button></div>`:''}`;
  M.forEach((m,i)=>{
    const a=list().filter(e=>e.meal==i),mt=sum(a);
    const prevDay=Object.keys(S.days).filter(d=>d<day&&list(d).some(e=>e.meal==i)).sort().pop();
    h+=`<section class="meal-sec rise" style="--i:${i+2}" aria-label="${m}">
      <div class="meal-head"><h3>${m}</h3><span class="meal-kcal">${Math.round(mt.k)}<small>ккал</small></span>${btn('add','+ Добавить',i,'add-text')}</div>
      ${a.map(entryRow).join('')}
      ${!a.length&&prevDay?`<button class="repeat-row" data-a="rep" data-i="${i}">${ICON_REPEAT}Повторить ${fmtDate(prevDay)}</button>`:''}
      ${!a.length&&!prevDay?'<p class="meal-empty">Пока пусто</p>':''}
    </section>`;
  });
  if(list(shift(day,-1)).length)h+=`<button class="btn btn-ghost btn-block rise" style="--i:7;margin-top:28px" data-a="copy">Скопировать вчерашний день</button>`;
  return h;
}

/* ————— статистика ————— */
const daySum=d=>sum(list(d));
const hasDay=d=>list(d).length>0;
const avgKey=(ds,x)=>{const l=ds.filter(hasDay);return l.length?l.reduce((a,d)=>a+daySum(d)[x],0)/l.length:0};
const totalKey=(ds,x)=>ds.reduce((a,d)=>a+daySum(d)[x],0);
const goalHitK=d=>{if(!hasDay(d))return false;const k=daySum(d).k,g=S.goals.k;return k>=g*0.9&&k<=g*1.1};
const srow=(lab,val,sub='')=>`<div class="drow"><span style="min-width:0"><span class="l-lab">${lab}</span>${sub?`<span class="l-sub">${sub}</span>`:''}</span><span class="l-val">${val}</span></div>`;
const sblk=(val,lab,sub='',unit='')=>`<div class="sblock"><div class="sb-val">${val}${unit?` <small>${unit}</small>`:''}</div><div class="sb-lab">${lab}</div>${sub?`<div class="sb-sub">${sub}</div>`:''}</div>`;
function macroAvgRows(ds){
  return ['p','f','c'].map(x=>{
    const a=avgKey(ds,x),g=S.goals[x],pct=g?Math.min(100,a/g*100):0,over=a>g;
    return `<div class="macro-row"><div class="ms-top"><span class="ms-dot" style="background:var(--c-${x})"></span><b>${N[x]}</b><span class="m" style="font-size:12.5px">цель ${r(g)} г</span><span class="ms-val">${r(a)} <small class="m">г / день</small></span></div><div class="mini-bar"><i style="width:${pct}%;background:${over?'var(--bad)':`var(--c-${x})`}"></i></div></div>`;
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
    return `<button class="bcol${d==today?' today':''}${metric=='k'&&goalHitK(d)?' hit':''}" data-a="bar" data-i="${esc(lab)}" aria-label="${esc(lab)}"><i style="height:${h}%;animation-delay:${(i%14)*26}ms"></i></button>`;
  }).join('');
  const lab=long
    ?`<span>${new Date(ds[0]+'T12:00').getDate()} ${MONTHS_RU[new Date(ds[0]+'T12:00').getMonth()].slice(0,3)}</span><span>сегодня</span>`
    :ds.map(d=>`<span>${new Date(d+'T12:00').toLocaleDateString('ru',{weekday:'short'})}</span>`).join('');
  return `<div class="chart-wrap rise" style="--i:2">
    <div class="chart-head"><span class="c-val">${r(avgKey(ds,metric))}</span><span class="c-lab">${unit} в день · цель ${r(goal)} ${unit}</span></div>
    <div class="chart"><div class="goal-line" style="bottom:${goal/max*100}%"><span>цель</span></div>${bars}</div>
    <div class="chart-lab">${lab}</div>
    <p id="bi" class="m" style="margin-top:10px;font-size:13px" aria-live="polite">Нажмите на столбец, чтобы увидеть значение дня</p>
  </div>`;
}
function emptyState(title,text,btnHtml=''){
  return `<div class="empty rise" style="--i:2"><div class="e-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg></div><h3>${title}</h3><p>${text}</p>${btnHtml}</div>`;
}
function renderStats(){
  const ptabs=`<div class="ptabs" role="tablist" aria-label="Период">
    ${[['day','День'],['week','Неделя'],['month','Месяц'],['range','История']].map(([v,l])=>`<button data-a="sper" data-i="${v}" class="${statPeriod==v?'on':''}" role="tab" aria-selected="${statPeriod==v}">${l}</button>`).join('')}</div>`;
  let h=`<h1>Статистика</h1>${ptabs}`;
  if(statPeriod==='range')return h+rangeHTML();
  if(statPeriod==='day'){
    const t=daySum(statDay),G=S.goals,pct=G.k?Math.round(t.k/G.k*100):0,over=t.k>G.k;
    const left=Math.round(Math.abs(G.k-t.k));
    h+=`<div class="pts-head rise" style="--i:1">
      <div class="d-date"><label class="dt">${fmtDate(statDay)}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg><input type="date" id="sdp" value="${statDay}" aria-label="Выбрать дату"></label></div>
      <div class="dh-btns">${btn('sday',ICON_CHEV_L,-1,'ibtn')}${btn('sday',ICON_CHEV_R,1,'ibtn')}</div>
    </div>
    <div class="big-num rise" style="--i:2">
      <div class="bs-lab">Калории за день</div>
      <div class="bs-val">${Math.round(t.k)} <small>ккал</small></div>
      <div class="bs-sub${over?' over':''}">${over?`превышение на ${left} ккал`:`осталось ${left} ккал`} · цель ${r(G.k)} ккал · ${pct}%</div>
    </div>
    <div style="border-top:1px solid var(--sep);margin-top:16px">
      ${['p','f','c'].map(x=>{const l=G[x]-t[x],o=l<0;return `<div class="macro-row"><div class="ms-top"><span class="ms-dot" style="background:var(--c-${x})"></span><b>${N[x]}</b><span class="m" style="font-size:12.5px">цель ${r(G[x])} г</span><span class="ms-val">${r(t[x])} <small class="m">г</small></span></div><div class="mini-bar"><i style="width:${Math.min(100,t[x]/G[x]*100||0)}%;background:${o?'var(--bad)':`var(--c-${x})`}"></i></div><div class="m" style="font-size:12px;margin-top:5px">${o?'превышение на '+r(Math.abs(l))+' г':'осталось '+r(l)+' г'}</div></div>`}).join('')}
      ${srow('Записей за день',String(list(statDay).length))}
      ${srow('Цель дня',goalHitK(statDay)?`<span class="check-ok">${svgCheck}</span>`:'<span class="m">90–110% от цели</span>')}
    </div>`;
    if(hasDay(statDay)){
      h+=`<div class="sec-title">По приёмам пищи</div><div style="border-top:1px solid var(--sep)">${M.map((m,i)=>{const a=list(statDay).filter(e=>e.meal==i);if(!a.length)return'';const mt=sum(a);return srow(m,`<b>${Math.round(mt.k)}</b> ккал`,`${a.length} зап. · ${macros(mt)}`)}).join('')}</div>`;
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
    <div class="stat-blocks">
      ${sblk(Math.round(totalKey(ds,'k')),'Всего за неделю',`цель ${r(S.goals.k*7)}`,'ккал')}
      ${sblk(Math.round(avgKey(ds,'k')),'В среднем в день',`${logged.length} из 7 дней`,'ккал')}
      ${sblk(hits,'Дней в цели',`из ${logged.length} с записями`,'')}
      ${sblk(logged.length?Math.round(Math.max(...logged.map(d=>daySum(d).k))):0,'Самый большой день',logged.length?fmtDate(logged.reduce((b,d)=>daySum(d).k>=daySum(b).k?d:b,logged[0])):'нет данных','ккал')}
    </div>
    <div class="sec-title">БЖУ в среднем за день</div>
    <div style="border-top:1px solid var(--sep)">${macroAvgRows(ds)}</div>
    <div class="sec-title">Каждый день</div>
    <div style="border-top:1px solid var(--sep)">${ds.map(d=>{const t=daySum(d),hit=goalHitK(d);return `<div class="drow"><span style="min-width:0"><span class="l-lab">${new Date(d+'T12:00').toLocaleDateString('ru',{weekday:'short',day:'numeric'})}</span><span class="l-sub">${hasDay(d)?macros(t):'нет записей'}</span></span><span class="l-val">${hasDay(d)?`<b>${Math.round(t.k)}</b> ккал`:''}</span>${hit?`<span class="check-ok" title="Цель достигнута">${svgCheck}</span>`:hasDay(d)?`<span class="check-none" title="Вне диапазона цели">–</span>`:`<span class="check-none">·</span>`}</div>`}).join('')}</div>
    ${logged.length?'':'<p class="note">Записи появятся здесь после добавления еды в дневник.</p>'}`;
    return h;
  }
  const ds=[...Array(30)].map((_,i)=>shift(today,i-29));
  const prev=[...Array(30)].map((_,i)=>shift(today,i-59));
  const logged=ds.filter(hasDay),avgNow=avgKey(ds,'k'),avgPrev=avgKey(prev,'k');
  const delta=avgPrev>0?Math.round((avgNow-avgPrev)/avgPrev*100):null;
  const blocks=[0,1,2,3].map(b=>[...Array(7)].map((_,i)=>shift(today,-(b*7+(6-i)))));
  h+=metricChips+barChart(ds,statMetric)+`
  <div class="stat-blocks">
    ${sblk(Math.round(avgNow),'В среднем в день',`${logged.length} из 30 дней`,'ккал')}
    ${sblk(Math.round(totalKey(ds,'k')),'Всего за 30 дней',delta==null?'нет данных за прошлый месяц':`к прошлому месяцу ${delta>0?'+':''}${delta}%`,'ккал')}
    ${sblk(ds.filter(goalHitK).length,'Дней в цели',`из ${logged.length} с записями`,'')}
    ${sblk(delta==null?'—':delta>0?'рост':delta<0?'снижение':'без изм.','Тренд калорий',avgPrev?`было ${Math.round(avgPrev)} ккал`:'нет данных','')}
  </div>
  <div class="sec-title">БЖУ в среднем за день</div>
  <div style="border-top:1px solid var(--sep)">${macroAvgRows(ds)}</div>
  <div class="sec-title">Недели месяца</div>
  <div style="border-top:1px solid var(--sep)">${blocks.map((bd,b)=>{
    const a=avgKey(bd,'k'),older=blocks[b+1]||[...Array(7)].map((_,i)=>shift(today,-(28+(6-i))));
    const ao=avgKey(older,'k'),dd=ao>0&&a>0?Math.round((a-ao)/ao*100):null;
    const lab=b==0?'Последняя неделя':b==1?'Неделю назад':b==2?'2 недели назад':'3 недели назад';
    return `<div class="drow"><span style="min-width:0"><span class="l-lab">${lab}</span><span class="l-sub">${fmtDate(bd[0])} — ${fmtDate(bd[6])} · ${bd.filter(hasDay).length} дн. с записями</span></span>${dd!=null?`<span class="delta ${dd<0?'good':dd>0?'bad':'flat'}">${dd>0?'▲ +'+dd+'%':dd<0?'▼ '+dd+'%':'0%'}</span>`:''}<span class="l-val">${a?`<b>${Math.round(a)}</b> ккал`:''}</span></div>`;
  }).join('')}</div>
  <p class="note">Средние значения считаются по дням с записями. Данные берутся из вашего дневника за всё время хранения.</p>`;
  return h;
}

/* ————— история за период: список дней, нажатие открывает день в дневнике ————— */
function rangeHTML(){
  let a=statFrom,b=statTo;if(a>b)[a,b]=[b,a];
  const ds=[];for(let d=b;d>=a&&ds.length<400;d=shift(d,-1))ds.push(d);
  const logged=ds.filter(hasDay);
  const tot=logged.reduce((s,d)=>{const t=daySum(d);K.forEach(x=>s[x]+=t[x]);return s},{k:0,p:0,f:0,c:0});
  const avg=logged.length?tot.k/logged.length:0,hits=logged.filter(goalHitK).length;
  const dateIn=(id,v,lab)=>`<label class="rg-field"><span>${lab}</span><input type="date" id="${id}" value="${v}" max="${today}"></label>`;
  return `<div class="rg-row rise" style="--i:1">${dateIn('hfrom',a,'С')}${dateIn('hto',b,'По')}</div>
  <div class="stat-blocks rise" style="--i:2">${sblk(Math.round(avg),'В среднем в день',`${logged.length} из ${ds.length} дн.`,'ккал')}${sblk(Math.round(tot.k),'Всего за период',`${logged.length} дн. с записями`,'ккал')}${sblk(hits,'Дней в цели',logged.length?`из ${logged.length}`:'нет записей','')}</div>
  <div class="sec-title">По дням</div>
  ${logged.length?`<div class="hist-list">${logged.map(d=>{const t=daySum(d),hit=goalHitK(d);return `<button class="hist-row" data-a="histday" data-i="${d}"><span class="hr-main"><span class="hr-date">${new Date(d+'T12:00').toLocaleDateString('ru',{weekday:'short',day:'numeric',month:'short'})}</span><span class="hr-mac">${macros(t)}</span></span><span class="hr-k">${Math.round(t.k)}<small> ккал</small>${hit?`<span class="check-ok">${svgCheck}</span>`:''}</span></button>`}).join('')}</div>`:emptyState('За этот период нет записей','Выберите другие даты или добавьте еду в дневник.')}`;
}

/* ————— профиль ————— */
function profBack(title){
  return `<div class="back-row">${btn('profback','<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>Профиль','','back-btn')}</div><div class="page-title">${title}</div>`;
}
function renderProfile(){
  const P=S.profile,G=S.goals,ap=S.appearance;
  if(profPage==='personal'){
    const acts=[['sedentary','Сидячая · 1.2','Почти без движения, сидячая работа'],['light','Лёгкая · 1.375','Лёгкие тренировки 1–3 раза в неделю'],['moderate','Умеренная · 1.55','Тренировки 3–5 раз в неделю'],['active','Активная · 1.725','Тренировки 6–7 раз в неделю'],['athlete','Очень активная · 1.9','Ежедневные тяжёлые тренировки или физическая работа']];
    return profBack('Личные данные')+`<div class="rise" style="--i:1;padding-top:4px">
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
      <p class="m" style="font-size:13px;line-height:1.55;margin:6px 0 14px">${acts.find(a=>a[0]==P.activity)?.[2]||''} Данные нужны только для расчёта нормы и остаются на устройстве.</p>
      <button class="btn btn-pri" data-a="calcgoal">Рассчитать дневную цель</button>
      <p class="note">Расчёт по формуле Миффлина — Сан Жеора с коэффициентом активности. Результат попадёт в «Цели питания», где его можно поправить вручную.</p>
    </div>`;
  }
  if(profPage==='goals'){
    const kcal19=Math.round(4*G.p+9*G.f+4*G.c);
    const row=(x,lab,unitTag)=>`<div class="goal-row"><span class="g-lab">${lab}<small class="m">в день</small></span><input class="plain-input" data-g="${x}" inputmode="decimal" value="${G[x]}" aria-label="${lab}"><span class="unit-tag">${unitTag}</span></div>`;
    return profBack('Цели питания')+`
    <div class="drows rise" style="--i:1">${row('k','Калории','ккал')}${row('p','Белки','г')}${row('f','Жиры','г')}${row('c','Углеводы','г')}</div>
    <p class="note">По целям БЖУ выходит примерно <b>${kcal19} ккал</b>. Значения сохраняются автоматически при изменении.</p>
    <div class="sec-title">Распределение калорий</div>
    <div class="chips">${[['30,30,40','Сбалансированно'],['35,25,40','Больше белка'],['25,35,40','Больше жиров'],['20,30,50','Больше углеводов']].map(([v,l])=>`<button data-a="split" data-i="${v}">${l}</button>`).join('')}</div>
    <p class="note">Быстро пересчитает БЖУ от вашей цели калорий в указанной пропорции.</p>`;
  }
  if(profPage==='appearance'){
    const modes=[['auto','Система'],['light','Светлая'],['dark','Тёмная']];
    const sw=id=>`<button class="sw${ap.accent==id?' on':''}" data-a="accent" data-i="${id}" style="color:${ACCENTS[id].light.ac}" aria-label="${ACCENTS[id].label}"><span class="sw-dot" style="background:${ACCENTS[id].light.ac}">${svgCheck}</span>${ACCENTS[id].label}</button>`;
    return profBack('Внешний вид')+`
    <div class="sec-title">Режим</div>
    <div class="seg">${modes.map(([v,l])=>`<button data-a="appmode" data-i="${v}" class="${ap.mode==v?'on':''}">${l}</button>`).join('')}</div>
    <div class="sec-title">Акцентный цвет</div>
    <div class="rise" style="--i:1"><div class="swatches">
      ${ACCENT_IDS.map(sw).join('')}
      <label class="sw sw-custom${ap.accent=='custom'?' on':''}" style="color:${esc(ap.custom)}"><span class="sw-dot"><input type="color" id="customAc" value="${esc(ap.custom)}" aria-label="Свой цвет">${svgCheck}</span>Свой цвет</label>
    </div>
    <p class="note">Выбран: <b>${ap.accent=='custom'?('свой · '+ap.custom.toUpperCase()):ACCENTS[ap.accent].label}</b>. Акцент используется только для действий и выбора — данных он не касается.</p></div>
    <div class="preview-row"><span class="m" style="font-size:13px;font-weight:600">Предпросмотр</span><div class="prev-bar"><i></i></div><button class="btn btn-pri" style="width:auto;min-height:42px" data-a="noop">Кнопка</button></div>
    <p class="note">Режим «Система» следует настройке тёмной темы iOS. Светлая тема — белый холст с чёрным текстом, тёмная — чёрный холст; цвет фона не меняется от акцента.</p>`;
  }
  if(profPage==='foods'){
    return profBack('Мои продукты')+`
    ${S.mine.length?`<div class="drows rise" style="--i:1">${S.mine.map((p,i)=>`<div class="drow"><span style="min-width:0"><span class="l-lab">${name(p)}</span><span class="l-sub">${p.items?'Рецепт':Math.round(p.k)+' ккал · Б '+r(p.p)+' · Ж '+r(p.f)+' · У '+r(p.c)+' на 100 '+unit(p)}</span></span><span style="margin-left:auto;display:flex;gap:6px;flex:none">${p.items?'':btn('edm','Изменить',i,'mini-btn')}${btn('delm','Удалить',i,'mini-btn danger')}</span></div>`).join('')}</div>
    <p class="note">Чтобы изменить рецепт, откройте его из поиска, поправьте граммы ингредиентов и сохраните под тем же названием из корзины.</p>`
    :emptyState('Своих продуктов пока нет','Создавайте продукты и рецепты через кнопку «+» в дневнике — они появятся здесь.',`<button class="btn btn-ghost" data-a="gotoadd">Добавить еду</button>`)}`;
  }
  if(profPage==='data'){
    const si=storeInfo,mb=n=>n>=1e6?(n/1e6).toFixed(1)+' МБ':Math.max(1,Math.round(n/1e3))+' КБ';
    const prot=si?(si.persisted===true?'Браузер не удалит данные сам':si.persisted===false?'Браузер может очистить данные при нехватке места':'Защита недоступна в этом браузере'):'Проверяется…';
    const used=si&&si.usage?` · занято ${mb(si.usage)}`:'';
    return profBack('Данные и резервная копия')+`
    <div class="sec-title">Файл копии</div>
    <div class="drows rise" style="--i:1">
      <button class="drow" data-a="exp"><span><span class="l-lab">Сохранить копию в файл</span><span class="l-sub">все записи, продукты, цели и настройки · JSON</span></span><span class="l-val">${chev}</span></button>
      <label class="drow file-btn"><span><span class="l-lab">Восстановить из файла</span><span class="l-sub">текущие данные заменяются; перед заменой они сохранятся в копиях</span></span><span class="l-val">${chev}</span><input type="file" id="imp" accept=".json,application/json"></label>
    </div>
    <p class="note">${S.backup?('Последний файл сохранён: '+fmtDate(S.backup)+'. '):''}Файлы копий старых версий тоже подходят.</p>
    <div class="sec-title">Копии в браузере</div>
    <div class="drows"><button class="drow" data-a="bkmake"><span><span class="l-lab">Создать копию сейчас</span><span class="l-sub">хранится в этом браузере, последние ${BK_MAX}</span></span><span class="l-val">${chev}</span></button></div>
    <div class="drows" id="bkList"><div class="drow"><span class="l-sub">Загрузка…</span></div></div>
    <p class="note">Копия создаётся раз в сутки, а также перед удалением записи, заменой из файла и очисткой данных. Копии лежат в этом же браузере, поэтому файл копии всё равно стоит сохранять.</p>
    <div class="sec-title">Хранилище</div>
    <div class="drows"><div class="drow"><span style="min-width:0"><span class="l-lab">Защита от очистки</span><span class="l-sub">${prot}${used}</span></span></div></div>
    <div class="sec-title">Онлайн-поиск</div>
    <label class="field"><span>Ключ USDA API <span class="m">(необязательно)</span></span><input class="inp" id="key" value="${esc(S.usda)}" placeholder="Только для англ. запросов в USDA" autocomplete="off"></label>
    <p class="m" style="font-size:13px;line-height:1.55">Без ключа поиск идёт через Open Food Facts. С ключом англоязычные запросы сначала пробуют USDA, а при неудаче — Open Food Facts.</p>
    <div class="sec-title">Опасная зона</div>
    <div class="drows"><button class="drow danger" data-a="wipe"><span class="l-lab">Удалить все данные</span></button></div>
    <p class="note">Записи, продукты и настройки будут удалены. Последняя копия останется в разделе «Копии в браузере» и её можно восстановить.</p>`;
  }
  if(profPage==='about'){
    return profBack('О приложении')+`
    <div class="about-app rise" style="--i:1">
      <img src="icon-180.png" alt="Значок приложения Рацион" width="78" height="78">
      <h2>Рацион</h2>
      <p>Дневник питания с локальной базой продуктов, поиском по Open Food Facts и USDA, рецептами и статистикой. Версия 4.0</p>
    </div>
    <div class="drows">
      <div class="drow"><span><span class="l-lab">Хранение данных</span><span class="l-sub">IndexedDB на этом устройстве, без аккаунтов и серверов</span></span></div>
      <div class="drow"><span><span class="l-lab">Источники продуктов</span><span class="l-sub">Open Food Facts (ODbL) и USDA FoodData Central</span></span></div>
      <div class="drow"><span><span class="l-lab">Работа офлайн</span><span class="l-sub">дневник и встроенная база доступны без сети</span></span></div>
    </div>
    <p class="note">Пищевая ценность из открытых баз может содержать ошибки — проверяйте значения на упаковке для важных решений о здоровье.</p>`;
  }
  const Pname=(P.name||'').trim();
  const modeLab={auto:'Система',light:'Светлая',dark:'Тёмная'}[ap.mode];
  const acLab=ap.accent=='custom'?'Свой цвет':ACCENTS[ap.accent].label;
  const row=(page,lab,sub,val)=>`<button class="drow" data-a="profgo" data-i="${page}"><span style="min-width:0"><span class="l-lab">${lab}</span>${sub?`<span class="l-sub">${sub}</span>`:''}</span><span class="l-val">${val}${chev}</span></button>`;
  return `<h1>Профиль</h1>
  <div class="profile-head rise" style="--i:0">
    <div class="avatar">${Pname?esc(Pname[0].toUpperCase()):'<svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="3.6"/><path d="M4.5 20c1.4-3.4 4.2-5 7.5-5s6.1 1.6 7.5 5"/></svg>'}</div>
    <div><div class="p-name">${Pname?esc(Pname):'Мой профиль'}</div><div class="p-sub">${P.weight||P.height?`${P.weight?r(num(P.weight))+' кг · ':''}${P.height?r(num(P.height))+' см':''} · ${r(G.k)} ккал в день`:'Личные данные, цели и оформление'}</div></div>
  </div>
  <div class="sec-title">Личное</div>
  <div class="drows">
    ${row('personal','Личные данные',Pname?esc(Pname):'имя, возраст, рост, вес','')}
    ${row('goals','Цели питания','калории и БЖУ на день',`<b>${r(G.k)}</b>&nbsp;ккал`)}
  </div>
  <div class="sec-title">Оформление</div>
  <div class="drows">
    ${row('appearance','Внешний вид','тема и акцентный цвет',`<span class="dot-ac" style="background:var(--ac)"></span>${modeLab} · ${acLab}`)}
  </div>
  <div class="sec-title">Данные</div>
  <div class="drows">
    ${row('foods','Мои продукты и рецепты','',String(S.mine.length))}
    ${row('data','Резервная копия',S.backup?('последняя: '+fmtDate(S.backup)):'экспорт и восстановление JSON','')}
    ${row('about','О приложении','','')}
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
  let h=!storeOK?storeErrHTML():tab==0?renderDiary():tab==1?renderStats():renderProfile();
  $('#v').innerHTML=h;
  last=JSON.stringify(S.days);
  const tabBtn=(i,l)=>`<button class="tab${tab==i?' on':''}" data-a="tab" data-i="${i}"${tab==i?' aria-current="page"':''}>${NAV_ICONS[i]}${l}</button>`;
  $('#nv').innerHTML=tabBtn(0,'Дневник')+tabBtn(1,'Статистика')
    +`<button class="nav-add" data-a="fab" aria-label="Добавить еду"><span class="nav-add-c"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></span></button>`
    +tabBtn(2,'Профиль');
  if(tab==0)requestAnimationFrame(()=>animateGauge(lastGauge));
  if(tab==2&&profPage==='data'&&storeOK)fillBackups();
  if(keepScroll)requestAnimationFrame(()=>scrollTo(0,y));
}

/* ————— сканер штрихкодов: код грузится только при первом открытии ————— */
let _scanLoad=null;
function loadScanner(){
  if(window.openBarcodeScanner)return Promise.resolve();
  if(_scanLoad)return _scanLoad;
  const load=src=>new Promise((ok,no)=>{const e=document.createElement('script');e.src=src;e.onload=ok;e.onerror=()=>no(new Error(src));document.head.appendChild(e)});
  _scanLoad=load('barcode-core.js').then(()=>load('product-lookup.js')).then(()=>load('scanner.js')).catch(err=>{_scanLoad=null;throw err});
  return _scanLoad;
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
  if(pendingReload)setTimeout(()=>{pendingReload=false;reloadFromStore()},320);
  if(instant||REDUCED()){sh.hidden=true;sh.classList.remove('closing');return}
  sh.classList.add('closing');
  setTimeout(()=>{sh.hidden=true;sh.classList.remove('closing')},270);
}
const close=closeSheet;

/* ————— поиск по локальной базе ————— */
function basketHTML(){
  if(!basket.length)return'';
  return `<div class="basket-panel">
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
  const mealSeg=`<div class="seg" style="margin:0 0 14px" aria-label="Приём пищи">${M.map((m,i)=>btn('mealset',m,i,meal==i?'on':'')).join('')}</div>`;
  openSheet(`<div class="sheet-head"><h2>Добавить еду</h2>${btn('x','<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M5 5l14 14M19 5L5 19"/></svg>','','ibtn')}</div>
  ${mealSeg}
  <div class="search-field"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.8-3.8"/></svg><input id="q" class="inp" type="search" placeholder="Найти продукт" aria-label="Найти продукт" enterkeyhint="search" autocomplete="off" autocapitalize="off" value="${esc(query)}"></div>
  <button class="btn btn-pri scan-entry" data-a="scan" aria-label="Сканировать штрихкод"><svg viewBox="0 0 24 24"><path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M4 12h16"/></svg>Сканировать штрихкод</button>
  <div class="pair2">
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
    return `<div style="display:flex;align-items:center;gap:6px">
      <button class="result-row" data-a="pick" data-i="${i}" style="flex:1;min-width:0">
        <span style="min-width:0"><span class="r-name">${fav?'<span class="star">★</span>':''}${name(p)}</span><span class="r-sub">${p.items?'Рецепт · ':''}${Math.round(p.k)} ккал на 100 ${unit(p)} · ${macros(p)}</span></span>
        <span class="r-kcal">${Math.round(p.k)}<small>ккал / 100 ${unit(p)}</small></span>
      </button>
      ${lastq(p)?`<button class="quick-btn" data-a="quick" data-i="${i}" aria-label="Быстро добавить ${r(lastq(p))} ${unit(p)}">+ ${r(lastq(p))} ${unit(p)}</button>`:''}
    </div>`;
  }).join('');
  res.innerHTML=(srcLabel?`<div class="src-label">${esc(srcLabel)}</div>`:'')+(found.length?`<div class="res-rows">${rows}</div>`:'<p class="m" style="padding:14px 0">Ничего не найдено в локальной базе. Запустите онлайн-поиск кнопкой выше или создайте свой продукт.</p>');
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
          <button class="btn btn-ghost" data-a="more">Добавить и ещё</button>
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
    <div class="gpresets">${[-1,1,-5,5].map(x=>btn('step',(x>0?'+':'−')+Math.abs(x),x)).join('')}<span class="m" style="align-self:center;padding:0 2px">·</span>${[50,100,200].map(x=>btn('grampreset',String(x),x)).join('')}</div>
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
  panel.innerHTML=g
    ?`<span class="t-lab">Итого</span><span><span class="t-kcal">${r(t.k)} ккал</span><span class="t-mac">${macros(t)} · ${r(g)} ${unit(sel)}</span></span>`
    :`<span class="t-lab">Количество</span><span><span class="t-kcal">не указано</span></span>`;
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
  <p class="m" id="khint" style="font-size:13px;margin:4px 0 0;font-weight:600"></p>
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
const push=(a,d=day)=>{S.days[d]=[...list(d),...a.map(e=>({n:e.n,k:+e.k||0,p:+e.p||0,f:+e.f||0,c:+e.c||0,g:+e.g||0,meal:e.meal??meal,u:e.u,id:uid()}))]};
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
  if(e)e.innerHTML=`<div class="err-panel" role="alert"><svg viewBox="0 0 24 24"><path d="M12 4L2.5 20h19L12 4zM12 10v5M12 18.2v.2"/></svg><span class="e-txt"><b>Онлайн-поиск не выполнился</b>${esc(text)}</span><button class="btn btn-ghost" style="min-height:40px;flex:none" data-a="net">Повторить</button></div>`;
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
  mealset:i=>{meal=+i;search()},
  x:async()=>{if(!basket.length||await confirmDlg('Закрыть без добавления?','Выбранные продукты не попадут в дневник.','Закрыть',false))closeSheet()},
  back:()=>{if(sheetFrom==='entry')closeSheet();else if(sheetFrom==='profile'){closeSheet(true);render()}else search()},
  undo:()=>{try{S.days=JSON.parse($('#toast').dataset.b||'{}')}catch(e){S.days={}}$('#toast').hidden=true;save();render()},
  sug:x=>{query=x;const q=$('#q');if(q){q.value=x;results()}},
  net:()=>{net()},
  scan:()=>{loadScanner().then(()=>window.openBarcodeScanner&&window.openBarcodeScanner()).catch(()=>alertDlg('Сканер недоступен','Не удалось загрузить модуль сканирования. Проверьте подключение и попробуйте ещё раз. Продукты можно добавить вручную через «Свой продукт».'))},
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
  del:()=>{snapshot('before-delete');S.days[day]=list().filter(e=>e!==edit);done()},
  rep:i=>{const d=Object.keys(S.days).filter(d=>d<day&&list(d).some(e=>e.meal==i)).sort().pop();if(!d)return;push(list(d).filter(e=>e.meal==i));done()},
  copy:async()=>{const a=list(shift(day,-1));if(!a.length){await alertDlg('Вчерашний день пуст','За вчера записей не было.');return}if(!list().length||await confirmDlg('Скопировать вчера?','Вчерашние записи добавятся к уже имеющимся сегодня.','Добавить',false)){push(a);done()}},
  edm:i=>{formProf=true;form(S.mine[+i],true)},
  delm:async i=>{
    const p=S.mine[+i];if(!p)return;
    if(await confirmDlg('Удалить продукт?',`«${p.n}» будет удалён из ваших продуктов.`,'Удалить')){
      snapshot('before-delete');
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
      snapshot('before-delete');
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
  reload:()=>location.reload(),
  histday:i=>{day=i;tab=0;profPage=null;render();scrollTo(0,0);pageIn()},
  bkmake:async()=>{const ok=await snapshot('manual');flash(ok?'Копия создана':'Не удалось создать копию');fillBackups()},
  bkrestore:i=>restoreBackup(i),
  exp:()=>{
    const payload=JSON.stringify(S);
    const file=new File([payload],`racion-${iso(new Date())}.json`,{type:'application/json'});
    const download=()=>{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([payload],{type:'application/json'}));a.download=file.name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),4000);mark()};
    if(/iPhone|iPad/.test(navigator.userAgent)&&navigator.canShare?.({files:[file]})){
      navigator.share({files:[file]}).then(mark,()=>{});
    }else download();
  },
  wipe:async()=>{
    if(!await confirmDlg('Удалить все данные?','Записи, продукты и настройки будут удалены. Последняя копия останется в разделе «Копии в браузере» — её можно восстановить.','Удалить всё'))return;
    await snapshot('before-wipe');
    try{await clearStores()}catch(e){await alertDlg('Не удалось удалить данные','Попробуйте ещё раз.');return}
    location.reload();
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
    let next;
    try{next=migrate(checkBackup(JSON.parse(await f.text())))}
    catch(err){t.value='';await alertDlg('Неподходящий файл',err.message==='version'?'Эта копия сделана в неизвестной версии приложения.':'Это не файл копии приложения Рацион, или он повреждён. Данные не изменены.');return}
    if(!await confirmDlg('Заменить текущие данные?',`В копии ${countEntries(next)} зап. Текущие данные будут заменены. Перед заменой они сохранятся в копиях.`,'Восстановить',false)){t.value='';return}
    await snapshot('before-import');
    S=next;save();$('#toast').hidden=true;render();flash('Данные восстановлены из файла');t.value='';
    return;
  }
  if(t.id=='hfrom'){if(t.value)statFrom=t.value;render(true);return}
  if(t.id=='hto'){if(t.value)statTo=t.value;render(true);return}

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
addEventListener('click',e=>{if(['dp','sdp','hfrom','hto'].includes(e.target.id))try{e.target.showPicker()}catch(err){}});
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

/* ————— хранилище: IndexedDB «racion» v3 —————
   kv/s — рабочие данные (одна запись). products — кэш сканера.
   backups — снимки данных, которые не трогаются при очистке рабочих данных.
   Миграция v2→v3 только добавляет хранилище backups; существующие не удаляются.
   Пока данные не прочитаны, сохранение заблокировано: пустой дневник никогда
   не записывается поверх настоящих данных. */
const BK_MAX=20;
const REASON={auto:'Ежедневная',manual:'Создана вручную','before-delete':'Перед удалением записи','before-import':'Перед заменой из файла','before-restore':'Перед восстановлением','before-wipe':'Перед очисткой данных'};
let storeOK=false,storeMsg='',storeInfo=null,bc=null,warnedSave=false,pendingReload=false;
function storeFail(msg){storeOK=false;storeMsg=msg;render()}
function openStore(){
  let req;
  try{req=indexedDB.open('racion',3)}catch(e){storeFail('Браузер не открыл хранилище. Откройте приложение в обычной вкладке, не в приватном режиме.');return}
  req.onupgradeneeded=()=>{
    const d=req.result;
    if(!d.objectStoreNames.contains('kv'))d.createObjectStore('kv');
    if(!d.objectStoreNames.contains('products'))d.createObjectStore('products',{keyPath:'code'});
    if(!d.objectStoreNames.contains('backups'))d.createObjectStore('backups',{autoIncrement:true});
  };
  req.onerror=()=>storeFail('Не удалось открыть хранилище данных. Проверьте настройки браузера и попробуйте снова.');
  req.onblocked=()=>storeFail('Хранилище занято другой вкладкой Рациона. Закройте лишние вкладки и обновите страницу.');
  req.onsuccess=()=>{
    db=req.result;
    db.onversionchange=()=>{storeOK=false;storeMsg='Приложение обновилось в другой вкладке. Обновите страницу, чтобы продолжить.';try{db.close()}catch(e){}render()};
    let q;
    try{q=db.transaction('kv').objectStore('kv').get('s')}catch(e){storeFail('Не удалось прочитать данные. Обновите страницу.');return}
    q.onsuccess=()=>{
      try{if(q.result)S=migrate(q.result)}
      catch(e){storeFail('Сохранённые данные не читаются. Новые записи не сохраняются, чтобы не перезаписать их. Обратитесь к разработчику или восстановите файл копии.');return}
      for(const p of[...S.fav,...S.recent])if(!p.mine)p.n=clean(p.n);
      storeOK=true;
      render();
      requestPersist();
      maybeAutoBackup();
      setupSync();
    };
    q.onerror=()=>storeFail('Не удалось прочитать данные. Обновите страницу, чтобы повторить.');
  };
}
function storeErrHTML(){
  return `<div class="store-err rise" role="alert"><h3>Данные не загружены</h3><p>${esc(storeMsg)}</p><button class="btn btn-pri" data-a="reload">Обновить страницу</button></div>`;
}
function save(){
  if(!storeOK){
    if(!warnedSave){warnedSave=true;alertDlg('Изменения не сохранены','Хранилище недоступно. Обновите страницу. Если ошибка повторяется, откройте приложение в обычной вкладке браузера.')}
    return false;
  }
  try{
    const tx=db.transaction('kv','readwrite');
    tx.objectStore('kv').put(S,'s');
    tx.oncomplete=()=>{try{bc&&bc.postMessage('changed')}catch(e){}};
    tx.onerror=tx.onabort=()=>alertDlg('Не удалось сохранить данные','Проверьте место на устройстве и повторите действие. Изменения остались на экране.');
  }catch(e){alertDlg('Не удалось сохранить данные','Повторите действие. Если ошибка повторяется, перезагрузите страницу.')}
  return true;
}
function countEntries(s){let n=0;for(const d in s.days)n+=(s.days[d]||[]).length;return n}
function hasUserData(s){return countEntries(s)>0||(s.mine||[]).length>0}
/* Снимок текущих данных. Клонирование синхронное: вызов ДО изменения S сохраняет прежнее состояние. */
function snapshot(reason){
  return new Promise(res=>{
    if(!db||!storeOK){res(false);return}
    let payload;
    try{payload={at:Date.now(),reason,count:countEntries(S),state:JSON.parse(JSON.stringify(S))}}catch(e){res(false);return}
    const tx=db.transaction('backups','readwrite');
    tx.objectStore('backups').add(payload);
    tx.oncomplete=()=>{pruneBackups();res(true)};
    tx.onerror=tx.onabort=()=>res(false);
  });
}
function pruneBackups(){
  if(!db)return;
  const tx=db.transaction('backups','readwrite'),st=tx.objectStore('backups'),q=st.getAllKeys();
  q.onsuccess=()=>{const ks=q.result;ks.slice(0,Math.max(0,ks.length-BK_MAX)).forEach(k=>st.delete(k))};
}
function listBackups(){
  return new Promise(res=>{
    if(!db)return res([]);
    const out=[];
    const req=db.transaction('backups').objectStore('backups').openCursor(null,'prev');
    req.onsuccess=()=>{const c=req.result;if(c){const v=c.value;out.push({id:c.key,at:v.at,reason:v.reason,count:v.count});c.continue()}else res(out)};
    req.onerror=()=>res(out);
  });
}
async function maybeAutoBackup(){
  if(!storeOK||!hasUserData(S))return;
  const last=(await listBackups())[0];
  if(!last||Date.now()-last.at>24*3600e3)await snapshot('auto');
}
async function restoreBackup(id){
  const rec=await new Promise(res=>{const q=db.transaction('backups').objectStore('backups').get(+id);q.onsuccess=()=>res(q.result||null);q.onerror=()=>res(null)});
  if(!rec){await alertDlg('Копия не найдена','Возможно, её удалили при очистке старых копий.');return}
  let next;
  try{next=migrate(checkBackup(rec.state))}catch(e){await alertDlg('Копия повреждена','Эту копию не удалось прочитать. Текущие данные не изменены.');return}
  if(!await confirmDlg('Восстановить копию?',`Копия от ${fmtStamp(rec.at)}: ${rec.count} зап. Текущие данные будут заменены. Перед этим текущее состояние сохранится в копиях.`,'Восстановить',false))return;
  await snapshot('before-restore');
  S=next;save();profPage='data';render(true);flash('Данные восстановлены из копии');
}
/* Проверка файла копии: отсекает неверную структуру до того, как что-то заменится. */
function checkBackup(j){
  const bad=m=>{throw new Error(m)};
  if(!j||typeof j!=='object'||Array.isArray(j))bad('format');
  if(j.v!==1&&j.v!==2)bad('version');
  if(!j.days||typeof j.days!=='object'||Array.isArray(j.days))bad('format');
  if(!Array.isArray(j.mine))bad('format');
  const days={};
  for(const d of Object.keys(j.days)){
    if(!/^\d{4}-\d{2}-\d{2}$/.test(d))bad('format');
    const a=j.days[d];if(!Array.isArray(a))bad('format');
    days[d]=a.map(e=>{
      if(!e||typeof e.n!=='string')bad('format');
      const o={n:e.n,g:+e.g||0,u:e.u,meal:Math.min(3,Math.max(0,+e.meal||0)),id:e.id?String(e.id):uid()};
      K.forEach(x=>{const v=+e[x]||0;if(!Number.isFinite(v)||v<0)bad('format');o[x]=v});
      if(!Number.isFinite(o.g)||o.g<0)bad('format');
      return o;
    });
  }
  return{...j,days,mine:j.mine.filter(p=>p&&typeof p.n==='string')};
}
/* Другая вкладка сохранила данные: подхватываем, чтобы не перезаписать их устаревшим состоянием. */
function reloadFromStore(){
  if(!db||!storeOK)return;
  if(!$('#sh').hidden){pendingReload=true;return}
  let q;try{q=db.transaction('kv').objectStore('kv').get('s')}catch(e){return}
  q.onsuccess=()=>{
    if(!q.result)return;
    let next;try{next=migrate(q.result)}catch(e){return}
    if(JSON.stringify(next)!==JSON.stringify(S)){S=next;render(true)}
  };
}
function setupSync(){
  try{bc=new BroadcastChannel('racion-sync');bc.onmessage=()=>reloadFromStore()}catch(e){bc=null}
}
async function requestPersist(){
  try{
    if(navigator.storage?.persist)await navigator.storage.persist();
    const persisted=navigator.storage?.persisted?await navigator.storage.persisted():null;
    const est=navigator.storage?.estimate?await navigator.storage.estimate():null;
    storeInfo={persisted,usage:est&&est.usage,quota:est&&est.quota};
    if(tab==2&&profPage==='data'&&storeOK)render(true);
  }catch(e){}
}
async function fillBackups(){
  const box=$('#bkList');if(!box||!db)return;
  const list=await listBackups();
  if(!box.isConnected)return;
  box.innerHTML=list.length
    ?list.map(b=>`<div class="drow bk-row"><span style="min-width:0"><span class="l-lab">${fmtStamp(b.at)}</span><span class="l-sub">${REASON[b.reason]||esc(b.reason)} · ${b.count} зап.</span></span>${btn('bkrestore','Восстановить',b.id,'mini-btn')}</div>`).join('')
    :`<div class="drow"><span class="l-sub">Копий пока нет. Первая появится автоматически в течение дня или перед удалением записи.</span></div>`;
}
function clearStores(){
  return new Promise((res,rej)=>{
    const tx=db.transaction(['kv','products'],'readwrite');
    tx.objectStore('kv').clear();tx.objectStore('products').clear();
    tx.oncomplete=res;tx.onerror=tx.onabort=()=>rej(tx.error||new Error('clear'));
  });
}
function flash(t){const el=$('#toast');el.hidden=false;el.textContent=t;clearTimeout(timer);timer=setTimeout(()=>el.hidden=true,3000)}
const fmtStamp=t=>new Date(t).toLocaleString('ru',{day:'numeric',month:'long',hour:'2-digit',minute:'2-digit'});
openStore();
if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js').catch(()=>{});
addEventListener('visibilitychange',()=>{
  if(document.hidden)return;
  const n=iso(new Date());
  if(n!=today){
    if(day==today)day=n;
    if(statDay==today)statDay=n;
    today=n;render();
  }else reloadFromStore();
});
