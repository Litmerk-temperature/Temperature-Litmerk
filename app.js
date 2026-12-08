'use strict';
const $=id=>document.getElementById(id);
const sensors=[['Ts','soba','Ts_min','Ts_max','#254fc4'],['Tz','zunanja','Tz_min','Tz_max','#bd1638'],['Tm','mansarda','Tm_min','Tm_max','#18752b'],['Tg','garaža','Tg_min','Tg_max','#8200b7'],['Twc','sanitarije','Twc_min','Twc_max','#a65300'],['Tmost','mošt','Tmost_min','Tmost_max','#007b89'],['Tklet','klet','Tklet_min','Tklet_max','#795548']];
const cssColor=name=>getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const sensorColor=s=>cssColor("--sensor-"+sensors.indexOf(s));
const displaySensors=[1,0,2,3,4,6,5].map(i=>sensors[i]);
const visible=new Set(sensors.map(s=>s[0]));
function resetVisibility(){for(const s of sensors)visible.add(s[0]);}
const months=['','januar','februar','marec','april','maj','junij','julij','avgust','september','oktober','november','december'];
const api='https://api.github.com/repos/Litmerk-temperature/Temperature-Litmerk/contents/';
const raw='https://raw.githubusercontent.com/Litmerk-temperature/Temperature-Litmerk/main/';
const LIST_INTERVAL=900000, RETRY_INTERVAL=60000;
let lastList=0,nextList=0,running=false,queued=false,forceQueued=false;
let files=[],rows=[],year=0,month=0,selectedDay=1,generation=0,followLatest=true;
const fmt=n=>n===null||!Number.isFinite(n)?'–':n.toFixed(1).replace('.',',')+' °C';
let lastRefresh=null,refreshError=false,lastMeasurement=null;
const status=(message,error=false)=>{refreshError=error;if(!error)lastRefresh=new Date();mode();$('latest').title=error?message:'Klik za najnovejše podatke';};
function mode(){ const b=$('latest');b.textContent=lastRefresh?lastRefresh.toLocaleDateString('sl-SI')+' '+lastRefresh.toLocaleTimeString('sl-SI'):'–';b.dataset.state=refreshError?'error':followLatest?'live':'history';b.setAttribute('aria-label',(refreshError?'Napaka osveževanja':followLatest?'Samodejno spremljanje':'Pregled zgodovine')+'; klik za najnovejše podatke'); }
function init(){
 $('exportPNG').onclick=exportPNG;$('exportCSV').onclick=exportCSV;setInterval(checkStale,30000);
 $('year').onchange=()=>{followLatest=false;mode();generation++;fillMonths(+$('year').value);refresh(false)};
 $('month').onchange=()=>{followLatest=false;mode();generation++;refresh(false)};
 $('prev').onclick=()=>chooseDay(selectedDay-1);$('next').onclick=()=>chooseDay(selectedDay+1);$('day').oninput=e=>chooseDay(+e.target.value);
 $('latest').onclick=()=>{generation++;resetVisibility();followLatest=true;mode();render();refresh(true)};
 $('chart').addEventListener('pointerdown',pointerDay);$('chart').addEventListener('pointermove',e=>{if(e.buttons)pointerDay(e)});
 window.addEventListener('resize',()=>requestAnimationFrame(()=>draw()));
 const theme=matchMedia('(prefers-color-scheme: dark)');
 const themeChanged=()=>render();
 if(theme.addEventListener)theme.addEventListener('change',themeChanged);else if(theme.addListener)theme.addListener(themeChanged);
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
 running=true;const g=generation,source='meseci';let warning='';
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
 if(g!==generation)return;selectFile();const latestLoaded=await loadMonth(false,g);if(g===generation&&!latestLoaded)await refreshLatestMeasurement(g);if(g===generation&&warning)status(warning,true);
 }catch(e){if(g===generation)status('Napaka: '+e.message,true)}finally{running=false;if(queued){const f=forceQueued;queued=forceQueued=false;refresh(f);}}
}
function parse(text){
 const lines=text.replace(/^\uFEFF/,'').replace(/\r/g,'').split('\n');const h=lines.findIndex(s=>s.includes('Ts_min')&&s.includes('Ts_max'));if(h<0)throw Error('Manjka glava datoteke.');const headers=lines[h].split(';').map(s=>s.trim());const ix={};headers.forEach((x,i)=>ix[x]=i);for(const s of sensors.slice(0,5))if(ix[s[2]]===undefined||ix[s[3]]===undefined)throw Error('Manjka '+s[2]+' ali '+s[3]);
 const result=new Map();for(const line of lines.slice(h+1)){if(!line.trim())continue;const p=line.split(';');let match=/^(\d{1,2})(?:[.\/-]|$)/.exec((p[0]||'').trim());if(!match)match=/^(\d{1,2})[.\/-]/.exec((p[1]||'').trim());if(!match)continue;const d=+match[1];if(d<1||d>31)continue;const o={Day:d,Time:/^\d{1,2}:\d{2}:\d{2}$/.test((p[1]||'').trim())?p[1].trim():''};for(const s of sensors)for(const key of [s[2],s[3]]){const v=(p[ix[key]]||'').trim().replace(',','.');o[key]=v!==''&&Number.isFinite(Number(v))?Number(v):null}const keys=sensors.flatMap(s=>[s[2],s[3]]);if(keys.every(k=>o[k]===0))for(const k of keys)o[k]=null;for(const key of headers.filter(k=>k)) {const v=(p[ix[key]]||'').trim().replace(',','.'); if(!(key in o))o[key]=v!==''&&Number.isFinite(Number(v))?Number(v):null;}result.set(d,o);}
 return [...result.values()].sort((a,b)=>a.Day-b.Day);
}
async function loadMonth(reset=false,g=generation){
 const y=+$('year').value,m=+$('month').value,source='meseci',f=files.find(x=>x.year===y&&x.month===m);if(!f)return;const changed=y!==year||m!==month;
 try{const {r,data:bytes}=await request(raw+source+'/'+encodeURIComponent(f.name)+'?t='+Date.now(),{},'arrayBuffer');if(!r.ok)throw Error('GitHub HTTP '+r.status);if(g!==generation)return;let txt=new TextDecoder('utf-8').decode(bytes);if(txt.includes('\uFFFD'))txt=new TextDecoder('windows-1250').decode(bytes);const next=parse(txt);if(g!==generation)return;const same=!changed&&JSON.stringify(rows)===JSON.stringify(next);year=y;month=m;rows=next;if(reset||changed||followLatest)selectedDay=rows.length?rows[rows.length-1].Day:1;selectedDay=Math.min(selectedDay,new Date(year,month,0).getDate());if(!same||reset)render();else draw();const newest=files[files.length-1];if(newest&&y===newest.year&&m===newest.month)updateLastMeasurement(next,y,m);checkStale();status('');return newest&&y===newest.year&&m===newest.month;}catch(e){if(g===generation)status('Napaka v '+f.name+': '+e.message,true)}
}
function render(){if(!year||!month){$('stats').textContent='Ni podatkov';$('dayInfo').textContent='Nalagam podatke ...';draw();return;}$('day').max=new Date(year,month,0).getDate();$('day').value=selectedDay;renderStats();renderDay();draw();}
function renderStats(){$('statsTitle').textContent='MIN / MAX / POVP – '+months[month]+' '+year;$('stats').className='';$('stats').innerHTML=displaySensors.map(s=>{let lo=null,hi=null,ld=null,hd=null;for(const r of rows){const a=r[s[2]],b=r[s[3]];if(a!==null&&(lo===null||a<lo)){lo=a;ld=r.Day}if(b!==null&&(hi===null||b>hi)){hi=b;hd=r.Day}}return `<div class="sensor"><strong style="color:${sensorColor(s)}">${s[0]} (${s[1]})</strong><div class="stats"><div class="stat" style="color:${sensorColor(s)}">MIN: ${fmt(lo)}<small>${ld?ld+'. '+month+'. '+year:''}</small></div><div class="stat" style="color:${sensorColor(s)}">MAX: ${fmt(hi)}<small>${hd?hd+'. '+month+'. '+year:''}</small></div><div class="stat" style="color:${sensorColor(s)}">POVP: ${avgText(s)}</div></div></div>`}).join('');}
function chooseDay(d){if(!year||!month)return;followLatest=false;mode();selectedDay=Math.min(new Date(year,month,0).getDate(),Math.max(1,d));$('day').value=selectedDay;renderDay();draw()}
function keepDisplayedMonth(){if(!year||!month)return;const last=files[files.length-1];if(followLatest&&last&&(year!==last.year||month!==last.month)){generation++;followLatest=false;$('year').value=String(year);fillMonths(year,month);mode();}}
function renderDay(){const r=rows.find(x=>x.Day===selectedDay);$('measurementDate').textContent=selectedDay+'. '+months[month]+' '+year+(r&&r.Time?' | '+r.Time:'');$('dayInfo').innerHTML='<div class="dailyValues">'+displaySensors.map(s=>`<label class="dailySensor" style="color:${sensorColor(s)}"><input type="checkbox" data-sensor="${s[0]}" aria-label="Prikaži ${s[1]}" ${visible.has(s[0])?'checked':''}><span><b>${s[0]}:${r&&r[s[0]+'_now']!=null?' '+fmt(r[s[0]+'_now']):''}</b><span class="dailyRange"> ${fmt(r?r[s[2]]:null)} / ${fmt(r?r[s[3]]:null)}</span></span></label>`).join('')+'</div>';for(const el of $('dayInfo').querySelectorAll('input[data-sensor]'))el.onchange=()=>{keepDisplayedMonth();if(el.checked)visible.add(el.dataset.sensor);else visible.delete(el.dataset.sensor);draw();};bindLongPress();}
function pointerDay(e){if(!rows.length)return;const r=$('chart').getBoundingClientRect(),x=e.clientX-r.left;chooseDay(Math.round(1+(x-49)/Math.max(1,r.width-63)*(new Date(year,month,0).getDate()-1)))}
function draw(){drawChart($('chart'),false);}
function drawChart(c,exporting){const mobileDark=!exporting&&(matchMedia("(prefers-color-scheme: dark)").matches || (matchMedia("(max-width: 860px)").matches && /SamsungBrowser/i.test(navigator.userAgent)));const axisColor=exporting?"#46576b":mobileDark?"#ffffff":cssColor("--axis");const axisXColor=exporting?"#46576b":mobileDark?"#ffffff":cssColor("--axis-x");const r=exporting?{width:1500,height:650}:c.getBoundingClientRect();if(!r.width||!r.height)return;const dpr=exporting?2:Math.min(2,devicePixelRatio||1);c.width=Math.round(r.width*dpr);c.height=Math.round(r.height*dpr);const ctx=c.getContext('2d');ctx.scale(dpr,dpr);const w=r.width,h=r.height,L=49,R=14,T=15,B=34,pw=Math.max(10,w-L-R),ph=Math.max(10,h-T-B);const shown=sensors.filter(s=>visible.has(s[0]));if(!rows.some(row=>shown.some(s=>row[s[2]]!==null||row[s[3]]!==null))){ctx.fillStyle=exporting?"#53657b":cssColor("--empty");ctx.textAlign='center';ctx.fillText(shown.length?'Ni podatkov za prikaz':'Izberi temperaturo za prikaz',w/2,h/2);return}let lo=Infinity,hi=-Infinity;for(const row of rows)for(const s of shown)for(const k of [s[2],s[3]])if(row[k]!==null){lo=Math.min(lo,row[k]);hi=Math.max(hi,row[k])}if(!Number.isFinite(lo)){lo=0;hi=40}lo=Math.floor(lo/5)*5;hi=Math.ceil(hi/5)*5;if(hi===lo){lo-=5;hi+=5}const days=new Date(year,month,0).getDate(),px=d=>L+(d-1)/(days-1)*pw,py=v=>T+(hi-v)/(hi-lo)*ph;ctx.font='12px system-ui';ctx.lineWidth=1;ctx.textAlign='right';for(let v=lo;v<=hi;v+=5){const y=py(v);ctx.strokeStyle=exporting?"#e0e4e9":mobileDark?"#555555":cssColor("--grid");ctx.beginPath();ctx.moveTo(L,y);ctx.lineTo(w-R,y);ctx.stroke();ctx.fillStyle=axisColor;ctx.fillText(v.toFixed(1).replace(/\.0$/,'')+'°',L-6,y+4)}ctx.textAlign='center';const stride=w<440?5:w<800?3:2;for(let d=1;d<=days;d++)if(d===1||d===days||(d%stride===0&&(days-d)*pw/(days-1)>=24&&(d-1)*pw/(days-1)>=24)){ctx.fillStyle=axisXColor;ctx.fillText(d+'.',px(d),h-10)}ctx.strokeStyle=axisColor;ctx.beginPath();ctx.moveTo(L,T);ctx.lineTo(L,h-B);ctx.lineTo(w-R,h-B);ctx.stroke();for(const s of [...displaySensors.slice(1),displaySensors[0]].filter(s=>visible.has(s[0])))for(let k=2;k<=3;k++){ctx.strokeStyle=ctx.fillStyle=exporting?exportColor(s):sensorColor(s);ctx.lineWidth=k===3?2:1.4;ctx.setLineDash(k===2?[5,4]:[]);ctx.beginPath();let prev=null;for(const row of rows){const v=row[s[k]];if(v===null){prev=null;continue}if(prev===null||row.Day!==prev+1)ctx.moveTo(px(row.Day),py(v));else ctx.lineTo(px(row.Day),py(v));prev=row.Day}ctx.stroke();ctx.setLineDash([]);for(const row of rows)if(row[s[k]]!==null){ctx.beginPath();ctx.arc(px(row.Day),py(row[s[k]]),2,0,Math.PI*2);ctx.fill()}}if(exporting)return;ctx.strokeStyle=cssColor("--cursor");ctx.lineWidth=1;const x=px(selectedDay);ctx.beginPath();ctx.moveTo(x,T);ctx.lineTo(x,h-B);ctx.stroke();}
window.addEventListener('DOMContentLoaded',init);

