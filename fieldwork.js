const SAMPLE_FIELDS=[['sampleId','시료번호','text'],['sampleTime','채수 시각 (현지 시각)','datetime-local'],['temperature','수온 (℃)','number'],['ph','pH','number'],['ec','EC (µS/cm)','number'],['do','DO (mg/L)','number']];
function sampleForm(site){return '<details class="card"><summary>현장 채수 기록 입력</summary>'+SAMPLE_FIELDS.map(([key,label,type])=>'<label>'+label+'<input data-sample="'+key+'" type="'+type+'" '+(type==='number'?'step="any"':'')+' value="'+escapeHtml(site?.sample?.[key]??'')+'"></label>').join('')+'</details>'}
function readSample(){const result={};for(const [key,label,type] of SAMPLE_FIELDS){const value=document.querySelector('[data-sample="'+key+'"]').value;if(value===''){result[key]='';continue}if(type==='number'){const n=Number(value);if(!Number.isFinite(n)||(key==='ph'&&(n<0||n>14))||(['ec','do'].includes(key)&&n<0))throw Error(label+' 값을 확인하세요.');result[key]=n}else result[key]=value}return result}
const FIELD_KEY='aqua-fieldwork-v1';
let fieldEditing=null;
let fieldSaveNotice='';
function fieldSampleId(site){return String(site?.sample?.sampleId??'').trim()}
function fieldCurrentWaterResult(site){
 const result=site.waterResult, sampleId=fieldSampleId(site);
 if(!result||!sampleId||!Number.isFinite(result.nitrateN))return null;
 return result.sampleId==null||result.sampleId===sampleId?result:null;
}
function archiveFieldWaterResult(site, reason){
 const result=site.waterResult;
 if(!result)return;
 const history=Array.isArray(site.waterResultHistory)?site.waterResultHistory:[];
 site.waterResultHistory=[...history,{...result,sampleId:result.sampleId??fieldSampleId(site),archivedAt:new Date().toISOString(),reason}];
 delete site.waterResult;
}
function fieldWaterResultHistory(site){
 if(!Array.isArray(site.waterResultHistory)||!site.waterResultHistory.length)return '';
 const rows=site.waterResultHistory.filter(result=>result&&Number.isFinite(result.nitrateN)).slice().reverse();
 if(!rows.length)return '';
 return `<details class="field-water-history"><summary>이전 분석 결과 ${rows.length}건</summary><ul>${rows.map(result=>`<li>${escapeHtml(result.sampleId||'시료번호 미기록')} · ${result.nitrateN} NO3-N mg/L${result.filename?` · ${escapeHtml(result.filename)}`:''}</li>`).join('')}</ul></details>`;
}
function loadFieldSites(){return accountState.user?structuredClone(accountState.sites):readGuestSites()}
function readGuestSites(){const raw=localStorage.getItem(FIELD_KEY);if(!raw)return[];const data=JSON.parse(raw);if(!Array.isArray(data)||data.some(s=>!s.id||!Number.isFinite(s.lat)||!Number.isFinite(s.lon)))throw Error('저장 자료 형식을 읽을 수 없습니다. 기존 자료를 보존했습니다.');return data}
async function storeFieldSites(sites){
 if(accountState.user){
   const previous=accountState;
   const result=await accountRequest('save',{sites,user:previous.user,revision:previous.revision});
   if(accountState!==previous)throw Error('계정이 변경되었습니다.');
   accountState={...previous,sites:structuredClone(sites),revision:result.revision};
   return;
 }
 const old=localStorage.getItem(FIELD_KEY);if(old)localStorage.setItem(FIELD_KEY+'-previous',old);localStorage.setItem(FIELD_KEY,JSON.stringify(sites))}
