'use strict';
const $=id=>document.getElementById(id);
const sensors=[['Ts','soba','Ts_min','Ts_max','#4169e1'],['Tz','zunanja','Tz_min','Tz_max','#dc143c'],['Tm','mansarda','Tm_min','Tm_max','#228b22'],['Tg','garaža','Tg_min','Tg_max','#9400d3'],['Twc','sanitarije','Twc_min','Twc_max','#ff8c00'],['Tmost','mošt','Tmost_min','Tmost_max','#0097a7'],['Tklet','klet','Tklet_min','Tklet_max','#795548']];
const months=['','januar','februar','marec','april','maj','junij','julij','avgust','september','oktober','november','december'];
const api='https://api.github.com/repos/Litmerk-temperature/Temperature-Litmerk/contents/';
const raw='https://raw.githubusercontent.com/Litmerk-temperature/Temperature-Litmerk/main/';
const LIST_INTERVAL=900000, RETRY_INTERVAL=60000;
let lastList=0,nextList=0,running=false,queued=false,forceQueued=false;
let files=[],rows=[],year=0,month=0,selectedDay=1,folder='meseci',generation=0,followLatest=true;
const fmt=n=>n===null||!Number.isFinite(n)?'–':n.toFixed(1).replace('.',',')+' °C';
const status=(message,error=false)=>{$('busy').textContent=message;$('busy').className=error?'error':'';};
function mode(){ $('mode').textContent=followLatest?'Samodejno spremljanje':'Pregled zgodovine'; $('mode').dataset.live=String(followLatest); }
function init(){
 $('source').onchange=()=>{folder=$('source').value;generation++;lastList=nextList=0;files=[];rows=[];year=month=0;followLatest=true;mode();$('year').innerHTML=$('month').innerHTML='';$('year').disabled=$('month').disabled=true;render();refresh(true)};
 $('year').onchange=()=>{followLatest=false;mode();generation++;fillMonths(+$('year').value);refresh(false)};
 $('month').onchange=()=>{followLatest=false;mode();generation++;refresh(false)};
 $('prev').onclick=()=>chooseDay(selectedDay-1);$('next').onclick=()=>chooseDay(selectedDay+1);$('day').oninput=e=>chooseDay(+e.target.value);
 $('latest').onclick=()=>{followLatest=true;mode();refresh(true)};
 $('chart').addEventListener('pointerdown',pointerDay);$('chart').addEventListener('pointermove',e=>{if(e.buttons)pointerDay(e)});
 window.addEventListener('resize',()=>requestAnimationFrame(draw));
 if('serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).catch(()=>{});
 mode();refresh(true);setInterval(()=>{if(!document.hidden)refresh(false)},60000);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh(true)});
 window.addEventListener('pageshow',e=>{if(e.persisted)refresh(true)});
 window.addEventListener('online',()=>refresh(true));
}
function fillMonths(y,m){const el=$('month');el.innerHTML='';files.filter(f=>f.year===y).forEach(f=>el.add(new Option(months[f.month],f.month)));el.disabled=!el.options.length;if(m&&[...el.options].some(o=>+o.value===m))el.value=String(m);else el.selectedIndex=el.options.length-1;}
function selectFile(){const last=files[files.length-1];if(!last)return;const y=$('year'),target=followLatest?last:files.find(f=>f.year===+y.value&&f.month===+$('month').value)||last;y.innerHTML='';[...new Set(files.map(f=>f.year))].forEach(n=>y.add(new Option(n,n)));y.disabled=false;y.value=String(target.year);fillMonths(target.year,target.month);}
function merge(entries){const map=new Map(files.map(f=>[f.year*12+f.month,f]));for(const f of entries)map.set(f.year*12+f.month,f);files=[...map.values()].sort((a,b)=>a.year-b.year||a.month-b.month);}
async function request(url,options={},reader='text'){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
 try{const r=await fetch(url,{...options,cache:'no-store',signal:controller.signal});return {r,data:r.ok?await r[reader]():null};}finally{clearTimeout(timer)}
}
async function refresh(force=false){
 if(running){queued=true;forceQueued=forceQueued||force;return;}
 running=true;const g=generation,source=folder;let warning='';
 try{
 const now=Date.now();
 if(now>=nextList&&(force||!files.length||now-lastList>=LIST_INTERVAL)){
 nextList=now+RETRY_INTERVAL;
 try{const {r,data}=await request(api+source+'?ref=main&t='+now,{headers:{Accept:'application/vnd.github+json'}},'json');if(g!==generation)return;
 if(!r.ok){if(r.status===403||r.status===429){const reset=Number(r.headers.get('x-ratelimit-reset'))*1000;nextList=Math.max(now+900000,reset+1000);}throw Error('seznam HTTP '+r.status);}
 if(!Array.isArray(data))throw Error('Neveljaven seznam');const next=[];for(const f of data){const m=/^(\d{2})_(\d{1,2})TEM\.TXT$/i.exec(f.name||'');if(m&&f.type==='file'&&+m[2]>=1&&+m[2]<=12)next.push({year:2000+(+m[1]),month:+m[2],name:f.name,sha:f.sha});}if(!next.length)throw Error('Ni mesečnih datotek');merge(next);lastList=Date.now();nextList=lastList+RETRY_INTERVAL;
 }catch(e){if(g!==generation)return;warning=e.message;}
 }
 if(g!==generation)return;
 if(!files.length)throw Error(warning||'Čakam na seznam datotek');
 if(followLatest){
 // A missing next month is normal. Never let a list failure skip this probe.
 for(let i=0;i<3;i++){
 const last=files[files.length-1],ny=last.year+(last.month===12?1:0),nm=last.month===12?1:last.month+1;if(ny>2099)break;
 const name=String(ny%100).padStart(2,'0')+'_'+nm+'TEM.TXT';
 try{const {r,data}=await request(raw+source+'/'+name+'?t='+Date.now());if(g!==generation)return;if(r.status===404)break;if(!r.ok)throw Error('nov mesec HTTP '+r.status);if(!parse(data).length)break;merge([{year:ny,month:nm,name}]);}catch(e){warning=e.message;break;}
 }
 }
 if(g!==generation)return;selectFile();await loadMonth(false,g);if(g===generation&&warning)$('busy').textContent+=' | '+warning+' – ponovni poskus';
 }catch(e){if(g===generation)status('Napaka: '+e.message,true)}finally{running=false;if(queued){const f=forceQueued;queued=forceQueued=false;refresh(f);}}
}
function parse(text){
 const lines=text.replace(/^\uFEFF/,'').replace(/\r/g,'').split('\n');const h=lines.findIndex(s=>s.includes('Ts_min')&&s.includes('Ts_max'));if(h<0)throw Error('Manjka glava datoteke.');const headers=lines[h].split(';').map(s=>s.trim());const ix={};headers.forEach((x,i)=>ix[x]=i);for(const s of sensors.slice(0,5))if(ix[s[2]]===undefined||ix[s[3]]===undefined)throw Error('Manjka '+s[2]+' ali '+s[3]);
 const result=new Map();for(const line of lines.slice(h+1)){if(!line.trim())continue;const p=line.split(';');let match=/^(\d{1,2})(?:[.\/-]|$)/.exec((p[0]||'').trim());if(!match)match=/^(\d{1,2})[.\/-]/.exec((p[1]||'').trim());if(!match)continue;const d=+match[1];if(d<1||d>31)continue;const o={Day:d,Time:/^\d{1,2}:\d{2}:\d{2}$/.test((p[1]||'').trim())?p[1].trim():''};for(const s of sensors)for(const key of [s[2],s[3]]){const v=(p[ix[key]]||'').trim().replace(',','.');o[key]=v!==''&&Number.isFinite(Number(v))?Number(v):null}result.set(d,o);}
 return [...result.values()].sort((a,b)=>a.Day-b.Day);
}
async function loadMonth(reset=false,g=generation){
 const y=+$('year').value,m=+$('month').value,source=folder,f=files.find(x=>x.year===y&&x.month===m);if(!f)return;const changed=y!==year||m!==month;
 try{const {r,data:bytes}=await request(raw+source+'/'+encodeURIComponent(f.name)+'?t='+Date.now(),{},'arrayBuffer');if(!r.ok)throw Error('GitHub HTTP '+r.status);if(g!==generation)return;let txt=new TextDecoder('utf-8').decode(bytes);if(txt.includes('\uFFFD'))txt=new TextDecoder('windows-1250').decode(bytes);const next=parse(txt);if(g!==generation)return;year=y;month=m;rows=next;if(reset||changed||followLatest)selectedDay=rows.length?rows[rows.length-1].Day:1;selectedDay=Math.min(selectedDay,new Date(year,month,0).getDate());render();const last=rows[rows.length-1];status(f.name+' | '+rows.length+' dni'+(last&&last.Time?' | zadnji zapis: '+last.Day+'.'+month+'. '+last.Time:'')+' | osveženo '+new Date().toLocaleTimeString('sl-SI'));}catch(e){if(g===generation)status('Napaka v '+f.name+': '+e.message,true)}
}
function render(){if(!year||!month){$('stats').textContent='Ni podatkov';$('dayInfo').textContent='Nalagam podatke ...';draw();return;}$('day').max=new Date(year,month,0).getDate();$('day').value=selectedDay;renderStats();renderDay();requestAnimationFrame(draw);}
function renderStats(){$('statsTitle').textContent='MIN / MAX – '+months[month]+' '+year;$('stats').className='';$('stats').innerHTML=sensors.map(s=>{let lo=null,hi=null,ld=null,hd=null;for(const r of rows){const a=r[s[2]],b=r[s[3]];if(a!==null&&(lo===null||a<lo)){lo=a;ld=r.Day}if(b!==null&&(hi===null||b>hi)){hi=b;hd=r.Day}}return `<div class="sensor"><strong style="color:${s[4]}">${s[0]} (${s[1]})</strong><div class="stats"><div class="stat">MIN: ${fmt(lo)}<small>${ld?ld+'. '+month+'. '+year:''}</small></div><div class="stat">MAX: ${fmt(hi)}<small>${hd?hd+'. '+month+'. '+year:''}</small></div></div></div>`}).join('');}
function chooseDay(d){if(!year||!month)return;followLatest=false;mode();selectedDay=Math.min(new Date(year,month,0).getDate(),Math.max(1,d));$('day').value=selectedDay;renderDay();draw()}
function renderDay(){const r=rows.find(x=>x.Day===selectedDay);$('dayInfo').innerHTML='<strong>'+selectedDay+'. '+months[month]+' '+year+(r&&r.Time?' | '+r.Time:'')+'</strong>'+(r?'<div style="display:flex;gap:8px 18px;flex-wrap:wrap;margin-top:7px">'+sensors.map(s=>`<span><b style="color:${s[4]}">${s[0]}:</b> ${fmt(r[s[2]])} / ${fmt(r[s[3]])}</span>`).join('')+'</div>':'<p>Za ta dan ni podatkov.</p>')}
function pointerDay(e){if(!rows.length)return;const r=$('chart').getBoundingClientRect(),x=e.clientX-r.left;chooseDay(Math.round(1+(x-49)/Math.max(1,r.width-63)*(new Date(year,month,0).getDate()-1)))}
function draw(){const c=$('chart'),r=c.getBoundingClientRect();if(!r.width||!r.height)return;const dpr=Math.min(2,devicePixelRatio||1);c.width=Math.round(r.width*dpr);c.height=Math.round(r.height*dpr);const ctx=c.getContext('2d');ctx.scale(dpr,dpr);const w=r.width,h=r.height,L=49,R=14,T=15,B=34,pw=Math.max(10,w-L-R),ph=Math.max(10,h-T-B);if(!rows.length){ctx.fillStyle='#6b7890';ctx.textAlign='center';ctx.fillText('Ni podatkov za prikaz',w/2,h/2);return}let lo=Infinity,hi=-Infinity;for(const row of rows)for(const s of sensors)for(const k of [s[2],s[3]])if(row[k]!==null){lo=Math.min(lo,row[k]);hi=Math.max(hi,row[k])}if(!Number.isFinite(lo)){lo=0;hi=40}lo=Math.floor(lo-1);hi=Math.ceil(hi+1);if(hi-lo<5){lo-=2;hi+=2}const days=new Date(year,month,0).getDate(),px=d=>L+(d-1)/(days-1)*pw,py=v=>T+(hi-v)/(hi-lo)*ph;ctx.font='12px system-ui';ctx.lineWidth=1;ctx.textAlign='right';for(let i=0;i<=5;i++){const v=lo+(hi-lo)*i/5,y=py(v);ctx.strokeStyle='#e4eaf2';ctx.beginPath();ctx.moveTo(L,y);ctx.lineTo(w-R,y);ctx.stroke();ctx.fillStyle='#53657b';ctx.fillText(v.toFixed(1).replace(/\.0$/,'')+'°',L-6,y+4)}ctx.textAlign='center';const stride=w<440?5:w<800?3:2;for(let d=1;d<=days;d++)if(d===1||d===days||d%stride===0){ctx.fillStyle='#69788c';ctx.fillText(d+'.',px(d),h-10)}for(const s of sensors)for(let k=2;k<=3;k++){ctx.strokeStyle=s[4];ctx.fillStyle=s[4];ctx.lineWidth=k===3?2:1.4;ctx.setLineDash(k===2?[5,4]:[]);ctx.beginPath();let prev=null;for(const row of rows){const v=row[s[k]];if(v===null){prev=null;continue}if(prev===null||row.Day!==prev+1)ctx.moveTo(px(row.Day),py(v));else ctx.lineTo(px(row.Day),py(v));prev=row.Day}ctx.stroke();ctx.setLineDash([]);for(const row of rows)if(row[s[k]]!==null){ctx.beginPath();ctx.arc(px(row.Day),py(row[s[k]]),2,0,Math.PI*2);ctx.fill()}}ctx.strokeStyle='#46576b';ctx.lineWidth=1;const x=px(selectedDay);ctx.beginPath();ctx.moveTo(x,T);ctx.lineTo(x,h-B);ctx.stroke();}
window.addEventListener('DOMContentLoaded',init);
