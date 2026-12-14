const fs=require('fs'),vm=require('vm'),assert=require('assert');
const source=fs.readFileSync(process.cwd()+'/app.js','utf8');
const start=source.indexOf('    const HYDRO_LAYER_DEFS='),end=source.indexOf('    function refreshHydroLayers()',start);
const context={matchMedia:()=>({matches:false}),escapeHtml:s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;'),console};
vm.createContext(context);vm.runInContext(source.slice(start,end),context);
const run=s=>vm.runInContext(s,context);
for(const id of ['hydrogeology','lineament','flow_system','water_quality','vulnerability','depth']){
 run(`var def=HYDRO_LAYER_DEFS.find(x=>x.id==='${id}');var props={legend:'1',info:'원자료 설명'};var fill=hydroStyle(def,{properties:props}).fillColor;`);
 assert(run('hydroLegendList(def,[{code:"1",info:"원자료 설명"}]).includes(fill)'));
 run(`hydroOpacity['${id}']=100`);assert.equal(run('hydroStyle(def,{properties:props}).opacity'),0);assert.equal(run('hydroStyle(def,{properties:props}).fillOpacity'),0);
}
run("var flow=HYDRO_LAYER_DEFS.find(x=>x.id==='flow_system')");
assert.notEqual(run("hydroColor(flow,'Aa','함양(대)')"),run("hydroColor(flow,'Ac','함양(소)')"));
assert.notEqual(run("hydroLegendKey(flow,{legend:'Aa',info:'함양(대)'})"),run("hydroLegendKey(flow,{legend:'Aa',info:'다른 설명'})"));
assert(run("hydroLegendList(flow,[{code:'<img>',info:'<script>'}])").includes('&lt;script&gt;'));
assert(run("hydroLegendNote(HYDRO_LAYER_DEFS.find(x=>x.id==='depth'))").includes('판단하지'));
console.log('PASS: six-layer map/legend consistency, opacity, flow shades, regional labels, escaping, unknown-code guidance');