function fieldDownload(name,content,type='application/json'){const a=document.createElement('a'),u=URL.createObjectURL(new Blob([content],{type}));a.href=u;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),60000)}
let fieldCategory='', fieldSourceWell=null, fitFieldNext=false;
function categoryOf(s){return typeof s?.category==='string' && s.category.trim() || '미분류'}
const siteColors=new Map();
function fieldCategoryColor(name){
 if(name==='미분류')return '#65756c';
 const palette=['#147a65','#436ba3','#ae562b','#864a83','#927218','#22778b','#b44563','#585098'];
 let hash=0;
 for(const char of name)hash=(hash*31+char.codePointAt(0))>>>0;
 if(!siteColors.has(name)){
   const used=new Set(siteColors.values());
   const start=hash%palette.length;
   let color=palette[start];
   for(let i=1;used.has(color)&&i<palette.length;i++)color=palette[(start+i)%palette.length];
   siteColors.set(name,color);
 }
 return siteColors.get(name);
}
function pickFieldPoint(point){
 const box=document.getElementById('fieldEntry');
 if(!box)return;
 if(fieldEditing){
   document.getElementById('fieldStatus').textContent='편집을 마치면 새 지점을 선택할 수 있습니다.';
   return;
 }
 if(fieldSourceWell){
   const form=document.getElementById('fieldForm');
   if(form.querySelector('#fieldName').value===fieldSourceWell.kind+' '+fieldSourceWell.id)form.querySelector('#fieldName').value='';
   form.querySelector('#fieldWellDepth').value='';
 }
 fieldSourceWell=null;
 const {lat,lng:lon}=point;
 Object.assign(state,{lat,lon,address:'지도에서 선택한 위치',isDefault:false});
 pin.setLatLng(point).bindPopup('저장할 위치').addTo(map);
 document.getElementById('coord').textContent=coordText(lat,lon);
 document.getElementById('address').value=lat.toFixed(6)+', '+lon.toFixed(6);
 document.getElementById('fieldLocation').textContent='지도에서 선택한 위치 · '+lat.toFixed(6)+', '+lon.toFixed(6);
 document.getElementById('fieldStatus').textContent='';
 box.open=true;
 syncUrl('replace');
}
async function fieldwork(){
 base();
 if(accountEnabled && !accountReady){
   const seq=requestSeq;
   panel.innerHTML='<p>내 지점 확인 중…</p>';
   try{accountState=await accountRequest('me');accountReady=true}
   catch{accountState={user:null};fieldSaveNotice='계정 연결을 확인할 수 없어 이 브라우저의 지점만 표시합니다.'}
   if(seq!==requestSeq)return;
 }
 let sites;try{sites=loadFieldSites()}catch(e){panel.innerHTML='<h1>내 지점</h1>'+error(e.message);return}
 const editing=sites.find(s=>s.id===fieldEditing);
 if(!editing) fieldEditing=null;
 if(fieldSourceWell && (fieldSourceWell.lat!==state.lat || fieldSourceWell.lon!==state.lon))fieldSourceWell=null;
 const source=editing?null:fieldSourceWell;
 const counts=new Map();
 for(const s of sites) counts.set(categoryOf(s),(counts.get(categoryOf(s))||0)+1);
 siteColors.clear();
 for(const cat of counts.keys())fieldCategoryColor(cat);
 const categories=[...counts.keys()].sort((a,b)=>a.localeCompare(b,'ko'));
 if(!counts.has(fieldCategory))fieldCategory='';
 const visibleSites=filterFieldSites(sites).filter(s=>!fieldCategory||categoryOf(s)===fieldCategory);
 const esc=escapeHtml;
 const startOpen=!!(editing||source||!sites.length);
 const preferred=editing?categoryOf(editing):fieldCategory;
 panel.innerHTML=`<section class="site-hub">
 ${accountHeader()}<div class="site-heading"><h1>내 지점 <small>${sites.length}</small></h1>
 <button type="button" id="fieldFit" ${visibleSites.length?'':'disabled'}>지도에 모아보기</button></div>
 <p class="site-guide">지도를 누르거나 주소를 검색해 위치를 선택하세요.</p>
 <div class="site-chips" aria-label="카테고리">${['',...categories].map(c=>`<button type="button" data-category="${esc(c)}" aria-pressed="${c===fieldCategory}">${c?'<i style="background:'+fieldCategoryColor(c)+'"></i>':''}${esc(c||'전체')} <small>${c?counts.get(c):sites.length}</small></button>`).join('')}</div>
 <details id="fieldEntry" ${startOpen?'open':''}><summary>${editing?'지점 편집':'＋ 선택 위치 저장'}</summary>
 <form id="fieldForm" class="card"><p id="fieldLocation">${esc(editing?.address||state.address)}<br>${(editing?.lat??state.lat).toFixed(6)}, ${(editing?.lon??state.lon).toFixed(6)} · WGS 84</p>
 <label>지점 이름<input id="fieldName" required maxlength="100" placeholder="예) 김제 01" value="${esc(editing?.name||(source?source.kind+' '+source.id:''))}"></label>
 <label>카테고리<input id="fieldCategory" list="fieldCategoryOptions" maxlength="40" placeholder="직접 입력 또는 선택" value="${esc(preferred)}" autocomplete="off"></label>
 <datalist id="fieldCategoryOptions">${categories.map(c=>'<option value="'+esc(c)+'"></option>').join('')}</datalist>
 <details id="fieldMore"><summary>메모 · 조사 상태 · 채수 기록</summary>
 <label>메모<textarea id="fieldNote" maxlength="5000">${esc(editing?.note||'')}</textarea></label>${sampleForm(editing)}</details>
 <button class="csv-btn" type="submit">${editing?'변경 저장':'지점 저장'}</button>${editing?'<button type="button" id="fieldCancel" class="csv-btn">편집 취소</button>':''}</form></details>
 <p id="fieldStatus" role="status"></p>
 <div class="site-caption"><b>저장한 지점 ${visibleSites.length}곳</b><span>${accountState.user?'내 계정에 저장':'이 브라우저에 저장'}</span></div>
 <div id="fieldList">${visibleSites.map(s=>{
   const result=fieldCurrentWaterResult(s);
   return `<div class="card field-saved"><small class="field-tag"><i style="background:${fieldCategoryColor(categoryOf(s))}"></i>${esc(categoryOf(s))}</small><b>${esc(s.name)}</b><p>${esc(s.address)}<br>${s.lat.toFixed(6)}, ${s.lon.toFixed(6)}</p><p style="white-space:pre-wrap">${esc(s.note||'')}</p><p>시료번호: ${esc(fieldSampleId(s)||'미입력')}<br>토양: ${esc(s.soil?(s.soil.status==='ok'?'조회 완료':s.soil.message||s.soil.status):'미조회')}${result?'<br>질산성질소: '+result.nitrateN+' NO3-N mg/L':''}</p>${fieldWaterResultHistory(s)}<a class="external" href="https://map.kakao.com/link/to/${encodeURIComponent(s.name)},${s.lat},${s.lon}" target="_blank" rel="noopener noreferrer">카카오 길찾기 ↗</a><div class="field-actions"><button data-field-edit="${esc(s.id)}">편집</button><button data-field-view="${esc(s.id)}">위치 보기</button><button data-field-delete="${esc(s.id)}">삭제</button></div></div>`;
 }).join('')||'<p>'+(sites.length?'조건에 맞는 지점이 없습니다.':'지점을 저장하면 여기에 표시됩니다.')+'</p>'}</div>
 <button id="fieldBackup" class="csv-btn">저장 지점 백업(JSON)</button>
 <p class="site-guide">${accountState.user?'계정에 저장한 자료만 백업합니다.':'브라우저 데이터를 지우거나 기기를 바꾸기 전에 백업하세요.'}</p></section>`;
 bindAccount();
 const markers=new Map();
 const fitSites=()=>{if(visibleSites.length)map.fitBounds(visibleSites.map(s=>[s.lat,s.lon]),{padding:[42,42],maxZoom:17,animate:false})};
 document.getElementById('fieldFit').onclick=fitSites;
 panel.querySelectorAll('[data-category]').forEach(button=>button.onclick=()=>{
   fieldCategory=button.dataset.category;
   fieldEditing=null;fieldSourceWell=null;fitFieldNext=true;
   activate('fieldwork','replace');
 });
 document.getElementById('fieldForm').onsubmit=async e=>{
   e.preventDefault();
   try{
     const all=loadFieldSites();
     const name=document.getElementById('fieldName').value.trim();
     if(!name)return;
     const note=document.getElementById('fieldNote').value, sample=readSample();
     const status=document.getElementById('fieldVisitStatus').value;
     const depth=document.getElementById('fieldWellDepth').value;
     const wellDepth=depth===''?null:Number(depth);
     const index=editing?all.findIndex(site=>site.id===editing.id):-1;
     if(editing&&index<0)throw Error('이 지점이 다른 작업에서 삭제되었습니다. 새로고침 후 확인하세요.');
     const current=all[index], oldSampleId=fieldSampleId(current);
     if(editing&&oldSampleId!==fieldSampleId(editing))throw Error('다른 창에서 시료번호가 변경됐습니다. 편집을 다시 열어 주세요.');
     const sampleId=fieldSampleId({sample});
     sample.sampleId=sampleId;
     const sampleChanged=sampleId!==oldSampleId;
     if(sampleChanged&&sampleId&&all.some((site,i)=>i!==index&&fieldSampleId(site)===sampleId)){
       throw Error(`시료번호 ${sampleId}가 이미 다른 지점에 있습니다. 지점마다 다른 번호를 입력하세요.`);
     }
     const now=new Date().toISOString();
     const site=editing?{...current,updatedAt:now}:{id:crypto.randomUUID(),lat:state.lat,lon:state.lon,address:state.address,createdAt:now};
     const archived=sampleChanged&&!!site.waterResult;
     if(archived)archiveFieldWaterResult(site,'sample-changed');
     const category=document.getElementById('fieldCategory').value.trim()||'미분류';
     Object.assign(site,{name,note,sample,status,wellDepth,category});
     if(!editing&&source&&source===fieldSourceWell)site.well={kind:source.kind,id:source.id};
     if(index>=0)all[index]=site;
     else all.push(site);
     await storeFieldSites(all);
     fieldSourceWell=null;
     if(fieldCategory)fieldCategory=category;
     if(!filterFieldSites([site]).length)fieldFilter={...emptyFieldFilter};
     if(!accountState.user)localStorage.removeItem(FIELD_KEY+'-draft-'+(editing?.id||'new'));
     fieldSaveNotice=archived?'시료번호 변경을 저장했습니다. 기존 결과는 이전 분석 결과에서 확인할 수 있습니다.':'지점을 저장했습니다.';
     fieldEditing=null;
     activate('fieldwork');
   }catch(err){document.getElementById('fieldStatus').textContent='저장 실패: '+err.message}
 };
 if(editing)document.getElementById('fieldCancel').onclick=()=>{fieldEditing=null;activate('fieldwork')};
 document.getElementById('fieldBackup').onclick=()=>fieldDownload('AQUA_조사지점_'+localDate()+'.json',JSON.stringify({schema:'aqua-fieldwork-v1',exportedAt:new Date().toISOString(),sites:loadFieldSites()},null,2));
 panel.querySelectorAll('[data-field-edit]').forEach(b=>b.onclick=()=>{fieldEditing=b.dataset.fieldEdit;activate('fieldwork')});
 panel.querySelectorAll('[data-field-view]').forEach(b=>b.onclick=()=>{const s=sites.find(s=>s.id===b.dataset.fieldView);map.setView([s.lat,s.lon],Math.max(16,map.getZoom()),{animate:false});markers.get(s.id)?.openPopup();if(narrowLayout())mapWrap.scrollIntoView({block:'center'})});
 panel.querySelectorAll('[data-field-delete]').forEach(b=>b.onclick=async()=>{if(!confirm('이 지점을 삭제할까요?'))return;try{await storeFieldSites(loadFieldSites().filter(s=>s.id!==b.dataset.fieldDelete));if(fieldEditing===b.dataset.fieldDelete)fieldEditing=null;activate('fieldwork')}catch(e){document.getElementById('fieldStatus').textContent=e.message}});
 const group=L.layerGroup().addTo(map);
 for(const s of visibleSites){
   const result=fieldCurrentWaterResult(s);
   const color=fieldFilter.nitrate||fieldFilter.statusColors?fieldMarkerColor(s):fieldCategoryColor(categoryOf(s));
   const marker=L.marker([s.lat,s.lon],{icon:L.divIcon({className:'saved-site-pin',
     html:'<i style="background:'+color+'"></i>',iconSize:[26,32],iconAnchor:[13,31],popupAnchor:[0,-30]}),
     title:s.name,alt:s.name,bubblingMouseEvents:false})
     .bindTooltip(esc(s.name),{direction:'top',offset:[0,-31]})
     .bindPopup('<b>'+esc(s.name)+'</b><br>'+esc(categoryOf(s))+' · '+esc(s.status||'미확인')+
       (s.wellDepth!=null&&s.wellDepth!==''?'<br>심도 '+esc(s.wellDepth)+' m':'')+
       (result?'<br>'+result.nitrateN+' NO3-N mg/L':'')+
       (s.note?'<br>'+esc(s.note).slice(0,140):'')).addTo(group);
   markers.set(s.id,marker);
 }
 if(sites.some(s=>s.lat===state.lat&&s.lon===state.lon))map.removeLayer(pin);
 state.overlays.push(group);
 enhanceFieldwork(sites,editing);
 const more=document.getElementById('fieldMore');
 for(const id of ['fieldVisitStatus','fieldWellDepth'])more.append(document.getElementById(id).closest('label'));
 if(source&&source.depth!==''&&Number.isFinite(Number(source.depth)))document.getElementById('fieldWellDepth').value=source.depth;
 if(fitFieldNext){fitSites();fitFieldNext=false}
 if(document.getElementById('fieldStatus').textContent)document.getElementById('fieldEntry').open=true;
 if(fieldSaveNotice){
   document.getElementById('fieldStatus').textContent=fieldSaveNotice;
   fieldSaveNotice='';
 }
}

