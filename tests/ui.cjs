const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const app=fs.readFileSync('app.js','utf8'),field=fs.readFileSync('fieldwork.js','utf8');
const slice=(s,start,end)=>{const i=s.indexOf(start),j=s.indexOf(end,i+1);assert(i>=0&&j>i,start);return s.slice(i,j)};
const all=[{id:'1',kind:'허가공',lat:36.37851,lon:127.35931},{id:'2',kind:'신고공',lat:36.37852,lon:127.36241}];
let data=[{id:'sample1',name:'Gimje',sample:{sampleId:'GW1'},lat:35.85,lon:126.97,note:'latest'}];
const g={URL,URLSearchParams,console,crypto,structuredClone,state:{lat:36.378500,lon:127.359300,address:'Daejeon',view:'wells'},location:{href:'https://gwcenter.vercel.app/'},
 d:{items:all},restoringWell:false,linkedWell:null,selectedIndex:-1,wellMarkers:all.map(i=>({})),highlightWellMarker(){},panel:{querySelectorAll(){return[]}},document:{getElementById(){return {}}},wellCard:()=>'',wellRoadviewButton:()=>'',showWellPopup(){},syncUrl(){},
 loadFieldSites:()=>structuredClone(data),storeFieldSites:async a=>{data=structuredClone(a)}};
const code=[slice(app,'function parseCoordInput','function applyResolvedLocation'),slice(app,'function normalizeWellRadius','let historyReady'),slice(app,'function selectWell(i','d.items.slice(0,markerCount).forEach'),slice(field,'function fieldSampleId','function fieldCurrentWaterResult'),slice(field,'function readBackupDocument','function fieldSoilValue'),slice(field,'function fieldSampleIndex','function sameFieldWaterValue')].join('\n');
vm.runInNewContext(code,g);
for(const x of ['35.858503\t126.974924','35.858503 126.974924','35.858503, 126.974924'])assert.equal(g.parseCoordInput(x).lon,126.974924);
console.log('coords tab, space, comma passed');

const test=require('node:test');
test('new links retain search center, selected well and radius, old links still open',()=>{
 g.state.wellRadius=0.5;
 g.selectWell(0,true);
 assert.equal(g.currentShareUrl().searchParams.get('well'),'1');
 g.selectWell(1);
 const q=g.currentShareUrl().searchParams;
 assert.equal(q.get('radius'),'0.5');
 assert.equal(+q.get('lon'),g.state.lon);
 assert.equal(+q.get('wellLon'),all[1].lon);
 assert.equal(q.get('kind'),all[1].kind);
 g.linkedWell=g.wellFromUrl(q);
 let restored=-1;
 g.restoreLinkedWell(all,i=>restored=i);
 assert.equal(restored,1);
 assert.equal(g.normalizeWellRadius(-2),0.2);
 g.state.lat=all[0].lat;g.state.lon=all[0].lon;
 g.linkedWell=g.wellFromUrl(new URLSearchParams('view=wells&well=1'));
 g.restoreLinkedWell(all,i=>restored=i);
 assert.equal(restored,0);
});
test('conflicting and repeated backups preserve the latest data and unique samples',async()=>{
 const old={...data[0],note:'previous'};
 const incoming=g.readBackupDocument(JSON.stringify({schema:'aqua-fieldwork-v1',sites:[
   old,{...old,id:'other'},{...old,id:'new',sample:{sampleId:'GW2'}},
   {...old,id:'more',sample:{sampleId:' GW2 '}},{...old,id:'blank',sample:{}}
 ]}));
 assert.equal(await g.mergeFieldBackup(incoming),2);
 assert.match(g.fieldSaveNotice,/중복 시료번호 2건/);
 assert.equal(await g.mergeFieldBackup(incoming),0);
 assert.equal(data.length,3);
 assert.equal(data[0].note,'latest');
 for(const id of ['GW1','GW2'])assert.equal(g.fieldSampleIndex(data).get(id).length,1);
});
test('help matches guest and signed-in storage',()=>{
 const page=fs.readFileSync('about.html','utf8');
 assert.match(page,/지점 저장/);assert.match(page,/다른 기기/);
 assert.doesNotMatch(page,/조사 후보에 추가/);
});
