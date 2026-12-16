const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const {test}=require('node:test');
const app=fs.readFileSync('app.js','utf8');
const mobile=fs.readFileSync('mobile.js','utf8');
function section(s,a,b){
  const i=s.indexOf(a), j=s.indexOf(b,i+1);
  assert(i>=0 && j>i);
  return s.slice(i,j);
}
const code=section(app,'function normalizeWellRadius','let historyReady')
  +section(app,'function applyUrlState','async function soil')
  +section(app,'function wellMarkerStyle','function highlightWellMarker');

test('ordinary and nested Korean labels round-trip without modifying the coordinate or well',()=>{
  const address='대전광역시 유성구 과학로 124 (가정동)';
  for(const encoded of [address,encodeURIComponent(address),encodeURIComponent(address).replaceAll('%20','+')]){
    const params=new URLSearchParams({lat:35.858503,lon:126.974924,addr:encoded,view:'wells',well:'2201000255',kind:encodeURIComponent('신고공')});
    const s={URL,URLSearchParams,location:{search:'?'+params,href:'https://gwcenter.vercel.app/'},state:{view:'wells'}};
    vm.runInNewContext(code,s);
    assert(s.applyUrlState());
    assert.equal(s.state.address,address);
    s.linkedWell=s.wellFromUrl(params);
    const share=s.currentShareUrl().searchParams;
    for(const key of ['lat','lon','well'])assert.equal(share.get(key),params.get(key));
    assert.equal(share.get('kind'),'신고공');
    assert.equal(share.get('addr'),address);
  }
});

test('malformed and literal percent text are left intact',()=>{
  const s={};
  vm.runInNewContext(code,s);
  for(const label of [null,'A+B 10%','대전 %20','%EB%8C%80%ZZ','%E0%A4%A','%2520']){
    assert.equal(s.decodeLinkLabel(label),label);
  }
});

test('marker radius changes without transforming the projected point',()=>{
  const s={window:{}};
  vm.runInNewContext(code,s);
  assert.deepEqual([s.wellMarkerStyle().radius,s.wellMarkerStyle(true).radius],[6,9]);
  s.window.gwMobile={active:true};
  assert.deepEqual([s.wellMarkerStyle().radius,s.wellMarkerStyle(true).radius],[10,13]);
  assert.doesNotMatch(fs.readFileSync('mobile.css','utf8'),/\.well-map-marker[^{]*\{[^}]*transform\s*:/);
});

test('keyboard only scrolls inside the sheet and restores the page after dismissal',()=>{
  const v={height:485,offsetTop:0,scale:1};
  const focus={matches:()=>true,getBoundingClientRect:()=>({top:500,bottom:544,height:44})};
  const content={scrollTop:31,contains:e=>e===focus,getBoundingClientRect:()=>({top:80,bottom:485})};
  const scrolls=[], frames=[], inset=[];
  const s={mobile:{matches:true},content,opened:true,innerHeight:844,
    window:{visualViewport:v,scrollY:81,scrollTo:(...p)=>scrolls.push(p)},
    document:{activeElement:focus},requestAnimationFrame:f=>frames.push(f),
    sheet:{style:{setProperty:(_,value)=>inset.push(value)}},scheduleMapResize(){}};
  vm.runInNewContext(section(mobile,'let frame=0','function afterEdit'),s);
  const run=()=>{s.keyboard();frames.shift()()};
  run();
  assert.equal(inset.at(-1),'359px');
  assert.equal(content.scrollTop,100);
  assert.equal(scrolls.length,0);
  s.document.activeElement={matches:()=>false};
  v.height=844;v.scale=1.5;
  run();
  assert.equal(scrolls.length,0);
  v.scale=1;
  run();
  assert.equal(inset.at(-1),'0px');
  assert.deepEqual(scrolls,[[0,0]]);
  assert.equal(content.scrollTop,100);
});