const FIELD_STATUSES=['미확인','연락 필요','방문 확정','채수 완료','조사 불가'];
let fieldBulkAbort=false,fieldBulkRunning=false;
function fieldCsv(name,rows){const encode=v=>{let s=v==null?'':String(v);if(/^[=+@-]/.test(s)&&typeof v!=='number')s="'"+s;return '"'+s.replace(/"/g,'""')+'"'};fieldDownload(name,'\ufeff'+rows.map(r=>r.map(encode).join(',')).join('\r\n'),'text/csv;charset=utf-8')}
async function bulkFieldSoil(failedOnly=false){
 if(fieldBulkRunning)return;
 const sites=loadFieldSites().filter(s=>!failedOnly||s.soil?.status==='error').map(s=>({...s}));if(!sites.length)return;fieldBulkAbort=false;fieldBulkRunning=true;
 const status=document.getElementById('fieldExtraStatus'),button=document.getElementById('fieldBulk');button.disabled=true;
 const rows=[['지점ID','이름','위도','경도','좌표계','조회상태','조회시각','PNU','토양응답순번','항목','값','원문코드']];
 try{for(let i=0;i<sites.length;i++){
  if(fieldBulkAbort){status.textContent='중지했습니다. 완료된 지점만 저장·내보냅니다.';break}
  const s=sites[i];status.textContent=`토양 조회 ${i+1}/${sites.length} · ${s.name}`;
  let soil;try{const r=await fetch(`/api/soil?lat=${s.lat}&lon=${s.lon}`,{signal:AbortSignal.timeout(55000)});const d=await r.json();if(!r.ok)throw Error(r.status===429?'조회 한도에 도달했습니다. 잠시 후 실패 지점만 다시 조회하세요.':typeof d.detail==='string'?d.detail:'자료 서버 조회 실패');soil={...d,fetchedAt:new Date().toISOString()}}catch(e){soil={status:'error',message:e.message,fetchedAt:new Date().toISOString(),records:[]}}
  if(fieldBulkAbort)break;const current=loadFieldSites(),index=current.findIndex(x=>x.id===s.id&&x.lat===s.lat&&x.lon===s.lon);if(index>=0){current[index].soil=soil;await storeFieldSites(current)}
  const prefix=[s.id,s.name,s.lat,s.lon,'EPSG:4326',soil.status==='ok'?'조회 완료':soil.message||soil.status,soil.fetchedAt,soil.pnu||''];
  if(!soil.records?.length)rows.push([...prefix,'','','','']);else soil.records.forEach((record,j)=>record.fields.forEach(f=>rows.push([...prefix,j+1,f.name,f.value,f.code])));
  if(i<sites.length-1)await new Promise(resolve=>setTimeout(resolve,1200));
 }
 fieldCsv('AQUA_저장지점_토양일괄조회.csv',rows);status.textContent+=' · CSV 저장 요청 완료';const refresh=document.createElement('button');refresh.textContent='조회 결과 화면에 반영';refresh.className='csv-btn';refresh.onclick=()=>activate('fieldwork');status.after(refresh);
 }catch(e){status.textContent='저장 또는 조회 실패: '+e.message}finally{button.disabled=false;fieldBulkRunning=false}
}
function readBackupDocument(text){const doc=JSON.parse(text);if(doc.schema!=='aqua-fieldwork-v1'||!Array.isArray(doc.sites)||doc.sites.length>5000)throw Error('AQUA 조사노트 백업 파일이 아닙니다.');const ids=new Set();for(const s of doc.sites){if(typeof s.id!=='string'||ids.has(s.id)||typeof s.name!=='string'||!Number.isFinite(s.lat)||!Number.isFinite(s.lon)||s.lat<-90||s.lat>90||s.lon<-180||s.lon>180)throw Error('중복 ID 또는 잘못된 지점 자료가 있습니다.');ids.add(s.id)}return doc.sites}
async function mergeFieldBackup(imported){
 const all=[...loadFieldSites()];
 const ids=new Set(all.map(site=>site.id)), samples=fieldSampleIndex(all);
 let added=0, repeated=0;
 const conflicts=[];
 for(const site of imported){
   const sample=fieldSampleId(site);
   if(ids.has(site.id)){repeated++;continue}
   if(sample && samples.has(sample)){conflicts.push(sample);continue}
   all.push(site);
   ids.add(site.id);
   if(sample)samples.set(sample,[site]);
   added++;
 }
 if(added)await storeFieldSites(all);
 fieldSaveNotice=added+'곳을 가져왔습니다. 기존 지점은 유지했습니다.'+
   (repeated?' 같은 지점 ID '+repeated+'건 제외.':'')+
   (conflicts.length?' 중복 시료번호 '+conflicts.length+'건 제외 ('+conflicts.slice(0,3).join(', ')+(conflicts.length>3?' 외':'')+'). 번호를 확인한 뒤 다시 가져오세요.':'');
 return added;
}
function fieldSoilValue(s,key){return s.soil?.records?.[0]?.fields?.find(f=>f.key===key)?.value||''}
function fieldPrintable(s){
 const e=escapeHtml,z=15,n=2**z,x=(s.lon+180)/360*n,y=(1-Math.asinh(Math.tan(s.lat*Math.PI/180))/Math.PI)/2*n,tx=Math.floor(x),ty=Math.floor(y);
 let tiles='';for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++)tiles+=`<img alt="배경지도" src="${location.origin}/api/vworld-tile/${z}/${tx+dx}/${ty+dy}.png" style="position:absolute;width:256px;height:256px;left:${256+(tx+dx-x)*256}px;top:${150+(ty+dy-y)*256}px">`;
 const fields=s.soil?.records?.[0]?.fields||[];
 return `<!doctype html><html lang="ko"><meta charset="utf-8"><title>${e(s.name)} 조사표</title><style>body{font:14px sans-serif;margin:24px;color:#183b31}h1{font-size:24px}table{width:100%;border-collapse:collapse}td,th{border:1px solid #ccc;padding:7px;text-align:left}p{line-height:1.6}.map{position:relative;width:512px;max-width:100%;height:300px;overflow:hidden;margin:12px 0}@media print{button{display:none}body{margin:0;font-size:11px}.map{height:250px}}</style><button onclick="window.print()">인쇄 / PDF 저장</button><h1>${e(s.name)} · 현장 조사표</h1><p>${e(s.address)}<br>위도 ${s.lat} / 경도 ${s.lon} · WGS 84 (EPSG:4326)<br>조사 상태: ${e(s.status||'미확인')}</p><div class="map">${tiles}<b style="position:absolute;left:250px;top:144px;color:red">●</b></div><small>배경지도 © VWorld · 빨간 점: 저장 지점. 지도 미표시 시 연결 상태를 확인하세요.</small><table><tr><th>기록 항목</th><th>값</th></tr><tr><td>관정 심도 (m)</td><td>${e(s.wellDepth??'')}</td></tr>${SAMPLE_FIELDS.map(([key,label])=>`<tr><td>${label}</td><td>${e(s.sample?.[key]??'')}</td></tr>`).join('')}${['Soildra_Cd','Vldsoildep_Cd','Surtture_Cd','Matrix_Cd'].map(key=>{const f=fields.find(x=>x.key===key);return f?`<tr><td>${e(f.name)}</td><td>${e(f.value)}</td></tr>`:''}).join('')}</table><p style="white-space:pre-wrap">메모: ${e(s.note||'')}</p><small>토양: ${e(s.soil?.fetchedAt||'미조회')} · 농촌진흥청 필지 기반 토양도 자료. 현장 측정값과 구분해야 합니다.</small></html>`
}
function enhanceFieldwork(sites,editing){
 const form=document.getElementById('fieldForm');const stateLabel=document.createElement('label');stateLabel.innerHTML='조사 상태<select id="fieldVisitStatus">'+FIELD_STATUSES.map(x=>`<option${(editing?.status||'미확인')===x?' selected':''}>${x}</option>`).join('')+'</select>';form.querySelector('button[type=submit]').before(stateLabel);
 const extras=document.createElement('details');extras.className='card';extras.innerHTML=`<summary>저장 지점 도구 · 일괄조회 / 백업 복원</summary><div class="field-actions"><button id="fieldBulk">토양 일괄조회 · CSV</button><button id="fieldBulkRetry">실패 지점만 재조회</button><button id="fieldBulkStop">일괄조회 중지</button><button id="fieldRecordsCsv">채수 기록 CSV</button></div><label style="display:block;margin-top:12px">백업 JSON 가져오기<input id="fieldRestore" type="file" accept=".json"></label><button id="fieldPrevious" class="csv-btn">이전 저장본 복원</button><p>기존 지점은 유지합니다. 지점 ID나 시료번호가 같으면 건너뛰고, 백업 안에서 중복되면 첫 지점만 가져옵니다.</p><p id="fieldExtraStatus" role="status"></p>`;document.getElementById('fieldList').after(extras);
 document.getElementById('fieldBulk').onclick=()=>bulkFieldSoil(false);document.getElementById('fieldBulkRetry').onclick=()=>bulkFieldSoil(true);document.getElementById('fieldBulkStop').onclick=()=>{fieldBulkAbort=true};
 document.getElementById('fieldRecordsCsv').onclick=()=>fieldCsv('AQUA_현장채수기록.csv',[['지점ID','지점명','카테고리','주소','위도','경도','좌표계','조사상태',...SAMPLE_FIELDS.map(x=>x[1]),'메모'],...loadFieldSites().map(s=>[s.id,s.name,categoryOf(s),s.address,s.lat,s.lon,'EPSG:4326',s.status||'미확인',...SAMPLE_FIELDS.map(x=>s.sample?.[x[0]]??''),s.note])]);
 document.getElementById('fieldRestore').onchange=async e=>{try{const file=e.target.files[0];if(!file)return;if(file.size>10*1024*1024)throw Error('10MB 이하 백업을 사용하세요.');await mergeFieldBackup(readBackupDocument(await file.text()));activate('fieldwork')}catch(err){document.getElementById('fieldExtraStatus').textContent=err.message}};
 document.getElementById('fieldPrevious').onclick=async()=>{try{const old=localStorage.getItem(FIELD_KEY+'-previous');if(!old)throw Error('이전 저장본이 없습니다.');await mergeFieldBackup(readBackupDocument(JSON.stringify({schema:'aqua-fieldwork-v1',sites:JSON.parse(old)})));activate('fieldwork')}catch(e){document.getElementById('fieldExtraStatus').textContent=e.message}};
 panel.querySelectorAll('[data-field-edit]').forEach(b=>{const s=sites.find(x=>x.id===b.dataset.fieldEdit),container=b.parentElement;const badge=document.createElement('span');badge.textContent=s.status||'미확인';container.before(badge);const print=document.createElement('button');print.textContent='조사표 인쇄';print.onclick=async()=>{const popup=window.open('','_blank');if(!popup){document.getElementById('fieldExtraStatus').textContent='인쇄 창을 열려면 팝업을 허용해 주세요.';return}popup.opener=null;popup.document.write('<p>조사표와 지도 준비 중…</p>');popup.document.close();let html=fieldPrintable(s);const urls=[...html.matchAll(/src="([^"]+)"/g)].map(m=>m[1]);let missing=0;await Promise.all(urls.map(async url=>{try{const response=await fetch(url,{signal:AbortSignal.timeout(20000)});if(!response.ok)throw Error();const bytes=new Uint8Array(await response.arrayBuffer());let binary='';for(const byte of bytes)binary+=String.fromCharCode(byte);html=html.replace(url,'data:image/png;base64,'+btoa(binary))}catch{missing++}}));if(popup.closed)return;if(missing)html=html.replace('<h1>','<p>일부 지도 이미지를 불러오지 못했습니다. 연결 상태를 확인한 뒤 다시 인쇄하세요.</p><h1>');popup.document.open();popup.document.write(html);popup.document.close()};container.append(print)});
 addFieldResults(sites,editing);
 // Persist an unsaved draft independently from saved sites.
 if(accountState.user){
   document.getElementById('fieldPrevious').hidden=true;
   return;
 }
 const draftKey=FIELD_KEY+'-draft-'+(editing?.id||'new');
 try{const draft=JSON.parse(localStorage.getItem(draftKey)||'null');if(draft&&draft.lat===(editing?.lat??state.lat)&&draft.lon===(editing?.lon??state.lon)){for(const [id,value] of Object.entries(draft.values||{})){const el=document.getElementById(id)||form.querySelector('[data-sample="'+id+'"]');if(el)el.value=value}document.getElementById('fieldStatus').textContent='저장 전 임시기록을 복원했습니다.'}}catch{}
 form.addEventListener('input',()=>{try{const values={};form.querySelectorAll('input,textarea,select').forEach(el=>{if(el.id||el.dataset.sample)values[el.id||el.dataset.sample]=el.value});localStorage.setItem(draftKey,JSON.stringify({lat:editing?.lat??state.lat,lon:editing?.lon??state.lon,values,savedAt:new Date().toISOString()}));document.getElementById('fieldStatus').textContent='입력 내용 임시저장됨 · 지점 저장 버튼으로 확정하세요.'}catch{document.getElementById('fieldStatus').textContent='임시저장 실패. 저장 공간을 확인하고 내용을 별도 보관하세요.'}});
}

const emptyFieldFilter={status:'',minDepth:'',maxDepth:'',drain:'',texture:'',nitrate:false,statusColors:false};
let fieldFilter={...emptyFieldFilter};
function filterFieldSites(sites){return sites.filter(s=>{
 if(fieldFilter.status&&(s.status||'미확인')!==fieldFilter.status)return false;
 if(fieldFilter.minDepth!==''&&(s.wellDepth==null||s.wellDepth===''||Number(s.wellDepth)<Number(fieldFilter.minDepth)))return false;
 if(fieldFilter.maxDepth!==''&&(s.wellDepth==null||s.wellDepth===''||Number(s.wellDepth)>Number(fieldFilter.maxDepth)))return false;
 if(fieldFilter.drain&&!s.soil?.records?.some(r=>r.fields.some(f=>f.key==='Soildra_Cd'&&f.value===fieldFilter.drain)))return false;
 if(fieldFilter.texture&&!s.soil?.records?.some(r=>r.fields.some(f=>f.key==='Surtture_Cd'&&f.value===fieldFilter.texture)))return false;
 return true
})}
function fieldMarkerColor(s){if(fieldFilter.nitrate){const n=fieldCurrentWaterResult(s)?.nitrateN;return typeof n!=='number'?'#777':n<5?'#3e91b8':n<10?'#d3a233':'#b44868'}return({'미확인':'#777','연락 필요':'#bc7b16','방문 확정':'#246ab4','채수 완료':'#26744d','조사 불가':'#b44646'})[s.status||'미확인']}
function fieldSampleIndex(sites){
 const index=new Map();
 for(const site of sites){
   const sampleId=fieldSampleId(site);
   if(!sampleId)continue;
   if(!index.has(sampleId))index.set(sampleId,[]);
   index.get(sampleId).push(site);
 }
 return index;
}
function sameFieldWaterValue(result,row){return result?.nitrateN===row.nitrateN&&result.unit===row.unit}
function bindFieldResultsImport(area){
 const input=area.querySelector('#fieldResultsFile');
 const message=area.querySelector('#fieldResultsStatus');
 const preview=area.querySelector('#fieldResultsPreview');
 let selection=0;
 input.onchange=async()=>{
   const selected=++selection, file=input.files[0];
   preview.replaceChildren();
   message.textContent='';
   if(!file)return;
   try{
     if(file.size>5*1024*1024)throw Error('5MB 이하 XLSX를 선택하세요.');
     message.textContent='분석 결과 확인 중…';
     const response=await fetch('/api/read-water-results',{method:'POST',headers:{'Content-Type':'application/octet-stream'},body:file,signal:AbortSignal.timeout(30000)});
     const data=await response.json();
     if(selected!==selection||!input.isConnected)return;
     if(!response.ok)throw Error(data.detail||'읽기 실패');
     const index=fieldSampleIndex(loadFieldSites()), matched=[], unmatched=[];
     for(const row of data.rows){
       const targets=index.get(row.sampleId)||[];
       if(targets.length>1)throw Error(`저장 지점에 시료번호 ${row.sampleId}가 중복되어 있습니다. 각 지점의 시료번호를 확인하세요.`);
       if(!targets.length){unmatched.push(row.sampleId);continue}
       const [target]=targets;
       const previous=fieldCurrentWaterResult(target);
       matched.push({...row,id:target.id,name:target.name,previous,snapshot:JSON.stringify(target.waterResult??null)});
     }
     const replacements=matched.filter(row=>row.previous&&!sameFieldWaterValue(row.previous,row)).length;
     const missing=unmatched.length?' ('+unmatched.slice(0,10).join(', ')+')':'';
     message.textContent=`연결 가능 ${matched.length}건 / 미연결 ${unmatched.length}건${missing}.`+(replacements?` 기존 결과 ${replacements}건은 적용 시 이전 분석 결과에 보관됩니다.`:'');
     if(!matched.length)return;
     const rows=matched.slice(0,20).map(row=>{
       const value=row.previous&&!sameFieldWaterValue(row.previous,row)?`${row.previous.nitrateN} → ${row.nitrateN}`:row.nitrateN;
       return `${escapeHtml(row.name)} · ${escapeHtml(row.sampleId)} · ${value} NO3-N mg/L`;
     });
     preview.innerHTML=`<p>${rows.join('<br>')}${matched.length>rows.length?`<br>외 ${matched.length-rows.length}건`:''}</p><button id="fieldApplyResults" class="csv-btn" type="button">연결 가능한 결과 적용</button>`;
     const apply=preview.querySelector('#fieldApplyResults');
     apply.onclick=async()=>{
       if(selected!==selection||!input.isConnected)return;
       try{
         const current=loadFieldSites(), currentIndex=fieldSampleIndex(current);
         for(const row of matched){
           const targets=currentIndex.get(row.sampleId)||[];
           const [target]=targets;
           if(targets.length!==1||target.id!==row.id||JSON.stringify(target.waterResult??null)!==row.snapshot){
             throw Error(`미리보기 이후 시료번호 ${row.sampleId}의 지점 또는 결과가 변경됐습니다. 파일을 다시 선택하세요.`);
           }
           const previous=fieldCurrentWaterResult(target);
           if(sameFieldWaterValue(previous,row)){
             target.waterResult={...previous,sampleId:row.sampleId};
             continue;
           }
           archiveFieldWaterResult(target,'result-replaced');
           target.waterResult={sampleId:row.sampleId,nitrateN:row.nitrateN,unit:row.unit,importedAt:new Date().toISOString(),filename:file.name};
         }
         await storeFieldSites(current);
         fieldFilter.nitrate=true;
         fieldSaveNotice=`분석 결과 ${matched.length}건을 연결했습니다.`;
         activate('fieldwork');
       }catch(err){
         apply.disabled=true;
         input.value='';
         message.textContent=err.message;
       }
     };
   }catch(err){if(selected===selection&&input.isConnected){input.value='';message.textContent=err.message}}
 };
}
function addFieldResults(sites,editing){
 const form=document.getElementById('fieldForm'),depth=document.createElement('label');depth.innerHTML=`관정 심도 (m)<input id="fieldWellDepth" type="number" min="0" step="any" value="${escapeHtml(editing?.wellDepth??'')}">`;form.querySelector('button[type=submit]').before(depth);
 const area=document.createElement('details');area.className='card';area.innerHTML=`<summary>분석 결과 XLSX 연결</summary><p>첫 시트의 열 이름: 시료번호 / 질산성질소 / 단위. 단위는 <b>NO3-N mg/L</b>로 입력하세요. 불검출·미만 값과 질산이온 농도는 자동 변환하지 않습니다.</p><a class="external" href="/api/water-results-template" download>분석 결과 입력양식 XLSX</a><label>분석 결과 XLSX<input id="fieldResultsFile" type="file" accept=".xlsx"></label><p id="fieldResultsStatus" role="status"></p><div id="fieldResultsPreview"></div>`;document.getElementById('fieldList').after(area);
 bindFieldResultsImport(area);
 const filter=document.createElement('details');filter.open=Object.values(fieldFilter).some(Boolean);filter.className='card';const options=key=>[...new Set(sites.flatMap(s=>(s.soil?.records||[]).flatMap(r=>r.fields.filter(f=>f.key===key).map(f=>f.value))))].sort();const select=(id,label,values,value)=>`<label>${label}<select id="${id}"><option value="">전체</option>${values.map(v=>`<option${v===value?' selected':''}>${escapeHtml(v)}</option>`).join('')}</select></label>`;
 filter.innerHTML=`<summary>상세 필터 · 지도 색상</summary>${select('filterStatus','조사 상태',FIELD_STATUSES,fieldFilter.status)}<label>최소 관정심도 (m)<input id="filterMin" type="number" min="0" value="${fieldFilter.minDepth}"></label><label>최대 관정심도 (m)<input id="filterMax" type="number" min="0" value="${fieldFilter.maxDepth}"></label>${select('filterDrain','배수등급',options('Soildra_Cd'),fieldFilter.drain)}${select('filterTexture','표토토성',options('Surtture_Cd'),fieldFilter.texture)}<label><input id="filterStatusColors" type="checkbox"${fieldFilter.statusColors?' checked':''}> 조사 상태별 색상</label><label><input id="filterNitrate" type="checkbox"${fieldFilter.nitrate?' checked':''}>지도에 질산성질소 농도 색상 표시</label><p>${fieldFilter.nitrate?'파랑: 5 미만 · 노랑: 5–10 미만 · 자주: 10 이상 · 회색: 결과 없음 (NO3-N mg/L). 색상은 농도 구간이며 수질 적합성 판정이 아닙니다.':fieldFilter.statusColors?'지도 색상: 회색 미확인 · 주황 연락 필요 · 파랑 방문 확정 · 초록 채수 완료 · 빨강 조사 불가':'기본 색상은 카테고리별로 표시됩니다.'}</p><button id="fieldFilterApply" class="csv-btn">필터 적용</button><p>해당 값이 없는 지점은 조건 적용 시 제외됩니다. 토양 일괄조회는 필터와 관계없이 저장 지점 전체를 대상으로 합니다.</p>`;document.getElementById('fieldList').before(filter);
 document.getElementById('fieldFilterApply').onclick=()=>{const min=document.getElementById('filterMin').value,max=document.getElementById('filterMax').value;if(min!==''&&max!==''&&Number(min)>Number(max)){document.getElementById('fieldExtraStatus').textContent='최소 심도가 최대 심도보다 큽니다.';return}fitFieldNext=true;fieldFilter={statusColors:document.getElementById('filterStatusColors').checked,status:document.getElementById('filterStatus').value,minDepth:min,maxDepth:max,drain:document.getElementById('filterDrain').value,texture:document.getElementById('filterTexture').value,nitrate:document.getElementById('filterNitrate').checked};activate('fieldwork')};
}
const accountProduction=location.origin==='https://gwcenter.vercel.app';
const accountEnabled=accountProduction||location.origin==='http://127.0.0.1:8778';
let accountReady=false,accountState={user:null};
async function accountRequest(action,params={}){
 const response=await fetch('/account',{signal:AbortSignal.timeout(30000),method:'POST',cache:'no-store',credentials:'same-origin',
   headers:{'Content-Type':'application/json'},body:JSON.stringify({action,...params})});
 if(!response.headers.get('content-type')?.includes('application/json'))throw Error('계정 서버가 응답하지 않습니다.');
 const result=await response.json();
 if(!response.ok)throw Error(result.message||'계정을 확인하지 못했습니다.');
 return result;
}
function accountHeader(){
 if(!accountEnabled)return '';
 if(accountState.user)return `<div class="site-account"><span><b>${escapeHtml(accountState.user)}</b> 님</span>
 <button type="button" id="fieldSync">새로고침</button><button type="button" id="fieldLogout">로그아웃</button></div>
 ${accountProduction?recoverySettings():''}
 <details class="field-account-options"><summary>계정 및 저장 관리</summary>
 <p>다른 기기에서 수정한 기록은 새로고침하면 볼 수 있습니다. 이전에 이 브라우저에 저장한 지점은 가져오기를 눌러 계정에 복사하세요.</p>
 <button id="fieldCopyLocal" type="button">기존 지점 가져오기</button>
 ${accountProduction?'<details><summary>회원 탈퇴</summary><p>계정과 저장한 모든 지점이 삭제됩니다. 필요한 자료는 먼저 백업하세요.</p><form id="closeAccount" method="post"><label>현재 비밀번호<input type="password" id="closePassword" required autocomplete="current-password"></label><button type="submit">계정 및 지점 삭제</button></form></details>':''}
 </details>`;
 return `<details class="site-account"><summary>로그인 · 회원가입</summary>
   <form id="siteLogin" method="post">
   <p>${accountProduction?'다른 기기에서도 저장한 지점을 볼 수 있습니다. 가입 후 일회용 복구 코드를 꼭 보관하세요.':'테스트용 계정입니다. 다른 곳에서 쓰는 비밀번호는 입력하지 마세요.'}</p>
 ${accountProduction?'<details class="field-account-options"><summary>가입 전 저장 정보 확인</summary><p>아이디, 비밀번호 해시, 복구 코드 해시, 세션과 직접 저장한 좌표·메모·조사 기록을 계정별 동기화에 사용합니다. Neon 싱가포르에 보관하고 탈퇴 시 계정과 기록을 삭제합니다. 브라우저에만 저장한 지점은 별도로 유지됩니다. 민감한 개인정보는 입력하지 마세요.</p>'+(accountState.emailReady?'<p>복구 이메일은 선택 사항입니다. 입력한 주소는 Neon 싱가포르에 보관하고 인증 및 비밀번호 관련 안내 발송에 Google의 Gmail을 이용합니다.</p>':'')+'</details>':''}
   <label>아이디<input id="accountId" autocomplete="username" required minlength="3" maxlength="32" placeholder="한글 또는 영문 등 3자 이상"></label>
   <label>비밀번호<input id="accountPassword" type="password" required minlength="12" maxlength="128" autocomplete="current-password" placeholder="12자 이상"></label>
   ${accountState.emailReady?'<label>복구 이메일 (가입 시 선택)<input type="email" id="recoveryEmail" autocomplete="email" maxlength="254" placeholder="비밀번호 재설정용"></label>':''}
   <div class="field-actions"><button value="login" formnovalidate>로그인</button><button value="register">회원가입</button></div>
   <p role="status" id="accountError"></p>
   </form>
   ${accountProduction?`<details class="field-account-options recovery-panel"><summary>비밀번호를 잊으셨나요?</summary>
   <p>가입할 때나 설정에서 발급받은 복구 코드를 입력하세요. 미리 설정한 복구 수단이 없으면 비밀번호를 재설정할 수 없습니다.</p>
   <button type="button" data-recovery="code">복구 코드로 재설정</button>
   ${accountState.emailReady?'<button type="button" data-recovery="requestReset">이메일로 재설정</button>':''}
   </details>`:''}</details>`;
}
function bindAccount(){
 if(!accountEnabled)return;
 panel.querySelectorAll('[data-recovery]').forEach(b=>b.onclick=()=>openRecovery(b.dataset.recovery));
 const login=document.getElementById('siteLogin'),logout=document.getElementById('fieldLogout');
 const change=async(action,params={})=>{
   const message=document.getElementById(login?'accountError':'fieldStatus');
   if(fieldBulkRunning){message.textContent='토양 일괄조회를 마친 뒤 시도하세요.';return}
   const buttons=login?[...login.querySelectorAll('button')]:[logout,document.getElementById('fieldSync')];
   buttons.forEach(b=>b.disabled=true);
   try{
     const result=await accountRequest(action,params);
     const {recoveryCode,mailSent,...next}=result;accountState=next;
     if(action!=='me')accountChannel?.postMessage('changed');
     accountReady=true;
     fieldCategory='';fieldEditing=null;fieldSourceWell=null;fitFieldNext=true;
     fieldFilter={...emptyFieldFilter};
     fieldSaveNotice=action==='delete'?'계정과 지점을 삭제했습니다.':action==='me'?(accountState.user?'최신 지점을 불러왔습니다.':'다시 로그인해 주세요.'):action==='logout'?'로그아웃했습니다. 이 브라우저의 지점을 표시합니다.':
       action==='register'?'가입했습니다. 이제 이 계정에 지점을 저장합니다.':'내 계정의 지점을 불러왔습니다.';
     if(recoveryCode)showRecoveryCode(recoveryCode,mailSent===true?'가입했습니다. 이메일 인증 링크를 30분 안에 열어 주세요.':mailSent===false?'가입했지만 메일을 발송하지 못했습니다. 계정에서 다시 시도하세요.':'가입했습니다.');
     await activate('fieldwork','replace');
   }catch(error){message.textContent=error.message;buttons.forEach(b=>b.disabled=false)}
 };
 if(logout){
   logout.onclick=()=>change('logout');
   document.getElementById('fieldSync').onclick=()=>{
     if(document.getElementById('fieldEntry').open&&!confirm('작성 중인 내용을 닫고 최신 자료를 불러올까요?'))return;
     change('me');
   };
   document.getElementById('fieldCopyLocal').onclick=async event=>{
     const status=document.getElementById('fieldStatus');
     const button=event.currentTarget;
     try{
       const sites=readGuestSites();
       if(!sites.length){status.textContent='이 브라우저에 저장한 지점이 없습니다.';return}
       if(!confirm('이 브라우저의 지점 '+sites.length+'곳과 조사 기록을 현재 계정에 복사할까요? 기존 지점은 유지됩니다.'))return;
       button.disabled=true;
       await mergeFieldBackup(sites);
       fieldCategory='';fieldFilter={...emptyFieldFilter};fitFieldNext=true;
       await activate('fieldwork','replace');
     }catch(err){status.textContent=err.message}finally{button.disabled=false}
   };
   const close=document.getElementById('closeAccount');
   if(close)close.onsubmit=event=>{
     event.preventDefault();
     if(confirm('이 계정과 계정에 저장한 모든 지점을 삭제할까요? 되돌릴 수 없습니다.'))
       change('delete',{user:accountState.user,password:document.getElementById('closePassword').value});
   };
 }
 if(login)login.onsubmit=event=>{
   event.preventDefault();
   const action=event.submitter?.value||'login';
   change(action,{email:action==='register'?document.getElementById('recoveryEmail')?.value.trim():undefined,id:document.getElementById('accountId').value,password:document.getElementById('accountPassword').value});
 };
}


const accountChannel=accountEnabled&&typeof BroadcastChannel!=='undefined'?new BroadcastChannel('gw-field-session'):null;
if(accountChannel)accountChannel.onmessage=()=>{
  if(!accountState.user)return;
  fieldBulkAbort=true;
  accountReady=false;accountState={user:null};fieldCategory='';fieldEditing=null;fieldSourceWell=null;
  fieldFilter={...emptyFieldFilter};
  if(state.view==='fieldwork')activate('fieldwork','replace');
};

function recoveryDialog(title,body){
 const box=document.createElement('dialog');
 box.className='gw-recovery';
 box.setAttribute('aria-label',title);
 box.innerHTML='<h2>'+title+'</h2>'+body+'<p class="recovery-message" role="status"></p>';
 document.body.append(box);
 box.addEventListener('close',()=>box.remove(),{once:true});
 box.showModal();
 return box;
}
function showRecoveryCode(code,notice){
 const box=recoveryDialog('복구 코드를 저장하세요',`
 <p>${notice}</p>
 <p>비밀번호를 잊었을 때 아이디와 함께 쓰는 일회용 코드입니다. 이 화면을 닫으면 다시 볼 수 없습니다.</p>
 <code dir="ltr"></code>
 <div class="recovery-actions"><button type="button" data-copy>복사</button><button type="button" data-download>파일 저장</button></div>
 <p>다른 사람에게 보내지 마세요. 새 코드를 발급받으면 이전 코드는 사용할 수 없습니다.</p>
 <button type="button" class="primary" data-close>확인하고 닫기</button>`);
 box.querySelector('code').textContent=code;
 const status=box.querySelector('.recovery-message');
 box.querySelector('[data-copy]').onclick=async()=>{
   try{await navigator.clipboard.writeText(code);status.textContent='복사했습니다.'}
   catch{status.textContent='코드를 직접 선택해 복사해 주세요.'}
 };
 box.querySelector('[data-download]').onclick=()=>fieldDownload('지하수정보_복구코드.txt','지하수 정보 한눈에 · 일회용 복구 코드\n'+code+'\n\nhttps://gwcenter.vercel.app/?view=fieldwork\n이 파일을 다른 사람과 공유하지 마세요.','text/plain;charset=utf-8');
 box.querySelector('[data-close]').onclick=()=>box.close();
}
function openRecovery(kind,link=''){
 const reset=kind==='reset'||kind==='code';
 const request=kind==='requestReset',verify=kind==='verify',reissue=kind==='reissue',remove=kind==='removeEmail';
 const title=reset?'새 비밀번호 설정':request?'이메일로 재설정':verify?'복구 이메일 인증':reissue?(accountState.hasCode?'복구 코드 재발급':'복구 코드 발급'):remove?'복구 이메일 삭제':'복구 이메일 등록';
 const box=recoveryDialog(title,`<form method="post">
 ${reset||request||verify?'':'<label>현재 비밀번호<input name="password" type="password" required maxlength="128" autocomplete="current-password"></label>'}
 ${request||kind==='code'?'<label>아이디<input name="id" required maxlength="32" autocomplete="username"></label>':''}
 ${request||kind==='addEmail'?'<label>복구 이메일<input name="email" type="email" maxlength="254" required autocomplete="email"></label>':''}
 ${kind==='code'?'<label>일회용 복구 코드<input name="code" placeholder="GW-…" required maxlength="60" autocomplete="off" spellcheck="false"></label>':''}
 ${reset?'<label>새 비밀번호<input type="password" name="password" required minlength="12" maxlength="128" autocomplete="new-password" placeholder="12자 이상"></label><label>새 비밀번호 확인<input type="password" name="repeat" required minlength="12" maxlength="128" autocomplete="new-password"></label><p>변경하면 모든 기기에서 로그아웃되고 새 복구 코드가 발급됩니다.</p>':''}
 ${reissue&&accountState.hasCode?'<p>기존 코드는 즉시 만료됩니다.</p>':''}
 ${remove?'<p>기존 이메일과 아직 사용하지 않은 이메일 링크가 무효화됩니다. 복구 코드를 보관했는지 확인하세요.</p>':''}
 ${verify?'<p>본인이 요청한 경우에만 인증해 주세요. 인증한 주소로 비밀번호 재설정 링크를 받을 수 있습니다.</p>':''}
 <div class="recovery-actions"><button type="button" data-close>취소</button><button type="submit" class="primary">${reset?'비밀번호 변경':request?'링크 받기':verify?'인증하기':reissue?'발급하기':remove?'삭제하기':'인증 메일 받기'}</button></div>
 </form>`);
 const form=box.querySelector('form');
 const idField=form.elements.namedItem('id');
 if(idField)idField.value=document.getElementById('accountId')?.value||'';
 const status=box.querySelector('.recovery-message');
 box.querySelector('[data-close]').onclick=()=>box.close();
 let busy=false;
 box.oncancel=event=>{if(busy)event.preventDefault()};
 form.onsubmit=async event=>{
   event.preventDefault();
   if(busy)return;
   const params=Object.fromEntries(new FormData(form));
   if(reset&&params.password!==params.repeat){status.textContent='새 비밀번호가 일치하지 않습니다.';return}
   delete params.repeat;
   if(link)params.link=link;
   if(!reset&&!request&&!verify)params.user=accountState.user;
   busy=true;
   form.querySelectorAll('button').forEach(b=>b.disabled=true);
   status.textContent='처리 중입니다…';
   try{
     const result=await accountRequest(reset?'reset':kind,params);
     if(reset||reissue){
       box.close();
       if(reissue){accountState.hasCode=true;const btn=document.getElementById('reissueCode');if(btn){btn.textContent='복구 코드 재발급';btn.previousElementSibling.textContent='기존 코드를 분실했으면 새로 발급하세요.'}}
       else{
         accountReady=false;accountState={user:null};fieldEditing=null;fieldSourceWell=null;fieldCategory='';
         fieldFilter={...emptyFieldFilter};fieldBulkAbort=true;accountChannel?.postMessage('changed');
         if(state.view==='fieldwork')activate('fieldwork','replace');
       }
       showRecoveryCode(result.recoveryCode,reset?'비밀번호를 변경했습니다. 새 비밀번호로 로그인하세요.':'새 복구 코드를 발급했습니다.');
       return;
     }
     form.remove();
     status.textContent=request?'아이디와 인증된 주소가 일치하면 재설정 링크를 보내드립니다. 15분 안에 사용하세요.':verify?'이메일 인증이 완료되었습니다.':remove?'복구 이메일을 삭제했습니다.':'인증 메일을 보냈습니다. 30분 안에 링크를 열어 인증하세요.';
     if(verify||remove){accountChannel?.postMessage('changed');accountReady=false;if(state.view==='fieldwork')activate('fieldwork','replace')}
     const ok=document.createElement('button');ok.textContent='닫기';ok.onclick=()=>box.close();box.append(ok);
   }catch(error){status.textContent=error.message}
   finally{busy=false;form.querySelectorAll('button').forEach(b=>b.disabled=false)}
 };
}
function recoverySettings(){
 return `<details class="field-account-options recovery-panel" ${accountState.hasCode?'':'open'}><summary>비밀번호 복구 설정</summary>
 <p>${accountState.hasCode?'기존 코드를 분실했으면 새로 발급하세요.':'비밀번호를 잊었을 때 사용할 코드를 미리 발급받으세요.'}</p>
 <button type="button" id="reissueCode" data-recovery="reissue">복구 코드 ${accountState.hasCode?'재발급':'발급'}</button>
 ${accountState.emailHint?'<p>인증된 이메일 · '+escapeHtml(accountState.emailHint)+'</p>':''}
 ${accountState.emailReady?'<button type="button" data-recovery="addEmail">이메일 '+(accountState.emailHint?'변경':'등록')+'</button>':''}
 ${accountState.emailHint?'<button type="button" data-recovery="removeEmail">이메일 삭제</button>':''}</details>`;
}
if(accountProduction&&window.self===window.top){
 const incoming=location.hash.match(/^#gw-(reset|verify)=([a-f0-9]{64})$/);
 if(incoming){
   history.replaceState(null,'',location.pathname+location.search);
   window.addEventListener('DOMContentLoaded',()=>openRecovery(incoming[1],incoming[2]),{once:true});
 }
}
