const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const source = fs.readFileSync(path.join(process.cwd(),'app.js'),'utf8');
const html = fs.readFileSync(path.join(process.cwd(),'index.html'),'utf8');
const helpers = source.slice(source.indexOf('function distanceMeters('),source.indexOf('function roadviewPanel('))
  + source.slice(source.indexOf('function bearingToWell('),source.indexOf('function showWellPopup('));

function fixture() {
  const target = {lat:35.76724951,lon:126.93919463};
  const coords = p => ({getLat:()=>p.lat,getLng:()=>p.lon});
  const position = coords(target);
  const label = {};
  const context = {
    map:{fitBounds:bounds=>{context.bounds=bounds}},
    document:{createElement:()=>({querySelector:()=>label,remove:()=>{context.button=null}})},
    mapWrap:{append:button=>{context.button=button}},
    kakao:{maps:{
      CustomOverlay:class {
        constructor(options){ Object.assign(this,options); context.overlay=this }
        setAltitude(height){ this.altitude=height }
        setRange(range){ this.range=range }
        setMap(viewer){ this.viewer=viewer }
      },
      event:{
        addListener:(viewer,type,fn)=>{viewer[type]=fn},
        removeListener:(viewer,type,fn)=>{assert.equal(viewer[type],fn); delete viewer[type]}
      }
    }}
  };
  vm.runInNewContext(helpers,context);
  const viewer = {
    camera:{lat:target.lat+0.00016,lon:target.lon-0.000193},
    getPosition(){return coords(this.camera)},
    getViewpoint(){return this.view},
    setViewpoint(view){this.view=view}
  };
  context.faceWell(viewer,target);
  const dispose = context.attachWellMarker(viewer,target,position);
  return {viewer,target,position,context,dispose,label};
}

test('Gimje well pin is anchored to the registered coordinate and aimed at ground level',()=>{
  const {viewer,position,context,label}=fixture();
  const pin=context.overlay;
  assert.equal(pin.position,position);
  assert.equal(pin.viewer,viewer);
  assert.equal(pin.altitude,0);
  assert.equal(pin.yAnchor,1);
  assert.equal(pin.xAnchor,0.5);
  assert.ok(pin.range>=250);
  assert.equal(label.textContent,'25 m');
  assert.match(pin.content.innerHTML,/관정 추정 위치/);
  assert.ok(viewer.view.pan>130 && viewer.view.pan<140);
  assert.ok(viewer.view.tilt<0 && viewer.view.tilt>-5);
});

test('moving updates distance and mini-map without rotating the camera until refocused',()=>{
  const {viewer,target,position,context,label,dispose}=fixture();
  viewer.view={pan:269,tilt:10,zoom:2};
  viewer.camera={lat:target.lat,lon:target.lon-0.0005};
  viewer.position_changed();
  assert.equal(context.overlay.position,position);
  assert.equal(context.bounds[1][1],viewer.camera.lon);
  assert.equal(label.textContent,'45 m');
  assert.equal(viewer.view.pan,269);
  context.button.onclick();
  assert.equal(viewer.view.pan,90);
  assert.equal(viewer.view.zoom,0);
  viewer.camera=target;
  viewer.position_changed();
  context.button.onclick();
  assert.equal(label.textContent,'1 m 미만');
  assert.equal(viewer.view.pan,90);
  assert.ok(Number.isFinite(viewer.view.tilt));
  dispose();
  assert.equal(context.button,null);
  assert.equal(context.overlay.viewer,null);
  assert.equal(viewer.position_changed,undefined);
});

test('short back label and marker integration limited to the well viewer',()=>{
  assert.match(html,/id="wellPhotoBack"[^>]*>돌아가기<\/button>/);
  assert.ok(!html.includes('관정으로 돌아가기'));
  assert.match(source,/if \(photoOnly\) \{\s*faceWell\(viewer, selected\);\s*try \{\s*releaseWellMarker = attachWellMarker/);
  assert.match(source,/wellPhotoBack.onclick = returnToWell/);
});