function average(s){let sum=0,count=0,est=0,n=0;for(const r of rows){const c=r[s[0]+'_count'],v=r[s[0]+'_sum'];if(c>0&&Number.isFinite(v)){sum+=v;count+=c;}else if(r[s[2]]!==null&&r[s[3]]!==null){est+=(r[s[2]]+r[s[3]])/2;n++;}}return count?{value:sum/count,approx:false,partial:n>0}:{value:n?est/n:null,approx:n>0,partial:false};}
function avgText(s){const a=average(s);return (a.approx?'≈ ': '')+fmt(a.value)+(a.partial?' *':'');}
function updateLastMeasurement(data,y,m){
 const last=data[data.length-1];if(!last||!last.Time)return;
 const t=last.Time.split(':').map(Number);const stamp=new Date(y,m-1,last.Day,...t);
 if(Number.isFinite(stamp.getTime()))lastMeasurement=stamp;
}
async function refreshLatestMeasurement(g){
 const f=files[files.length-1];if(!f)return;
 try{const {r,data}=await request(raw+'meseci/'+encodeURIComponent(f.name)+'?t='+Date.now());if(g!==generation||!r.ok)return;updateLastMeasurement(parse(data),f.year,f.month);}catch(e){/* Retain the last known timestamp on network failure. */}finally{if(g===generation)checkStale();}
}
function checkStale(){const el=$('stale');el.hidden=!lastMeasurement||Date.now()-lastMeasurement.getTime()<=45*60000;}
function bindLongPress(){for(const label of $('dayInfo').querySelectorAll('.dailySensor')){let timer=null,start=null,long=false;const cancel=()=>{clearTimeout(timer);timer=null;};label.addEventListener('contextmenu',e=>e.preventDefault());label.addEventListener('pointerdown',e=>{if(e.button!==0)return;long=false;start=[e.clientX,e.clientY];cancel();timer=setTimeout(()=>{long=true;keepDisplayedMonth();const key=label.querySelector('input').dataset.sensor;if(visible.size===1&&visible.has(key))resetVisibility();else{visible.clear();visible.add(key);}for(const el of $('dayInfo').querySelectorAll('input'))el.checked=visible.has(el.dataset.sensor);draw();},500);});label.addEventListener('pointermove',e=>{if(start&&Math.hypot(e.clientX-start[0],e.clientY-start[1])>10)cancel();});for(const event of ['pointerup','pointercancel','pointerleave'])label.addEventListener(event,cancel);label.addEventListener('click',e=>{if(long){e.preventDefault();e.stopImmediatePropagation();long=false;}},true);}}
function download(blob,name){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);}
function exportCSV(){if(!year||!month)return;const keys=[...displaySensors.flatMap(s=>[s[2],s[3],s[0]+'_now',s[0]+'_sum',s[0]+'_count']),...new Set(rows.flatMap(r=>Object.keys(r)).filter(k=>!['Day','Time'].includes(k)&&!sensors.some(s=>[s[2],s[3],s[0]+'_now',s[0]+'_sum',s[0]+'_count'].includes(k))))];const cell=v=>v==null?'':String(v).replace('.',',');const lines=['Datum;Ura;'+keys.join(';'),...rows.map(r=>[r.Day+'.'+month+'.'+year,r.Time,...keys.map(k=>cell(r[k]))].join(';')),'','Tipalo;MIN;MAX;Povprecje;Metoda'];for(const s of displaySensors){const a=average(s),lo=rows.map(r=>r[s[2]]).filter(Number.isFinite),hi=rows.map(r=>r[s[3]]).filter(Number.isFinite);lines.push([s[0],cell(lo.length?Math.min(...lo):null),cell(hi.length?Math.max(...hi):null),cell(a.value),a.approx?'ocena MIN/MAX':a.partial?'veljavne meritve – del meseca':'veljavne meritve'].join(';'));}download(new Blob(['\uFEFF'+lines.join('\r\n')],{type:'text/csv;charset=utf-8'}),`Litmerk-${year}-${month}.csv`);}
function exportColor(s){return ['#254fc4','#18752b','#bd1638','#8200b7','#a65300','#007b89','#795548'][sensors.indexOf(s)];}
function exportPNG(){
 if(!year||!month)return;
 const chosen=displaySensors.filter(s=>visible.has(s[0]));
 const chart=document.createElement('canvas');drawChart(chart,true);
 const c=document.createElement('canvas');c.width=3000;c.height=2*(790+chosen.length*70+40);
 const x=c.getContext('2d');x.scale(2,2);x.fillStyle='#ffffff';x.fillRect(0,0,1500,c.height/2);
 x.fillStyle='#17263b';x.font='bold 28px sans-serif';x.fillText('TEMPERATURE LITMERK – '+months[month]+' '+year,32,40);
 x.drawImage(chart,0,60,1500,650);
 x.font='18px sans-serif';x.fillText('MIN / MAX / POVP   |   črtkano = MIN, polno = MAX',32,740);
 let y=775;
 for(const s of chosen){
  let lo=null,hi=null,ld=null,hd=null;
  for(const r of rows){const a=r[s[2]],b=r[s[3]];if(Number.isFinite(a)&&(lo===null||a<lo)){lo=a;ld=r.Day;}if(Number.isFinite(b)&&(hi===null||b>hi)){hi=b;hd=r.Day;}}
  x.fillStyle=exportColor(s);x.font='bold 20px sans-serif';x.fillText(`${s[0]} (${s[1]})`,32,y);
  x.font='20px sans-serif';x.fillText('MIN: '+fmt(lo),32,y+24);x.fillText('MAX: '+fmt(hi),520,y+24);x.fillText('POVP: '+avgText(s),1008,y+24);
  x.font='16px sans-serif';if(ld!==null)x.fillText(`${ld}. ${month}. ${year}`,32,y+44);if(hd!==null)x.fillText(`${hd}. ${month}. ${year}`,520,y+44);
  y+=70;
 }
 x.fillStyle='#53657b';x.font='16px sans-serif';x.fillText('≈ ocena iz MIN/MAX; * povprečje razpoložljivih meritev za del meseca',32,y+12);
 const name=`Litmerk-${year}-${month}.png`;c.toBlob(b=>{if(b)download(b,name);},'image/png');
}
