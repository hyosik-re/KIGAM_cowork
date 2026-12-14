const fs=require('fs'),vm=require('vm'),assert=require('assert');
const html=fs.readFileSync(process.cwd()+'/app.js','utf8');
const code=html.slice(html.indexOf('    // Status messages'),html.indexOf('    // 대체자료(GLiM)'));
const nodes={hydroStatus:{innerHTML:''}};
const pending=[];
const node=()=>({setAttribute(){},addEventListener(){},classList:{toggle(){}},querySelector:()=>node()});
const sandbox={matchMedia:()=>({matches:false}),mapWrap:{append(){}},console,AbortController,Date,Map,Set,Number,String,Math,Error,TypeError,setTimeout,clearTimeout,
  escapeHtml:s=>String(s).replaceAll('<','&lt;'),document:{createElement:node,getElementById:id=>nodes[id]},
  map:{getZoom:()=>12,getBounds:()=>({getSouth:()=>36,getNorth:()=>37,getWest:()=>127,getEast:()=>128}),removeLayer:()=>{}},state:{overlays:[]},
  L:{DomEvent:{disableClickPropagation(){},disableScrollPropagation(){}},geoJSON:data=>({data,addTo(){return this}})},fetch:()=>new Promise(resolve=>pending.push(resolve))};
vm.createContext(sandbox);vm.runInContext(code,sandbox);
const run=s=>vm.runInContext(s,sandbox);
const response=data=>({ok:true,json:async()=>data});
(async()=>{
  assert(run("groundwaterStatus({period:{end:'2000-01-01 00:00'}})").includes('24시간'));
  assert.equal(run("hydroStyle(HYDRO_LAYER_DEFS[0],{properties:{legend:'1'}}).fillOpacity"),.55);
  run("hydroOpacity.hydrogeology=100");assert.equal(run("hydroStyle(HYDRO_LAYER_DEFS[0],{properties:{}}).opacity"),0);
  run("hydroWanted.hydrogeology=true;hydroStatus.hydrogeology={state:'ok',count:800,limited:true,limit:800};renderHydroStatus()");
  assert(nodes.hydroStatus.innerHTML.includes('일부 자료만 표시'));
  run("hydroStatus.hydrogeology={state:'ok',count:0};renderHydroStatus()");assert(nodes.hydroStatus.innerHTML.includes('조회 성공'));
  run("hydroStatus.hydrogeology={state:'zoom',minZoom:10};renderHydroStatus()");assert(nodes.hydroStatus.innerHTML.includes('확대 필요'));
  await assert.rejects(sandbox.dataResponse({ok:false,status:502,headers:{get:()=> 'auth'},json:async()=>({})}),/인증 오류/);
  const old=run('fetchHydroLayer(HYDRO_LAYER_DEFS[0])'),latest=run('fetchHydroLayer(HYDRO_LAYER_DEFS[0])');
  pending[1](response({features:[{properties:{legend:'2'}}],query_complete:true}));await latest;
  pending[0](response({features:[],query_complete:true}));await old;
  assert.equal(run('hydroStatus.hydrogeology.count'),1,'late response must not overwrite new map');
  assert.equal(run('state.overlays.length'),1);
  console.log('PASS: status, legend rendering, opacity, limit notice, auth errors, out-of-order responses');
})().catch(e=>{console.error(e);process.exit(1)});
