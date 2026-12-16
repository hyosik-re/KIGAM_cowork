
    const panelGroups={map:['overview','streetview','geology','topo','hydro','soil','landuse'],observe:['wells','groundwater','weather'],field:['fieldwork']};
    const panelLastView={map:'overview',observe:'wells',field:'fieldwork'};
    function syncPanelNavigation(view){
      const group=Object.keys(panelGroups).find(k=>panelGroups[k].includes(view))||'map';
      panelLastView[group]=view;
      document.querySelectorAll('[data-panel-group]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.panelGroup===group)));
      document.querySelectorAll('.tab').forEach(b=>b.hidden=!panelGroups[group].includes(b.dataset.view));
      document.getElementById('mapTabs').dispatchEvent(new Event('tabschange'));
      document.getElementById('side').scrollTop=0;
    }
    document.querySelectorAll('[data-panel-group]').forEach(b=>b.addEventListener('click',()=>activate(panelLastView[b.dataset.panelGroup])));
    // Fold long introductory copy without hiding source, errors or results.
    const panelHelpObserver=new MutationObserver(()=>{
      const target=document.getElementById('panel');
      const paragraphs=[...target.children].filter(el=>el.tagName==='P'&&!el.className&&!el.id&&el.textContent.length>110);
      if(!paragraphs.length)return;
      let help=target.querySelector(':scope > .panel-help');
      if(!help){help=document.createElement('details');help.className='panel-help';const summary=document.createElement('summary');summary.textContent='자료 설명 · 이용 안내';help.append(summary);target.append(help)}
      paragraphs.forEach(el=>help.append(el));
    });
    panelHelpObserver.observe(document.getElementById('panel'),{childList:true});

    const state={lat:36.380076,lon:127.357642,address:'대전광역시 유성구 과학로 124',view:'overview',overlays:[],isDefault:true,satellite:false};
    const panel=document.getElementById('panel');
    const mapWrap=document.getElementById('mapWrap');
    const roadviewStage=document.getElementById('roadviewStage');
    const landuseLegendEl=document.getElementById('landuseLegend');
    const geologyLegendEl=document.getElementById('geologyLegend');
    const mapTipEl=document.getElementById('mapTip');
    const mapTipDefault=mapTipEl.textContent;
    function compassLabel(deg){const dirs=['북','북동','동','남동','남','남서','서','북서'];return dirs[Math.round(((deg%360+360)%360)/45)%8]}
    const map=L.map('map').setView([state.lat,state.lon],14);
    // Base layers are pinned below overlays. Without an explicit zIndex, anything added to the map
    // later (the osm tileerror fallback, the satellite toggle) lands on top of the geology overlay
    // in the tile pane and hides it mid-pan.
    const BASE_Z=1,OVERLAY_Z=400;
    const vworld=L.tileLayer('/api/vworld-tile/{z}/{x}/{y}.png',{minZoom:5,maxZoom:19,zIndex:BASE_Z,attribution:'지도 © VWorld 디지털트윈국토'}).addTo(map);
    const vworldSat=L.tileLayer('/api/vworld-tile/{z}/{x}/{y}.png?layer=Satellite',{minZoom:5,maxZoom:19,zIndex:BASE_Z,attribution:'위성영상 © VWorld 디지털트윈국토'});
    const osm=L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,zIndex:BASE_Z,attribution:'© OpenStreetMap contributors'});
    const topo=L.tileLayer('https://tile.opentopomap.org/{z}/{x}/{y}.png',{maxZoom:17,zIndex:BASE_Z,attribution:'© OpenTopoMap · OpenStreetMap contributors · SRTM'});
    const locationIcon=L.divIcon({className:'location-marker',html:'<span class="location-marker-shape"><i></i></span>',iconSize:[34,42],iconAnchor:[17,40],popupAnchor:[0,-38]});
    const pin=L.marker([state.lat,state.lon],{icon:locationIcon,title:'선택한 기준 위치',alt:'선택한 기준 위치',zIndexOffset:500}).bindTooltip('선택한 기준 위치',{direction:'top',offset:[0,-36]}).addTo(map);
    // Keep the hit area and drawing anchored to the same Leaflet point at any zoom.
    function wellMarkerStyle(selected=false){
      const mobile=window.gwMobile?.active;
      const radius=mobile ? (selected?13:10) : (selected?9:6);
      return {radius,color:selected?'#173f36':'#fff',weight:selected?3:1.5,opacity:1};
    }
    function highlightWellMarker(marker,selected){marker.setStyle(wellMarkerStyle(selected));marker.getElement()?.classList.toggle('is-selected-well',selected);if(selected)marker.bringToFront()}
    function wellMarkerKey(){return '<div class="well-marker-key" aria-label="지도 기호 안내"><span><i class="key-location" aria-hidden="true"></i>기준 위치</span><span><i class="key-well" aria-hidden="true"></i>주변 관정</span><span><i class="key-selected" aria-hidden="true"></i>선택 관정</span></div>'}

    const colors={residential:'#e7d9ca',commercial:'#e8b3ad',retail:'#edc0d4',industrial:'#d4c5dc',farmland:'#e9e4a6',farm:'#e9e4a6',forest:'#8fb78d',wood:'#8fb78d',grassland:'#c6dca9',park:'#b6d6ad',garden:'#c7dfb9',water:'#9fcbe1'};
    const geologyColors={mt:'#8a6b83',pa:'#d47b63',pb:'#526b78',pi:'#c28b68',py:'#996f64',sc:'#6fa7a2',sm:'#c3aa78',ss:'#d7bd87',su:'#e6d9ae',va:'#d88a72',vb:'#697c77',vi:'#bc806c',wb:'#7eb6ce',nd:'#b8beb9'};
    function loading(text){return `<div class="status"><span class="spinner"></span>${escapeHtml(text)}</div>`}function error(text){return `<div class="status error">${escapeHtml(text)}</div>`}
    function escapeHtml(s){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
    let searchErrorTimer=null;
    function showSearchError(message){const el=document.getElementById('searchError');el.textContent=message;el.style.display='block';clearTimeout(searchErrorTimer);searchErrorTimer=setTimeout(()=>{el.style.display='none'},6000)}
    function hideSearchError(){clearTimeout(searchErrorTimer);document.getElementById('searchError').style.display='none'}
    function downloadCsv(filename,header,rows){const esc=v=>{const s=v==null?'':String(v);return /[",\n]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s};const csv=[header,...rows].map(r=>r.map(esc).join(',')).join('\r\n');const blob=new Blob(['﻿'+csv],{type:'text/csv;charset=utf-8;'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=filename;document.body.appendChild(a);a.click();document.body.removeChild(a);URL.revokeObjectURL(url)}
    function coordText(lat,lon){return `${lat.toFixed(5)} · ${lon.toFixed(5)} (WGS84)`}
    function clear(){state.overlays.forEach(x=>map.removeLayer(x));state.overlays=[]}
    let requestSeq=0;
    let roadviewClickHandler=null,roadviewViewer=null;
    let releaseWellMarker;
    function hideRoadview(){
      releaseWellMarker?.();
      releaseWellMarker = null;
      roadviewStage.classList.remove('active');roadviewStage.innerHTML='';mapWrap.classList.remove('roadview-mode','roadview-pick-mode');roadviewViewer=null;mapTipEl.textContent=mapTipDefault;if(roadviewClickHandler){map.off('click',roadviewClickHandler);roadviewClickHandler=null}if(!map.hasLayer(pin))pin.addTo(map);if(map.zoomControl&&!map.zoomControl._map)map.zoomControl.addTo(map);if(state.view==='streetview')mapWrap.classList.add('roadview-pick-mode');setTimeout(()=>map.invalidateSize(),0)}
    function selectRoadviewLocation(e){state.lat=e.latlng.lat;state.lon=e.latlng.lng;state.address='지도에서 선택한 위치';state.isDefault=false;pin.setLatLng(e.latlng).bindPopup('거리뷰 기준 위치');document.getElementById('coord').textContent=coordText(state.lat,state.lon);streetview();syncUrl()}
    map.on('click',e=>{if(!photoOnly && state.view==='streetview'&&!roadviewClickHandler)selectRoadviewLocation(e)});
    function base(layer='vworld'){hideRoadview();hideLanduseLegend();hideBasinLines();hideHydroLayers();geologyLegendEl.classList.remove('active');if(map.hasLayer(vworld))map.removeLayer(vworld);if(map.hasLayer(vworldSat))map.removeLayer(vworldSat);if(map.hasLayer(osm))map.removeLayer(osm);if(map.hasLayer(topo))map.removeLayer(topo);(layer==='topo'?topo:(state.satellite?vworldSat:vworld)).addTo(map)}
    function syncSatToggleUI(){const btn=document.getElementById('satToggle');btn.textContent=state.satellite?'일반지도':'위성지도';btn.classList.toggle('active',state.satellite);btn.setAttribute('aria-pressed',String(state.satellite))}
    function toggleSatellite(){state.satellite=!state.satellite;syncSatToggleUI();if(map.hasLayer(vworld)||map.hasLayer(vworldSat)){if(map.hasLayer(vworld))map.removeLayer(vworld);if(map.hasLayer(vworldSat))map.removeLayer(vworldSat);(state.satellite?vworldSat:vworld).addTo(map)}syncUrl('replace')}
    document.getElementById('satToggle').onclick=toggleSatellite;
    vworld.on('tileerror',()=>{if(map.hasLayer(vworld)&&!map.hasLayer(osm))osm.addTo(map)});
    let basinMoveHandler=null,basinDebounce=null,basinLayer=null,basinSeq=0;
    function hideBasinLines(){++basinSeq;if(basinMoveHandler){map.off('moveend',basinMoveHandler);basinMoveHandler=null}if(basinDebounce){clearTimeout(basinDebounce);basinDebounce=null}if(basinLayer){map.removeLayer(basinLayer);basinLayer=null}}
    async function fetchBasinLines(){const token=++basinSeq;try{const b=map.getBounds(),r=await fetch(`/api/basin-lines?south=${b.getSouth()}&west=${b.getWest()}&north=${b.getNorth()}&east=${b.getEast()}`);if(token!==basinSeq||!r.ok)return;const data=await r.json();if(token!==basinSeq)return;if(basinLayer)map.removeLayer(basinLayer);basinLayer=L.geoJSON(data,{style:f=>f.properties.level==='major'?{color:'#1f78b4',weight:2.5,fill:false}:{color:'#8dbd42',weight:1.2,dashArray:'4 3',fill:false},onEachFeature:(f,l)=>l.bindPopup(`<b>${f.properties.level==='major'?'대권역':'중권역'}</b> · ${f.properties.name||'-'}`)}).addTo(map)}catch(e){}}
    function watchBasinLines(){basinMoveHandler=()=>{clearTimeout(basinDebounce);basinDebounce=setTimeout(fetchBasinLines,500)};map.on('moveend',basinMoveHandler);fetchBasinLines()}
    async function basinInfoHtml(){try{const r=await fetch(`/api/basin?lat=${state.lat}&lon=${state.lon}`);if(!r.ok)return '';const b=await r.json();return `<div class="metrics"><div class="metric"><span>대권역</span><b>${b.major?b.major.name:'-'}</b></div><div class="metric"><span>중권역</span><b>${b.mid?b.mid.name:'-'}</b></div></div>`}catch(e){return ''}}
    function demoHint(){return state.isDefault?'<div class="card">예시 위치입니다. 상단 검색창에서 원하는 주소를 검색하거나 "현재위치"를 눌러보세요.</div>':''}
    async function overview(){base();const token=++requestSeq;panel.innerHTML=`<div class="eyebrow">위치 정보</div><h1>검색 위치</h1><p>${escapeHtml(state.address)}</p>${demoHint()}<div class="metrics"><div class="metric"><span>위도</span><b>${state.lat.toFixed(5)}</b></div><div class="metric"><span>경도</span><b>${state.lon.toFixed(5)}</b></div></div>${loading('유역(대권역·중권역) 조회 중...')}<div class="card">브이월드 국가공간정보 배경지도와 지오코더를 적용한 Vercel 공유 전용 페이지입니다.</div><p class="source">2D 지도·주소 검색: VWorld 디지털트윈국토 API</p>`;watchBasinLines();const basinHtml=await basinInfoHtml();if(token!==requestSeq)return;panel.innerHTML=`<div class="eyebrow">위치 정보</div><h1>검색 위치</h1><p>${escapeHtml(state.address)}</p>${demoHint()}<div class="metrics"><div class="metric"><span>위도</span><b>${state.lat.toFixed(5)}</b></div><div class="metric"><span>경도</span><b>${state.lon.toFixed(5)}</b></div></div>${basinHtml}<div class="card">브이월드 국가공간정보 배경지도와 지오코더를 적용한 Vercel 공유 전용 페이지입니다.<br>파란 선=대권역 경계 · 초록 점선=중권역 경계</div><p class="source">2D 지도·주소 검색: VWorld 디지털트윈국토 API · 유역 경계: VWorld 수자원관리도</p>`}
    let kakaoLoader;
    function loadKakaoMaps(key){if(window.kakao?.maps)return new Promise(resolve=>window.kakao.maps.load(resolve));if(kakaoLoader)return kakaoLoader;kakaoLoader=new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error('카카오 지도 SDK 연결 시간이 초과되었습니다.')),15000),script=document.createElement('script');script.src=`https://dapi.kakao.com/v2/maps/sdk.js?appkey=${encodeURIComponent(key)}&autoload=false`;script.onload=()=>window.kakao?.maps?window.kakao.maps.load(()=>{clearTimeout(timer);resolve()}):reject(new Error('카카오 지도 SDK를 초기화하지 못했습니다.'));script.onerror=()=>{clearTimeout(timer);reject(new Error('카카오 지도 SDK를 불러오지 못했습니다.'))};document.head.appendChild(script)});return kakaoLoader}
    function nearestPano(client,position,radii,index=0){return new Promise(resolve=>client.getNearestPanoId(position,radii[index],panoId=>{if(panoId!=null||index===radii.length-1)resolve({panoId,radius:radii[index]});else nearestPano(client,position,radii,index+1).then(resolve)}))}
    function distanceMeters(a,b){const rad=x=>x*Math.PI/180,dLat=rad(b.lat-a.lat),dLon=rad(b.lon-a.lon),q=Math.sin(dLat/2)**2+Math.cos(rad(a.lat))*Math.cos(rad(b.lat))*Math.sin(dLon/2)**2;return 6371000*2*Math.atan2(Math.sqrt(q),Math.sqrt(1-q))}
    function roadviewPanel(found,distance){const exact=distance<1000?`${Math.round(distance)} m`:`${(distance/1000).toFixed(2)} km`;panel.innerHTML=`<div class="eyebrow">거리뷰 실시간 지도</div><h1>거리뷰 위치와 시선</h1><p>화면 왼쪽 아래 미니맵을 클릭하면 기준 위치를 변경할 수 있습니다. 거리뷰에서 이동하거나 회전하면 촬영 위치와 주황색 화살표(시선 방향)가 미니맵에 실시간 반영됩니다.</p><div class="metrics"><div class="metric"><span>가장 가까운 사진</span><b>${exact}</b></div><div class="metric"><span>탐색 반경</span><b>${found.radius>=1000?found.radius/1000+' km':found.radius+' m'}</b></div></div><div class="roadview-legend"><span><i style="background:#8dbd42"></i>선택한 기준 위치</span><span><i style="background:#1f78b4"></i>실제 파노라마 촬영 위치</span><span><i style="background:#f39c12"></i>현재 바라보는 방향</span></div>${roadviewLinks()}<p class="source">거리 사진: Kakao Maps Roadview · 거리는 선택 지점과 실제 파노라마 좌표의 직선거리</p>`}
    function roadviewLinks(){const query=state.address==='지도에서 선택한 위치'?`${state.lat.toFixed(6)}, ${state.lon.toFixed(6)}`:state.address,encoded=encodeURIComponent(query),naver=`https://map.naver.com/p/search/${encoded}`,kakao=`https://map.kakao.com/?q=${encoded}`,google=`https://www.google.com/maps/search/?api=1&query=${encoded}`;return `<div class="roadview-actions"><a class="naver" href="${naver}" target="_blank" rel="noopener noreferrer">네이버 거리뷰<br>주소 검색 ↗</a><a class="kakao" href="${kakao}" target="_blank" rel="noopener noreferrer">카카오맵<br>주소 검색 ↗</a><a class="google" href="${google}" target="_blank" rel="noopener noreferrer">Google 지도<br>주소 검색 ↗</a></div>`}
    async function streetview(){const token=++requestSeq;clear();base();
      if (photoOnly) mapTipEl.textContent = '관정 주변 거리뷰를 찾고 있습니다…';
      panel.innerHTML=`<div class="eyebrow">카카오 거리뷰</div><h1>검색 위치 거리뷰</h1><p>${escapeHtml(state.address)}</p>${loading('최대 5 km 안에서 가장 가까운 로드뷰를 찾는 중...')}${roadviewLinks()}`;try{const response=await fetch('/api/client-config');if(token!==requestSeq)return;if(!response.ok){const detail=await response.json().catch(()=>({}));throw new Error(detail.detail||'카카오 키 설정을 불러오지 못했습니다.')}const config=await response.json();if(token!==requestSeq)return;await loadKakaoMaps(config.kakao_js_key);if(token!==requestSeq)return;const selected={lat:state.lat,lon:state.lon},position=new kakao.maps.LatLng(selected.lat,selected.lon),client=new kakao.maps.RoadviewClient(),found=await nearestPano(client,position,photoOnly ? [50,100,250] : [50,100,250,500,1000,2000,5000]);if(token!==requestSeq)return;if (photoOnly && found.panoId == null) {
        mapTipEl.textContent = '이 관정 반경 250 m 안에는 카카오 거리 사진이 없습니다.';
        return;
      }
      if(found.panoId==null)throw new Error('선택 위치 반경 5 km 안에서 카카오 로드뷰를 찾지 못했습니다. 지도를 클릭해 다른 위치를 선택해 보세요.');roadviewStage.innerHTML='';roadviewStage.classList.add('active');mapWrap.classList.add('roadview-mode');if(map.hasLayer(pin))map.removeLayer(pin);if(map.zoomControl&&map.zoomControl._map)map.zoomControl.remove();setTimeout(()=>map.invalidateSize(),220);const viewer=new kakao.maps.Roadview(roadviewStage);roadviewViewer=viewer;const arrowIcon=L.divIcon({className:'pano-arrow-icon',html:'<div class="pano-cone"><div class="pano-arrow"></div><div class="pano-dot"></div></div>',iconSize:[28,28],iconAnchor:[14,14]}),group=L.layerGroup().addTo(map),selectedMarker=L.circleMarker([selected.lat,selected.lon],{radius:8,color:'#fff',weight:3,fillColor:'#8dbd42',fillOpacity:1}).bindPopup('<b>선택한 기준 위치</b>').addTo(group),distanceLine=L.polyline([[selected.lat,selected.lon],[selected.lat,selected.lon]],{color:'#1f78b4',weight:2,dashArray:'6 6'}).addTo(group),arrowMarker=L.marker([selected.lat,selected.lon],{icon:arrowIcon,interactive:false}).bindPopup('<b>실제 파노라마 촬영 위치 · 현재 보는 방향</b>').addTo(group);state.overlays.push(group);const sync=refreshPanel=>{if(roadviewViewer!==viewer)return;const p=viewer.getPosition?.();if(!p)return;const pano={lat:p.getLat(),lon:p.getLng()},viewpoint=viewer.getViewpoint?.()||{pan:0},pan=viewpoint.pan||0,distance=distanceMeters(selected,pano);arrowMarker.setLatLng([pano.lat,pano.lon]);const arrowEl=arrowMarker.getElement()?.querySelector('.pano-arrow');if(arrowEl)arrowEl.style.transform=`rotate(${pan}deg)`;mapTipEl.textContent = photoOnly
        ? `${releaseWellMarker ? "" : "마커 표시 불가 · "}관정까지 ${Math.round(distance)} m · 시선 ${compassLabel(pan)}`
        : `미니맵을 클릭하면 위치가 바뀝니다 · 보는 방향: ${compassLabel(pan)} (${Math.round(pan)}°)`;distanceLine.setLatLngs([[selected.lat,selected.lon],[pano.lat,pano.lon]]);if(refreshPanel && !photoOnly)roadviewPanel(found,distance)};await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error('로드뷰 파노라마 연결 시간이 초과되었습니다.')),15000);kakao.maps.event.addListener(viewer,'init',()=>{clearTimeout(timer);resolve()});viewer.setPanoId(found.panoId,position)});if(token!==requestSeq)return;if (photoOnly) {
        faceWell(viewer, selected);
        try {
          releaseWellMarker = attachWellMarker(viewer, selected, position);
        } catch (err) {
          console.warn('관정 마커를 표시하지 못했습니다.',err);
        }
      }
      sync(true);kakao.maps.event.addListener(viewer,'position_changed',()=>sync(true));kakao.maps.event.addListener(viewer,'viewpoint_changed',()=>sync(false));
      if (photoOnly && releaseWellMarker) return;
      const initial=viewer.getPosition(),bounds=[[selected.lat,selected.lon],[initial.getLat(),initial.getLng()]];map.fitBounds(bounds,{padding:[35,35],maxZoom:17});
      if (photoOnly) return;
      roadviewClickHandler=e=>{state.lat=e.latlng.lat;state.lon=e.latlng.lng;state.address='지도에서 선택한 위치';state.isDefault=false;pin.setLatLng(e.latlng).bindPopup('거리뷰 기준 위치');document.getElementById('coord').textContent=coordText(state.lat,state.lon);streetview();syncUrl()};map.on('click',roadviewClickHandler)}catch(e){if(token!==requestSeq)return;hideRoadview();
      if (photoOnly) {
        mapTipEl.textContent = '거리뷰를 불러오지 못했습니다. 돌아가서 다시 시도해 주세요.';
        return;
      }
      panel.innerHTML=`<div class="eyebrow">카카오 거리뷰</div><h1>검색 위치 거리뷰</h1>${error(e.message)}<div class="card">거리뷰가 없는 지역에서는 지도를 클릭해 도로나 가까운 시가지 쪽으로 기준 위치를 옮겨 보세요.</div>${roadviewLinks()}<p class="source">카카오 로드뷰 탐색 범위: 선택 위치에서 최대 5 km</p>`}}
    const eraLabels={PCE:'선캄브리아기',Cm:'캄브리아기',O:'오르도비스기',S:'실루리아기',D:'데본기',C:'석탄기',P:'페름기',T:'트라이아스기',J:'쥐라기',K:'백악기',Pg:'고제3기',N:'신제3기',Q:'제4기'};
    // 지질도 기호는 "지질시대 + 암상" 조합이다(예: Jgr = 쥐라기 화강암). 시대 기호만으로는 화강암인지
    // 퇴적암인지 알 수 없어, 암상 기호를 암석 대분류별로 묶어 함께 제공한다.
    const lithoGroups=[
      {name:'화성암 · 심성암',hint:'마그마가 땅속에서 천천히 식어 굳은 암석',color:'#d47b63',items:[['gr','화강암'],['bgr','흑운모화강암'],['pgr','반상화강암'],['agr','알칼리화강암'],['gd','화강섬록암'],['qd','석영섬록암'],['di','섬록암'],['gb','반려암'],['sy','섬장암'],['ud','초염기성암'],['peg','페그마타이트'],['ap','아플라이트']]},
      {name:'화성암 · 화산암',hint:'용암이 지표에서 빠르게 식었거나 화산분출물이 쌓인 암석',color:'#d88a72',items:[['an','안산암'],['ba','현무암'],['rh','유문암'],['da','데사이트'],['tf','응회암'],['vb','화산각력암'],['po','반암']]},
      {name:'퇴적암',hint:'모래·진흙·석회질 등이 쌓여 굳은 암석',color:'#d7bd87',items:[['ss','사암'],['sh','셰일'],['ms','이암'],['st','실트암'],['cg','역암'],['ls','석회암'],['do','백운암'],['co','석탄층']]},
      {name:'변성암',hint:'기존 암석이 열·압력을 받아 성질이 바뀐 암석',color:'#8a6b83',items:[['gn','편마암'],['bgn','흑운모편마암'],['sch','편암'],['ph','천매암'],['sl','점판암'],['qz','규암'],['ma','대리암'],['am','각섬암'],['hn','혼펠스'],['mig','혼성암'],['se','사문암']]},
      {name:'미고결 퇴적층',hint:'아직 굳지 않은 최근 퇴적물 · 지하수 대수층이 되는 경우가 많음',color:'#9fc0d4',items:[['a','충적층'],['al','충적층'],['t','단구층'],['d','붕적층'],['fl','선상지 퇴적층']]},
    ];
    function lithoLegendHtml(){return lithoGroups.map(g=>`<div class="litho-group"><div class="litho-head"><i style="background:${g.color}"></i><b>${g.name}</b></div><p class="litho-hint">${g.hint}</p><div class="litho-items">${g.items.map(([code,name])=>`<span><b>${code}</b> ${name}</span>`).join('')}</div></div>`).join('')}
    function geologyLegendHtml(){return `<button id="geologyLegendToggle" class="geology-legend-toggle" type="button" aria-expanded="false" aria-controls="geologyLegendBody"><span>지질도 범례</span><span class="geology-legend-state">펼치기 ＋</span></button><div id="geologyLegendBody" class="geology-legend-body" role="region" aria-label="지질시대 기호 설명" hidden><div class="era-legend">${Object.entries(eraLabels).map(([code,name])=>`<span><b>${code}</b> ${name}</span>`).join('')}</div><p class="legend-note">기호는 <b>지질시대+암상</b> 순서입니다. 예: <b>Jgr</b> = 쥐라기 화강암. 암상 기호 전체 설명은 지질도 정보 패널에서 확인할 수 있습니다.</p></div>`}
    function bindGeologyLegend(){const button=document.getElementById('geologyLegendToggle'),body=document.getElementById('geologyLegendBody');if(!button||!body)return;const toggle=()=>{const expanded=button.getAttribute('aria-expanded')==='true',next=!expanded;button.setAttribute('aria-expanded',String(next));body.hidden=!next;geologyLegendEl.classList.toggle('is-expanded',next);button.querySelector('.geology-legend-state').textContent=next?'접기 −':'펼치기 ＋'};button.onclick=toggle;button.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();toggle()}}}
    function geologyPanelLegendHtml(){return `<div class="eyebrow">암상(岩相) 기호 — 어떤 암석인가</div><p class="litho-lead">지질도의 기호는 <b>지질시대 + 암상</b>으로 조합됩니다. 예를 들어 <b>Kgr</b>은 백악기 화강암, <b>Jss</b>는 쥐라기 사암입니다. 아래에서 뒤쪽 소문자 기호로 암석 종류를 확인하세요.</p><div class="litho-legend">${lithoLegendHtml()}</div><p class="legend-note">기호 표기는 도폭·발행연도에 따라 조금씩 다를 수 있습니다. 특정 지점의 정확한 지층명은 <a href="https://mgeo.kigam.re.kr/" target="_blank" rel="noopener noreferrer">국토지질정보(KIGAM)</a>에서 확인하세요.</p>`}
    async function showTopo(){base('topo');const token=++requestSeq;panel.innerHTML=`<div class="eyebrow">지형 정보</div><h1>기본 지형도</h1><p>등고선과 음영기복을 통해 검색 위치의 지형적 맥락을 확인합니다.</p>${loading('유역(대권역·중권역) 조회 중...')}<div class="card">OpenTopoMap · SRTM 기반</div>`;watchBasinLines();const basinHtml=await basinInfoHtml();if(token!==requestSeq)return;panel.innerHTML=`<div class="eyebrow">지형 정보</div><h1>기본 지형도</h1><p>등고선과 음영기복을 통해 검색 위치의 지형적 맥락을 확인합니다.</p>${basinHtml}<div class="card">OpenTopoMap · SRTM 기반<br>파란 선=대권역 경계 · 초록 점선=중권역 경계</div><p class="source">유역 경계: VWorld 수자원관리도</p>`}
    // Status messages are shared by wells, groundwater and thematic maps.
    async function dataResponse(r){
      const d=await r.json().catch(()=>null);
      if(!r.ok){
        const code=r.headers.get('X-Data-Error');
        const messages={auth:'인증 오류 · 자료 제공기관의 API 키 또는 접근 권한을 확인해야 합니다.',configuration:'인증 설정 누락 · 관리자 설정이 필요합니다.',timeout:'응답 지연 · 자료 제공기관의 응답이 늦습니다. 잠시 후 다시 조회해 주세요.',tls:'보안 연결 오류 · 자료 제공기관과의 인증서 연결을 확인해야 합니다.',unavailable:'제공기관 연결 장애 · 잠시 후 다시 조회해 주세요.',invalid_response:'자료 형식 오류 · 제공기관 응답을 해석할 수 없습니다.'};
        throw new Error(messages[code]||(r.status===429?'조회 요청이 많습니다. 잠시 후 다시 시도해 주세요.':r.status>=500?'자료 조회 장애 · 잠시 후 다시 시도해 주세요.':typeof d?.detail==='string'?d.detail:'자료를 조회할 수 없습니다.'));
      }
      if(!d)throw new Error('자료 형식 오류 · 잠시 후 다시 조회해 주세요.');
      return d;
    }
    function dataTime(value){return value?new Date(value).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',hour12:false}):'확인 불가'}
    function groundwaterStatus(d){
      const latest=d.period?.end;
      if(d.interval==='daily'){
        const age=Date.now()-Date.parse(latest+'T00:00:00+09:00');
        const late=age>72*3600*1000;
        return `<div class="data-notice ${late?'warning':''}" role="status"><b>일별 수위 · ${late?'자료 갱신 지연':'최근 관측일 '+escapeHtml(latest)}</b><br>시간별 자료를 받을 수 없어 GIMS 공개 지도의 일별 자료를 표시합니다.${late?'<br>마지막 관측일 '+escapeHtml(latest):''}<br>자료 확인: ${escapeHtml(dataTime(d.fetched_at))} (한국시간)</div>`;
      }
      const observed=latest?Date.parse(latest.replace(' ','T')+':00+09:00'):NaN;
      const stale=Number.isFinite(observed)&&Date.now()-observed>24*3600*1000;
      return `<div class="data-notice ${stale?'warning':''}" role="status"><b>${stale?'최근 관측 지연 · 마지막 관측 후 24시간 이상 경과':'자료 수신 정상'}</b><br>마지막 관측: ${escapeHtml(latest||'없음')} (한국시간)<br>자료 확인: ${escapeHtml(dataTime(d.fetched_at))}${stale?'<br>관측소의 갱신 상태를 확인해 주세요.':''}</div>`;
    }
    const HYDRO_LAYER_DEFS=[{id:'hydrogeology',name:'수문지질단위',color:'#8a6b83',geom:'polygon',minZoom:10},{id:'lineament',name:'선형구조',color:'#c0392b',geom:'line',minZoom:12},{id:'flow_system',name:'지하수유동체계',color:'#1f78b4',geom:'polygon',minZoom:9},{id:'water_quality',name:'지하수수질(EC)',color:'#16a085',geom:'polygon',minZoom:9},{id:'vulnerability',name:'지하수오염취약성',color:'#e0724a',geom:'polygon',minZoom:9},{id:'depth',name:'지하수심도',color:'#8dbd42',geom:'polygon',minZoom:9}];
    let activeHydroLayers={},hydroWanted={},hydroMoveHandler=null,hydroDebounce=null,hydroStatus={};
    const hydroRequests={},hydroOpacity={};
    function hydroClass(props){return props.legend==null||String(props.legend).trim()===''?'미분류':String(props.legend).trim()}
    // Display palette, not an official GIMS colour specification. Never infer units from codes.
    const hydroCategoryPalette=['#7395b5','#c69e68','#8fa97c','#aa86a6','#6fa8a3','#bc8279','#9692bb','#b4ad73','#72929b','#b59178','#7d9b80','#b08298','#9ca1a5','#a49c84','#6386a5','#bd9b93'];
    const hydroGeologyColors={'1':'#d6bd7a','2':'#a7c0a1','3':'#9ab8a0','4':'#8b9e87','5':'#b6a075','6':'#c4a784','7':'#be8e8b','8':'#c79fa7','9':'#9b8b9e','10':'#81aeb6','11':'#a998b2','12':'#8f9eb4','13':'#8d9c8c','14':'#a5a395'};
    function hydroFlowGroup(info){return /함양/.test(info)?'recharge':/중간/.test(info)?'transition':/배출/.test(info)?'discharge':null}
    function hydroColor(def,code,info=''){
      if(def.id==='lineament')return '#71585c';
      if(code==='미분류')return '#a0aaa4';
      if(def.id==='hydrogeology'&&hydroGeologyColors[code])return hydroGeologyColors[code];
      if(def.id==='flow_system'){
        const group=hydroFlowGroup(info),ramp={recharge:['#b3d4d5','#6ba7b1','#397e91'],transition:['#d3d9b3','#a6b583','#738e5f'],discharge:['#e7c9ac','#cc9c79','#a96e50']}[group];
        if(ramp){const size=/소/.test(info)?0:/대/.test(info)?2:1;return ramp[size]}
      }
      // Unexplained ordinal-looking codes remain categorical, without risk or depth claims.
      if(def.id==='vulnerability')return ({A:'#738fa8',B:'#b29a73',C:'#85a291',D:'#ab8caa',E:'#b9857a'})[code]||'#939fa2';
      let hash=0;for(const c of code)hash=(hash*31+c.charCodeAt(0))>>>0;
      return hydroCategoryPalette[hash%hydroCategoryPalette.length];
    }
    function hydroStyle(def,feature){
      const props=feature.properties||{},opacity=1-(hydroOpacity[def.id]??45)/100,color=hydroColor(def,hydroClass(props),String(props.info||''));
      return {color:def.geom==='line'?color:'#53645e',weight:def.geom==='line'?1.6:.45,opacity:opacity===0?0:def.geom==='line'?opacity:Math.min(.4,opacity*.65),fillColor:color,fillOpacity:opacity};
    }
    function hydroLegendKey(def,props){
      const code=hydroClass(props),info=String(props.info||'');
      // A code may carry different descriptions in different survey regions.
      return JSON.stringify([code,info,hydroColor(def,code,info)]);
    }
    function hydroLegendList(def,items){
      return `<ul class="hydro-symbol-list">${items.map(item=>`<li><i class="hydro-symbol ${def.geom==='line'?'is-line':''}" style="--symbol-color:${hydroColor(def,item.code,item.info)}"></i><span><b>${escapeHtml(item.info&&!/^\d+(\.\d+)?$/.test(item.info)?item.info:item.code==='미분류'?(def.geom==='line'?'선형구조':'미분류'):`코드 ${item.code}`)}</b><small>${item.code==='미분류'?'원자료 분류 미제공':`원자료 코드 ${escapeHtml(item.code)}`}${item.info&&/^\d+(\.\d+)?$/.test(item.info)?` · 설명값 ${escapeHtml(item.info)}`:''}</small></span></li>`).join('')}</ul>`;
    }
    function hydroLegendNote(def){return def.id==='flow_system'?'함양·중간·배출은 원자료 설명 기준입니다. 설명에 대·중·소가 있을 때만 색 농도로 구분합니다.':def.id==='lineament'?'선의 위치를 표시합니다. 원자료에 구조 종류가 없으면 별도 의미를 부여하지 않습니다.':def.id==='hydrogeology'?'암석 분류를 구분하는 서비스 표시 색상입니다. 지역별 원자료 명칭을 함께 표시합니다.':'색은 원자료 코드를 구분합니다. 코드만으로 단위·수치 크기·위험도를 판단하지 마세요.'}
    function hydroLegendState(s){return !s||s.state==='loading'?'불러오는 중':s.state==='zoom'?`확대 필요 · ${s.minZoom}단계 이상`:s.state==='error'?'조회 실패 · 왼쪽 안내 확인':!s.count?'현재 범위 자료 없음':s.limited?`${s.count.toLocaleString()}건 · 일부 자료만 표시`:`${s.count.toLocaleString()}건 표시`}
    let hydroMapLegend=null,hydroLegendExpanded=!matchMedia('(max-width:800px)').matches;
    const hydroLegendSections={};
    function ensureHydroMapLegend(){
      if(hydroMapLegend)return;
      hydroMapLegend=document.createElement('section');hydroMapLegend.id='hydroMapLegend';hydroMapLegend.className='hydro-map-legend';hydroMapLegend.hidden=true;hydroMapLegend.setAttribute('aria-label','수문지질 지도 범례');
      hydroMapLegend.innerHTML='<button type="button" class="hydro-map-legend-toggle" aria-expanded="false" aria-controls="hydroMapLegendBody"><span>주제도 범례 <small id="hydroMapLegendCount"></small></span><span class="hydro-map-legend-action">펼치기 ＋</span></button><div id="hydroMapLegendBody" class="hydro-map-legend-body" hidden></div>';
      mapWrap.append(hydroMapLegend);L.DomEvent.disableClickPropagation(hydroMapLegend);L.DomEvent.disableScrollPropagation(hydroMapLegend);
      hydroMapLegend.addEventListener('keydown',e=>e.stopPropagation());
      hydroMapLegend.querySelector('.hydro-map-legend-toggle').onclick=()=>{hydroLegendExpanded=!hydroLegendExpanded;syncHydroLegendExpanded()};
      hydroMapLegend.addEventListener('toggle',e=>{if(e.target.matches('details[data-layer]'))hydroLegendSections[e.target.dataset.layer]=e.target.open},true);
      hydroMapLegend.addEventListener('click',e=>{const button=e.target.closest('[data-hydro-only]');if(!button)return;const id=button.dataset.hydroOnly;for(const def of HYDRO_LAYER_DEFS){if(def.id!==id){hydroWanted[def.id]=false;disableHydroLayer(def.id)}}document.querySelectorAll('.hydro-toggle').forEach(cb=>cb.checked=!!hydroWanted[cb.value]);syncHydroWatcher();renderHydroStatus()});
    }
    function syncHydroLegendExpanded(){
      if(!hydroMapLegend)return;
      hydroMapLegend.querySelector('.hydro-map-legend-toggle').setAttribute('aria-expanded',String(hydroLegendExpanded));
      hydroMapLegend.querySelector('.hydro-map-legend-action').textContent=hydroLegendExpanded?'접기 −':'펼치기 ＋';
      hydroMapLegend.querySelector('.hydro-map-legend-body').hidden=!hydroLegendExpanded;
      hydroMapLegend.classList.toggle('is-expanded',hydroLegendExpanded);
    }
    function renderHydroMapLegend(){
      const wanted=HYDRO_LAYER_DEFS.filter(def=>hydroWanted[def.id]);
      if(!wanted.length){if(hydroMapLegend)hydroMapLegend.hidden=true;return}
      ensureHydroMapLegend();hydroMapLegend.hidden=false;
      hydroMapLegend.querySelector('#hydroMapLegendCount').textContent=`${wanted.length}종`;
      const polygons=wanted.filter(def=>def.geom!=='line'&&hydroStatus[def.id]?.count>0&&(hydroOpacity[def.id]??45)<100);
      const content=hydroMapLegend.querySelector('#hydroMapLegendBody');
      const scroll=content.scrollTop;
      content.innerHTML=`<p class="hydro-legend-caption">현재 조회 범위 · 서비스 표시 색상</p>${polygons.length>1?'<p class="hydro-overlap-note">면 주제도가 겹쳐 색이 혼합됩니다. 아래 ‘한 종류만 보기’로 비교하세요.</p>':''}${wanted.map((def,i)=>{
        const s=hydroStatus[def.id],hidden=(hydroOpacity[def.id]??45)===100;
        return `<details class="hydro-map-legend-section" data-layer="${def.id}"${(hydroLegendSections[def.id]??i===0)?' open':''}><summary><span>${def.name}</span><small>${escapeHtml(hydroLegendState(s))}${hidden?' · 투명도 100% (숨김)':''}</small></summary>${s?.state==='ok'&&s.legend?.length?hydroLegendList(def,s.legend):''}<p class="hydro-legend-caption">${hydroLegendNote(def)}</p>${s?.limited?'<p class="hydro-overlap-note">표시 한도에 도달했습니다. 확대해 누락된 자료를 확인하세요.</p>':''}${wanted.length>1?`<button type="button" class="hydro-isolate" data-hydro-only="${def.id}" aria-label="${def.name} 한 종류만 보기">한 종류만 보기</button>`:''}</details>`;
      }).join('')}`;
      content.scrollTop=scroll;syncHydroLegendExpanded();
    }

    function renderHydroStatus(){
      renderHydroMapLegend();
      const box=document.getElementById('hydroStatus');if(!box)return;
      box.innerHTML=HYDRO_LAYER_DEFS.filter(l=>hydroWanted[l.id]).map(l=>{
        const s=hydroStatus[l.id];
        let message='자료를 불러오는 중…',warning=false;
        if(s?.state==='zoom'){message=`확대 필요 · 지도를 ${s.minZoom}단계 이상으로 확대하세요.`;warning=true}
        if(s?.state==='error'){message=s.message;warning=true}
        if(s?.state==='ok'){
          message=s.count?`자료 수신 정상 · ${s.count.toLocaleString()}건 표시`:'조회 성공 · 현재 지도 범위에 제공된 자료가 없습니다.';
          if(s.limited){message=`일부 자료만 표시 · ${s.count.toLocaleString()}건 (표시 한도 ${s.limit}건). 누락된 도형이 있으므로 지도를 확대하거나 범위를 좁혀 주세요.`;warning=true}
          if(s.count===0)message+=' 다른 지역으로 이동해 확인할 수 있습니다.';
        }
        const legend=s?.state==='ok'&&s.legend?.length?`<details class="hydro-legend"><summary>범례 · ${s.legend.length}개 분류</summary><p class="source">${hydroLegendNote(l)}</p>${hydroLegendList(l,s.legend)}</details>`:'';
        return `<section class="hydro-status-card"><b>${l.name}</b><p class="data-notice ${warning?'warning':''}" role="status">${escapeHtml(message)}</p>${s?.fetched_at?`<p class="source">자료 확인: ${escapeHtml(dataTime(s.fetched_at))} (한국시간) · 원자료 갱신일 미제공</p>`:''}${s?.state==='zoom'||s?.limited?`<button type="button" data-hydro-zoom="${l.id}" class="csv-btn">지도 확대</button>`:''}${s?.state==='error'?`<button type="button" data-hydro-retry="${l.id}" class="csv-btn">다시 조회</button>`:''}<label class="hydro-opacity" for="opacity-${l.id}">투명도 <output id="opacity-value-${l.id}">${hydroOpacity[l.id]??45}%</output><input id="opacity-${l.id}" aria-label="${l.name} 투명도" type="range" min="0" max="100" step="5" value="${hydroOpacity[l.id]??45}" data-hydro-opacity="${l.id}"></label>${legend}</section>`;
      }).join('');
    }
    function hydroPickerHtml(){return `<div class="metric-picker">${HYDRO_LAYER_DEFS.map(l=>`<label><input type="checkbox" class="hydro-toggle" value="${l.id}"${hydroWanted[l.id]?' checked':''}> ${l.name}</label>`).join('')}</div><p class="source">투명도 0%는 진하게, 100%는 숨김입니다. 지도 위 범례에서 색상을 확인하고, 도형을 눌러 원자료 설명을 볼 수 있습니다.</p><div id="hydroStatus"></div><p class="source">공간자료: 국가지하수정보센터(GIMS) 수문지질 주제도 WFS · 지도를 이동하면 화면 범위가 갱신됩니다 · 지역별 자료 제공 범위가 다릅니다.</p>`}
    function bindHydroPicker(){
      renderHydroStatus();
      document.querySelectorAll('.hydro-toggle').forEach(cb=>cb.onchange=()=>{const id=cb.value;hydroWanted[id]=cb.checked;if(cb.checked)enableHydroLayer(id);else disableHydroLayer(id);syncHydroWatcher();renderHydroStatus()});
      const box=document.getElementById('hydroStatus');
      box.onclick=e=>{const zoom=e.target.closest('[data-hydro-zoom]'),retry=e.target.closest('[data-hydro-retry]');if(zoom){const def=HYDRO_LAYER_DEFS.find(l=>l.id===zoom.dataset.hydroZoom);map.setZoom(Math.max(map.getZoom()+1,def.minZoom))}if(retry)enableHydroLayer(retry.dataset.hydroRetry)};
      box.oninput=e=>{const id=e.target.dataset.hydroOpacity;if(!id)return;hydroOpacity[id]=Number(e.target.value);document.getElementById(`opacity-value-${id}`).textContent=`${hydroOpacity[id]}%`;const def=HYDRO_LAYER_DEFS.find(l=>l.id===id);activeHydroLayers[id]?.setStyle(f=>hydroStyle(def,f));renderHydroMapLegend()};
    }
    function syncHydroWatcher(){const any=Object.values(hydroWanted).some(Boolean);if(any&&!hydroMoveHandler){hydroMoveHandler=()=>{Object.keys(hydroWanted).filter(id=>hydroWanted[id]).forEach(id=>{disableHydroLayer(id);hydroStatus[id]={state:'loading'}});renderHydroStatus();clearTimeout(hydroDebounce);hydroDebounce=setTimeout(refreshHydroLayers,500)};map.on('moveend',hydroMoveHandler)}else if(!any&&hydroMoveHandler){map.off('moveend',hydroMoveHandler);hydroMoveHandler=null}}
    function hydroPopup(def,props){const code=hydroClass(props),info=String(props.info??'');return `<div class="hydro-popup"><span class="hydro-popup-theme">${def.name}</span>${hydroLegendList(def,[{code,info}])}</div>`}
    async function fetchHydroLayer(def){
      disableHydroLayer(def.id);
      if(!hydroWanted[def.id])return;
      if(map.getZoom()<def.minZoom){hydroStatus[def.id]={state:'zoom',minZoom:def.minZoom};renderHydroStatus();return}
      const controller=new AbortController();hydroRequests[def.id]=controller;
      hydroStatus[def.id]={state:'loading'};renderHydroStatus();
      const current=()=>hydroWanted[def.id]&&hydroRequests[def.id]===controller;
      const b=map.getBounds();
      try{
        const r=await fetch(`/api/hydro-map/${def.id}?south=${b.getSouth()}&west=${b.getWest()}&north=${b.getNorth()}&east=${b.getEast()}`,{signal:controller.signal});
        const data=await dataResponse(r);if(!current())return;
        const classes=new Map();for(const f of data.features||[]){const p=f.properties||{},code=hydroClass(p),key=hydroLegendKey(def,p);if(!classes.has(key))classes.set(key,{code,info:String(p.info??'')})}
        const layer=L.geoJSON(data,{style:f=>hydroStyle(def,f),pointToLayer:(f,latlng)=>L.circleMarker(latlng,{radius:5,...hydroStyle(def,f)}),onEachFeature:(f,l)=>l.bindPopup(hydroPopup(def,f.properties||{}))}).addTo(map);
        activeHydroLayers[def.id]=layer;state.overlays.push(layer);
        hydroStatus[def.id]={state:'ok',count:(data.features||[]).length,limited:data.query_complete===false,limit:data.limit??800,fetched_at:data.fetched_at,legend:[...classes.values()].sort((a,b)=>a.code.localeCompare(b.code,'ko',{numeric:true}))};renderHydroStatus();
      }catch(e){if(current()&&e.name!=='AbortError'){hydroStatus[def.id]={state:'error',message:e.message||'연결 장애 · 인터넷 연결을 확인하고 다시 조회해 주세요.'};renderHydroStatus()}}
    }
    function enableHydroLayer(id){const def=HYDRO_LAYER_DEFS.find(l=>l.id===id);if(def)fetchHydroLayer(def)}
    function disableHydroLayer(id){hydroRequests[id]?.abort();delete hydroRequests[id];if(activeHydroLayers[id]){map.removeLayer(activeHydroLayers[id]);const idx=state.overlays.indexOf(activeHydroLayers[id]);if(idx>-1)state.overlays.splice(idx,1);delete activeHydroLayers[id]}if(!hydroWanted[id])delete hydroStatus[id]}
    function hideHydroLayers(){hydroWanted={};new Set([...Object.keys(activeHydroLayers),...Object.keys(hydroRequests)]).forEach(disableHydroLayer);hydroStatus={};if(hydroMapLegend)hydroMapLegend.hidden=true;if(hydroMoveHandler){map.off('moveend',hydroMoveHandler);hydroMoveHandler=null}if(hydroDebounce){clearTimeout(hydroDebounce);hydroDebounce=null}}
    function refreshHydroLayers(){Object.keys(hydroWanted).forEach(id=>{if(hydroWanted[id])enableHydroLayer(id)})}

    // 대체자료(GLiM)는 KIGAM 도폭 기호가 아니라 자체 Level-I 코드를 쓰므로 별도 범례가 필요하다.
    const glimLabels={su:['미고결 퇴적물','모래·자갈 등 굳지 않은 퇴적물'],ss:['규질쇄설성 퇴적암','사암·셰일 등 퇴적암'],sm:['혼합 퇴적암','여러 성분이 섞인 퇴적암'],sc:['탄산염 퇴적암','석회암·백운암'],py:['화성쇄설암','화산분출물이 굳은 암석'],va:['산성 화산암','유문암 계열'],vi:['중성 화산암','안산암 계열'],vb:['염기성 화산암','현무암 계열'],pa:['산성 심성암','화강암 계열'],pi:['중성 심성암','섬록암 계열'],pb:['염기성 심성암','반려암 계열'],mt:['변성암','편마암·편암 등'],wb:['수역','호수·저수지 등'],nd:['자료 없음','미분류 구역']};
    function glimLegendHtml(){return `<div class="eyebrow">GLiM 암석 분류 — 어떤 암석인가</div><p class="litho-lead">지도의 색은 아래 암석 대분류를 나타냅니다. 구역을 클릭하면 해당 코드가 표시됩니다.</p><div class="litho-legend"><div class="litho-group"><div class="litho-items" style="grid-template-columns:1fr">${Object.entries(glimLabels).map(([code,[name,hint]])=>`<span style="display:flex;align-items:center;gap:7px"><i style="width:12px;height:12px;border-radius:3px;flex:0 0 auto;background:${geologyColors[code]||'#9aa79f'}"></i><b>${code}</b> ${name} <em style="font-style:normal;color:#8b948e">· ${hint}</em></span>`).join('')}</div></div></div>`}
    function geologyName(properties){return properties.xx_Description||properties.Litho||properties.xx||'분류 정보 없음'}
    async function geologyFallback(kigamMessage,token){panel.innerHTML=`<div class="eyebrow">지질도 · 대체자료 전환</div><h1>주변 지질도</h1>${loading('공개 지질 폴리곤으로 자동 전환 중...')}`;const response=await fetch(`/api/geology-fallback?lat=${state.lat}&lon=${state.lon}`);if(token!==requestSeq)return;if(!response.ok){const detail=await response.json().catch(()=>({}));throw new Error(`${kigamMessage} / ${detail.detail||'대체 지질자료 조회 실패'}`)}const data=await response.json();if(token!==requestSeq)return;const counts={};data.features.forEach(f=>{const name=geologyName(f.properties||{});counts[name]=(counts[name]||0)+1});const layer=L.geoJSON(data,{style:f=>({color:'#fff',weight:1,fillColor:geologyColors[(f.properties.xx||'nd').toLowerCase()]||'#9aa79f',fillOpacity:.7}),onEachFeature:(f,l)=>l.bindPopup(`<b>${geologyName(f.properties||{})}</b><br>암상 코드: ${f.properties.Litho||f.properties.xx||'-'}`)}).addTo(map);state.overlays.push(layer);const classes=Object.entries(counts).sort((a,b)=>b[1]-a[1]).slice(0,6).map(([name,count])=>`${name} (${count})`).join('<br>');panel.innerHTML=`<div class="eyebrow">지질도 · 대체자료(GLiM)</div><h1>주변 지질도</h1><p>국토지질정보(KIGAM) 지질도를 지금은 불러올 수 없어 다른 공개 지질자료로 자동 전환했습니다. 지도의 색칠된 구역을 누르면 상세 정보를 볼 수 있습니다.</p><div class="metrics"><div class="metric"><span>표시 구역 수</span><b>${data.features.length}</b></div><div class="metric"><span>자료 종류</span><b>GLiM I</b></div></div><div class="card">${classes}</div><div class="status error">KIGAM 상태: ${kigamMessage}</div>${glimLegendHtml()}<p class="source">대체 자료: Global Lithological Map (GLiM), Level I · KIGAM 키가 정상 승인되면 1:50,000 WMS를 자동으로 우선 표시합니다.</p>`}
    async function geology(){base();const token=++requestSeq;panel.innerHTML=`<div class="eyebrow">1:5만 지질도</div><h1>1:50,000 지질도</h1>${loading('KIGAM 지질도 API 연결 중...')}`;try{const zoom=Math.max(5,Math.min(18,Math.round(map.getZoom()))),point=map.project([state.lat,state.lon],zoom).divideBy(256).floor(),probe=await fetch(`/api/geology-tile/${zoom}/${point.x}/${point.y}.png`);if(token!==requestSeq)return;if(!probe.ok){const detail=await probe.json().catch(()=>({}));throw new Error(detail.detail||'KIGAM 지질도 조회 실패')}const layer=L.tileLayer('/api/geology-tile/{z}/{x}/{y}.png',{minZoom:5,maxZoom:18,opacity:.76,tileSize:256,zIndex:OVERLAY_Z,attribution:'지질도 © KIGAM'}).addTo(map);state.overlays.push(layer);geologyLegendEl.classList.add('active');geologyLegendEl.innerHTML=geologyLegendHtml();bindGeologyLegend();panel.innerHTML=`<div class="eyebrow">1:5만 지질도</div><h1>1:50,000 지질도</h1><p>검색 위치를 중심으로 KIGAM 지질도 레이어를 표시했습니다. 지도를 이동하거나 확대하면 해당 범위의 지질도가 자동으로 갱신됩니다.</p><div class="card">공식 레이어: L_50K_Geology_Map<br>표시 투명도: 76%</div>${geologyPanelLegendHtml()}<p class="source">자료: 한국지질자원연구원 지오빅데이터 오픈플랫폼 WMS API · 인증키는 Vercel 서버에서만 사용</p>`}catch(e){if(token!==requestSeq)return;try{await geologyFallback(e.message,token)}catch(fallbackError){if(token!==requestSeq)return;panel.innerHTML=`<div class="eyebrow">지질도</div><h1>지질도</h1>${error(fallbackError.message)}<div class="card">지금은 지질도 자료를 불러올 수 없습니다. 잠시 후 다시 시도하거나 다른 탭을 이용해 주세요.</div>`}}}
    async function hydro(){base();panel.innerHTML=`<div class="eyebrow">GIMS 수문지질 주제도</div><h1>수문지질 주제도</h1><p>국가지하수정보센터(GIMS)가 제공하는 수문지질단위·선형구조·지하수유동체계·지하수수질(EC)·지하수오염취약성·지하수심도 6종 주제도입니다. 위 지질도(KIGAM 암상·지질구조)와는 별도의 지하수 특화 자료로, 보고 싶은 레이어를 선택하면 표시됩니다.</p>${hydroPickerHtml()}`;bindHydroPicker()}
    const categoryLabels={residential:'주거',commercial:'상업',retail:'소매',industrial:'공업',farmland:'농경지',forest:'산림',grassland:'초지',park:'공원',garden:'정원',water:'수역'};
    function legendHtml(){return `<div class="legend">${Object.keys(categoryLabels).map(k=>`<span><i style="background:${colors[k]}"></i>${categoryLabels[k]}</span>`).join('')}<span><i style="background:#d9dfdc"></i>기타</span></div>`}
    let landuseMoveHandler=null,landuseDebounce=null;
    function hideLanduseLegend(){landuseLegendEl.classList.remove('active');if(landuseMoveHandler){map.off('moveend',landuseMoveHandler);landuseMoveHandler=null}if(landuseDebounce){clearTimeout(landuseDebounce);landuseDebounce=null}}
    async function fetchLanduse(){const token=++requestSeq;clear();const heading='<div class="eyebrow">토지이용 현황</div><h1>OSM 토지이용</h1>';if(map.getZoom()<13){panel.innerHTML=heading+'<div class="card">지도를 더 확대하면 화면 범위의 토지이용 객체가 표시됩니다.</div>';return}panel.innerHTML=heading+loading('현재 화면 범위의 공간 객체를 불러오는 중...');try{const b=map.getBounds(),r=await fetch(`/api/landuse?south=${b.getSouth()}&west=${b.getWest()}&north=${b.getNorth()}&east=${b.getEast()}`,{signal:AbortSignal.timeout(55000)});if(token!==requestSeq)return;const data=await r.json().catch(()=>({}));if(token!==requestSeq)return;if(!r.ok)throw new Error(typeof data.detail==='string'?data.detail:'토지이용 자료를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.');if(!Array.isArray(data.features))throw new Error('토지이용 응답 형식을 확인할 수 없습니다.');const layer=L.geoJSON(data,{style:f=>({color:'#fff',weight:1,fillColor:colors[f.properties.category]||'#d9dfdc',fillOpacity:.8}),onEachFeature:(f,l)=>l.bindPopup(`<b>${escapeHtml(f.properties.category)}</b>${f.properties.name?'<br>'+escapeHtml(f.properties.name):''}`)}).addTo(map);state.overlays.push(layer);panel.innerHTML=heading+`<div class="metrics"><div class="metric"><span>표시 객체 수</span><b>${data.features.length}</b></div></div><p>${data.features.length?'현재 화면에 보이는 범위의 토지이용 객체입니다.':'현재 범위에서 등록된 토지이용 객체를 찾지 못했습니다. 실제 토지이용이 없다는 뜻은 아닙니다.'} 지도를 이동하거나 확대·축소하면 자동으로 갱신됩니다.</p><p class="source">${data.stale?'일시 장애로 저장된 자료를 표시합니다. ':''}${data.source==='OpenFreeMap'?'대체 지도 · <a href="https://openfreemap.org/">OpenFreeMap</a> · <a href="https://openmaptiles.org/">© OpenMapTiles</a> (일반화된 도형으로 분류·개수에 차이가 있습니다.)':'Overpass API'} · <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>${data.fetched_at?'<br>조회 시각 '+escapeHtml(new Date(data.fetched_at).toLocaleString('ko-KR')):''}</p>`}catch(e){if(token!==requestSeq)return;panel.innerHTML=heading+error(e.name==='TimeoutError'?'조회 시간이 초과되었습니다. 지도를 확대하거나 다시 시도해 주세요.':e.message)+'<button id="landuseRetry" type="button" style="min-height:44px;padding:10px 18px;margin-top:12px;border:0;border-radius:10px;background:#153e35;color:white;font:inherit;cursor:pointer">다시 조회</button><p class="source">조회 실패는 토지이용 정보가 없다는 뜻이 아닙니다.</p>';document.getElementById('landuseRetry').onclick=fetchLanduse}}
    async function landuse(){base();landuseLegendEl.classList.add('active');landuseLegendEl.innerHTML=legendHtml();landuseMoveHandler=()=>{clearTimeout(landuseDebounce);landuseDebounce=setTimeout(fetchLanduse,500)};map.on('moveend',landuseMoveHandler);await fetchLanduse()}
    function localDate(daysAgo=0){const d=new Date();d.setDate(d.getDate()-daysAgo);return d.toLocaleDateString('sv-SE')}
    function weatherControls(start,end){const today=localDate();return `<div class="weather-control"><label>시작일<input id="weatherStart" type="date" value="${start}" max="${today}"></label><label>종료일<input id="weatherEnd" type="date" value="${end}" max="${today}"></label><button id="loadWeather" type="button">기간 조회</button></div>`}
    function bindWeatherControls(){document.getElementById('loadWeather').onclick=()=>weather(document.getElementById('weatherStart').value,document.getElementById('weatherEnd').value)}
    const weatherMetrics=[{key:'temperature_avg',label:'평균기온',unit:'℃',color:'#8dbd42'},{key:'temperature_min',label:'최저기온',unit:'℃',color:'#5b8fd4'},{key:'temperature_max',label:'최고기온',unit:'℃',color:'#e0724a'},{key:'rainfall',label:'강수량',unit:'mm',color:'#1f78b4'},{key:'humidity_avg',label:'평균습도',unit:'%',color:'#8a6b83'},{key:'wind_speed_avg',label:'평균풍속',unit:'m/s',color:'#c3aa78'},{key:'cloud_amount_avg',label:'전운량',unit:'/10',color:'#758079'}];
    let selectedWeatherMetrics=['temperature_avg','rainfall'];
    function metricPickerHtml(){return `<div class="metric-picker">${weatherMetrics.map(m=>`<label><input type="checkbox" class="weather-metric-toggle" value="${m.key}"${selectedWeatherMetrics.includes(m.key)?' checked':''}> ${m.label}</label>`).join('')}</div>`}
    function bindMetricPicker(days){document.querySelectorAll('.weather-metric-toggle').forEach(cb=>cb.onchange=()=>{selectedWeatherMetrics=[...document.querySelectorAll('.weather-metric-toggle:checked')].map(x=>x.value);document.getElementById('weatherChart').innerHTML=weatherChartSvg(days)})}
    function chartGridlines(plotL,plotR,plotT,plotB){return [.25,.5,.75].map(f=>{const gy=(plotT+(plotB-plotT)*f).toFixed(1);return `<line x1="${plotL}" y1="${gy}" x2="${plotR}" y2="${gy}" stroke="#e3e7e1" stroke-width="1" stroke-dasharray="3 3"/>`}).join('')}
    function weatherChartSvg(days){const metrics=weatherMetrics.filter(m=>selectedWeatherMetrics.includes(m.key)),n=days.length;if(n<2)return '<div class="card">그래프를 그리기엔 자료가 부족합니다.</div>';if(!metrics.length)return '<div class="card">그래프로 볼 항목을 선택해 주세요.</div>';const w=660,h=200,plotL=8,plotR=592,plotT=10,plotB=174,x=i=>plotL+(plotR-plotL)*i/(n-1);let seriesHtml=chartGridlines(plotL,plotR,plotT,plotB);const legendParts=[];metrics.forEach(m=>{const vals=days.map(d=>d[m.key]),nums=vals.filter(v=>v!=null);if(!nums.length){legendParts.push(`<span><i style="background:${m.color}"></i>${m.label} (자료 없음)</span>`);return}const lo=Math.min(...nums),hi=Math.max(...nums),span=(hi-lo)||1,y=v=>plotT+(plotB-plotT)*(1-(v-lo)/span);const pts=vals.map((v,i)=>v==null?'':(i===0||vals[i-1]==null?'M':'L')+x(i).toFixed(1)+','+y(v).toFixed(1)).join(' ');const dots=vals.map((v,i)=>v==null?'':`<circle cx="${x(i).toFixed(1)}" cy="${y(v).toFixed(1)}" r="2.5" fill="${m.color}"><title>${days[i].date} · ${m.label} ${v}${m.unit}</title></circle>`).join('');let lastI=-1;for(let i=vals.length-1;i>=0;i--){if(vals[i]!=null){lastI=i;break}}const lastLabel=lastI===-1?'':`<text x="${(plotR+6).toFixed(1)}" y="${(y(vals[lastI])+3).toFixed(1)}" font-size="9" fill="${m.color}" font-weight="600">${vals[lastI]}${m.unit}</text>`;seriesHtml+=`<path d="${pts}" fill="none" stroke="${m.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>${dots}${lastLabel}`;legendParts.push(`<span><i style="background:${m.color}"></i>${m.label} (${lo}~${hi}${m.unit})</span>`)});const step=Math.max(1,Math.ceil(n/6)),labels=days.map((d,i)=>(i%step===0||i===n-1)?`<text x="${x(i).toFixed(1)}" y="${h-6}" font-size="8" fill="#636d67" text-anchor="middle">${d.date.slice(5).replace('-','/')}</text>`:'').join('');return `<svg class="weather-chart" viewBox="0 0 ${w} ${h}">${seriesHtml}${labels}</svg><div class="chart-legend">${legendParts.join('')}</div>`}
    function weatherTableHtml(days){const rows=[...days].reverse(),fmt=(x,digit=1)=>x==null?'-':Number(x).toFixed(digit);return `<div class="table-scroll"><table class="weather-table"><thead><tr><th>날짜</th><th>평균기온</th><th>최저기온</th><th>최고기온</th><th>강수량</th><th>평균습도</th><th>평균풍속</th><th>전운량</th><th>날씨</th></tr></thead><tbody>${rows.map(x=>`<tr><td>${x.date}</td><td>${fmt(x.temperature_avg)}</td><td>${fmt(x.temperature_min)}</td><td>${fmt(x.temperature_max)}</td><td>${fmt(x.rainfall)}</td><td>${fmt(x.humidity_avg)}</td><td>${fmt(x.wind_speed_avg)}</td><td>${fmt(x.cloud_amount_avg)}</td><td>${x.weather}</td></tr>`).join('')}</tbody></table></div>`}
    async function weather(start=localDate(6),end=localDate()){const token=++requestSeq;clear();base();panel.innerHTML=`<div class="eyebrow">기상청 관측자료</div><h1>기간별 기상자료</h1>${weatherControls(start,end)}${loading('선택 기간의 ASOS 관측자료를 불러오는 중...')}`;bindWeatherControls();try{const r=await fetch(`/api/weather?lat=${state.lat}&lon=${state.lon}&start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}`);if(token!==requestSeq)return;if(!r.ok){const detail=await r.json().catch(()=>({}));throw new Error(detail.detail||'기상청 자료 조회 실패')}const d=await r.json();if(token!==requestSeq)return;const s=d.station||{},c=d.current||{},days=d.daily||[];const layer=L.layerGroup().addTo(map);L.polyline([[state.lat,state.lon],[s.lat,s.lon]],{color:'#8dbd42',weight:2,dashArray:'5 6',opacity:.8}).addTo(layer);L.circleMarker([s.lat,s.lon],{radius:8,color:'#fff',weight:2,fillColor:'#16322b',fillOpacity:1}).bindPopup(`<b>기상청 ${s.name} 관측소 (${s.id})</b><br>검색 위치에서 ${s.distance} km`).addTo(layer);state.overlays.push(layer);map.fitBounds([[state.lat,state.lon],[s.lat,s.lon]],{padding:[45,45],maxZoom:12});const rainMissing=!days.length||days.some(x=>x.rainfall==null)||(d.expected_days!=null&&days.length!==d.expected_days),
      totalRain=rainMissing?null:days.reduce((sum,x)=>sum+x.rainfall,0),validTemps=days.filter(x=>x.temperature_avg!=null),meanTemp=validTemps.length?validTemps.reduce((sum,x)=>sum+x.temperature_avg,0)/validTemps.length:null,fmt=(x,digit=1)=>x==null?'-':Number(x).toFixed(digit);panel.innerHTML=`<div class="eyebrow">기상청 관측자료</div><h1>${s.name} 관측소</h1><p>${d.period.start} ~ ${d.period.end} · 지점 ${s.id} · 검색 위치에서 ${s.distance} km</p>${weatherControls(d.period.start,d.period.end)}<div class="metrics"><div class="metric"><span>관측일수</span><b>${days.length}일</b></div><div class="metric"><span>평균기온</span><b>${fmt(meanTemp)} ℃</b></div><div class="metric"><span>누적강수량</span><b>${rainMissing?'자료 누락':fmt(totalRain)+' mm'}</b></div><div class="metric"><span>최근기온</span><b>${fmt(c.temperature)} ℃</b></div></div>${rainMissing?'<p role="status">강수량이 누락된 날이 있어 기간 합계를 표시하지 않습니다.</p>':''}${metricPickerHtml()}<div id="weatherChart">${weatherChartSvg(days)}</div>${weatherTableHtml(days)}<button id="weatherCsv" class="csv-btn" type="button">CSV 다운로드</button><div class="card">날씨 문구는 ASOS 강수량과 평균 전운량으로 만든 관측 요약이며 예보가 아닙니다.</div><p class="source">기상청 API Hub 1.2 시간자료(기간 조회) · 최대 31일 · 표는 최신 날짜부터 표시</p>`;bindWeatherControls();bindMetricPicker(days);document.getElementById('weatherCsv').onclick=()=>downloadCsv(`weather_${s.id}_${d.period.start}_${d.period.end}.csv`,['날짜','평균기온','최저기온','최고기온','강수량','평균습도','평균풍속','전운량','날씨','강수량 상태','기온 관측 수'],days.map(x=>[x.date,x.temperature_avg,x.temperature_min,x.temperature_max,x.rainfall,x.humidity_avg,x.wind_speed_avg,x.cloud_amount_avg,x.weather,x.rainfall==null?'자료 누락':'집계',x.temperature_count]))}catch(e){if(token!==requestSeq)return;panel.innerHTML=`<div class="eyebrow">기상청 관측자료</div><h1>기간별 기상자료</h1>${weatherControls(start,end)}${error(e.message)}`;bindWeatherControls()}}
    function wellControls(radius){return `<div class="well-control"><label for="wellRadius">조회 반경</label><select id="wellRadius" aria-label="관정 조회 반경">${[0.2,0.5,1,2,5].map(x=>`<option value="${x}"${x===radius?' selected':''}>${x<1?x*1000+' m':x+' km'}</option>`).join('')}</select><button id="loadWells" type="button">관정 조회</button></div>`}
    function wellStatus(kind,title,message,action=''){return `<div class="well-status well-status-${kind}" role="${kind==='error'?'alert':'status'}" aria-live="${kind==='error'?'assertive':'polite'}"><strong>${kind==='loading'?'<span class="spinner" aria-hidden="true"></span>':''}${escapeHtml(title)}</strong><p>${escapeHtml(message)}</p>${action}</div>`}
    function bindWellStatus(radius){const retry=document.getElementById('retryWells'),expand=document.getElementById('expandWells');if(retry)retry.onclick=()=>wells(radius);if(expand)expand.onclick=()=>wells([0.2,0.5,1,2,5].find(x=>x>radius))}
    function bindWellControls(){document.getElementById('loadWells').onclick=()=>wells(Number(document.getElementById('wellRadius').value))}
    function wellValue(value,unit=''){return value==null||value===''?'-':`${escapeHtml(value)}${unit}`}
    const wellPhoto = document.getElementById('wellPhoto');
    const wellPhotoBack = document.getElementById('wellPhotoBack');
    const photoFrame = document.getElementById('wellPhotoFrame');
    const photoOnly = window.self !== window.top && new URLSearchParams(location.search).get('wellPhoto') === '1';
    if (photoOnly) document.body.classList.add('well-photo-only');

    function wellRoadviewButton(well) {
      const lat = Number(well.lat), lon = Number(well.lon);
      if (!well.lat || !well.lon || !Number.isFinite(lat) || !Number.isFinite(lon) ||
          Math.abs(lat) > 90 || Math.abs(lon) > 180) return '';
      return `<button type="button" class="well-photo-open" aria-haspopup="dialog"
        data-lat="${lat}" data-lon="${lon}" data-id="${escapeHtml(well.id)}"
        data-kind="${escapeHtml(well.kind)}" data-address="${escapeHtml(well.address || '')}">이 관정 거리뷰 보기</button>
        <button type="button" class="field-from-well" data-depth="${escapeHtml(well.depth??'')}">＋ 내 지점에 추가</button>`;
    }

    function showKakaoPhoto(target) {
      // Local previews use the existing viewer on the domain registered with Kakao.
      const preview = ['127.0.0.1','localhost'].includes(location.hostname);
      const url = new URL('/', preview ? 'https://gwcenter.vercel.app' : location.origin);
      url.search = new URLSearchParams({
        lat:target.lat, lon:target.lon, addr:target.address, view:'streetview', wellPhoto:'1'
      });
      url.hash = 'mapWrap';
      const frame = document.createElement('iframe');
      frame.title = '선택한 관정 주변 카카오 거리뷰';
      frame.src = url.href;
      frame.allowFullscreen = true;
      photoFrame.replaceChildren(frame);
    }

    let naverLoader;
    function loadNaverPanorama(clientId) {
      if (window.naver?.maps?.Panorama) return Promise.resolve();
      if (!naverLoader) {
        naverLoader = new Promise((resolve,reject) => {
          const script = document.createElement('script');
          script.src = 'https://oapi.map.naver.com/openapi/v3/maps.js?ncpKeyId=' +
            encodeURIComponent(clientId) + '&submodules=panorama';
          script.onload = () => window.naver?.maps?.Panorama ? resolve() : reject();
          script.onerror = reject;
          document.head.append(script);
        }).catch(error => { naverLoader = null; throw error; });
      }
      return naverLoader;
    }

    let releasePanorama;
    async function showNaverPhoto(target,clientId) {
      const canvas = document.createElement('div');
      canvas.style.height = '100%';
      photoFrame.replaceChildren(canvas);
      let viewer, listener, resize;
      const fallback = () => {
        if (!canvas.isConnected) return;
        releasePanorama();
        showKakaoPhoto(target);
      };
      const timeout = setTimeout(fallback, 10000);
      releasePanorama = () => {
        clearTimeout(timeout);
        resize?.disconnect();
        if (listener) naver.maps.Event.removeListener(listener);
        viewer?.setVisible(false);
        canvas.remove();
        releasePanorama = null;
      };
      try {
        await loadNaverPanorama(clientId);
        if (!canvas.isConnected) return;
        const maps = naver.maps;
        viewer = new maps.Panorama(canvas, {
          position:new maps.LatLng(Number(target.lat),Number(target.lon)),
          zoomControl:true, flightSpot:false
        });
        listener = maps.Event.addListener(viewer,'pano_changed',() => {
          const photo = viewer.getLocation()?.coord;
          if (!canvas.isConnected || !photo) return;
          const point = {lat:photo.lat(),lon:photo.lng()};
          if (distanceMeters(point,target) > 250) return fallback();
          clearTimeout(timeout);
          maps.Event.removeListener(listener);
          listener = null;
          viewer.setPov({pan:bearingToWell(point,target),tilt:0,fov:100});
        });
        resize = new ResizeObserver(() => {
          if (canvas.isConnected) viewer.setSize(new maps.Size(canvas.clientWidth,canvas.clientHeight));
        });
        resize.observe(canvas);
      } catch { fallback(); }
    }

    function showWellPhoto(target) {
      document.getElementById('wellPhotoTitle').textContent = target.kind + ' ' + target.id;
      document.getElementById('wellPhotoAddress').textContent = target.address;
      wellPhoto.showModal();
      wellPhotoBack.focus({preventScroll:true});
      const clientId = document.querySelector('meta[name="naver-maps-client-id"]').content.trim();
      if (clientId) showNaverPhoto(target,clientId);
      else showKakaoPhoto(target);
    }

    function closeWellPhoto() {
      releasePanorama?.();
      photoFrame.replaceChildren();
      wellPhoto.close();
    }

    function returnToWell() {
      if (history.state?.wellPhoto) history.back();
      else closeWellPhoto();
    }
    wellPhotoBack.onclick = returnToWell;
    wellPhoto.oncancel = event => {
      event.preventDefault();
      returnToWell();
    };
    function handleWellPhoto(event) {
      const button = event.target.closest('.well-photo-open');
      if (!button || wellPhoto.open) return;
      const target = {...button.dataset};
      history.pushState({wellPhoto:target}, '', location.href);
      showWellPhoto(target);
    }
    panel.addEventListener('click', handleWellPhoto);
    mapWrap.addEventListener('click', handleWellPhoto, true);
    function saveWellLocation(event) {
      const b=event.target.closest('.field-from-well');
      if(!b)return;
      const {lat,lon,address,kind,id}=b.previousElementSibling.dataset;
      fieldEditing=null;
      fieldSourceWell={lat:Number(lat),lon:Number(lon),address,kind,id,depth:b.dataset.depth};
      map.closePopup();
      Object.assign(state,{lat:Number(lat),lon:Number(lon),address:address||kind+' '+id,isDefault:false});
      pin.setLatLng([state.lat,state.lon]).bindPopup(escapeHtml(state.address));
      document.getElementById('address').value=state.address;
      document.getElementById('coord').textContent=coordText(state.lat,state.lon);
      map.setView([state.lat,state.lon],Math.max(map.getZoom(),16));
      activate('fieldwork');
      if(narrowLayout()&&!window.gwMobile?.active)panel.scrollIntoView({block:'start'});
    }
    panel.addEventListener('click',saveWellLocation);
    mapWrap.addEventListener('click',saveWellLocation,true);
    map.on('click',event=>{
      if(state.view==='fieldwork'){pickFieldPoint(event.latlng);window.gwMobile?.fieldPoint()}
    });

    function bearingToWell(point,selected) {
      const east = (selected.lon-point.lon) * Math.cos(selected.lat*Math.PI/180);
      const north = selected.lat-point.lat;
      return (Math.atan2(east,north)*180/Math.PI+360)%360;
    }
    function faceWell(viewer, selected) {
      const point = viewer.getPosition();
      if (!point) return;
      const camera = {lat:point.getLat(),lon:point.getLng()};
      const distance = distanceMeters(camera,selected);
      const pan = distance < 0.1 ? viewer.getViewpoint().pan : bearingToWell(camera,selected);
      // Kakao projects altitude 0 relative to an assumed 1.7 m camera height.
      const tilt = -Math.min(80, Math.atan2(1.7,distance) * 180/Math.PI);
      viewer.setViewpoint({pan,tilt,zoom:0});
    }

    function attachWellMarker(viewer, selected, position) {
      const pin = document.createElement('div');
      pin.className = 'well-ground-pin';
      pin.innerHTML = '<span>관정 추정 위치 <b></b></span>';
      const label = pin.querySelector('b');
      const update = () => {
        const point = viewer.getPosition();
        if (!point) return;
        const camera = {lat:point.getLat(),lon:point.getLng()};
        const distance = distanceMeters(camera,selected);
        label.textContent = distance < 1 ? '1 m 미만' : Math.round(distance) + ' m';
        map.fitBounds([[selected.lat,selected.lon],[camera.lat,camera.lon]],
          {padding:[24,24],maxZoom:17,animate:false});
      };
      update();
      // A LatLng is anchored to the well. A Viewpoint would follow a camera angle.
      const overlay = new kakao.maps.CustomOverlay({
        position, content:pin, xAnchor:0.5, yAnchor:1, zIndex:20, clickable:false
      });
      overlay.setAltitude(0);
      overlay.setRange(10000);
      overlay.setMap(viewer);
      kakao.maps.event.addListener(viewer,'position_changed',update);
      const refocus = document.createElement('button');
      refocus.type = 'button';
      refocus.className = 'well-refocus';
      refocus.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2"/><path d="M12 0v5m0 14v5M0 12h5m14 0h5"/></svg>관정 다시 보기';
      refocus.onclick = () => faceWell(viewer,selected);
      mapWrap.append(refocus);
      return () => {
        refocus.remove();
        kakao.maps.event.removeListener(viewer,'position_changed',update);
        overlay.setMap(null);
      };
    }

    function showWellPopup(marker) {
      const zoom = Math.max(map.getZoom(), 16);
      const size = map.getSize();
      const offset = Math.min(size.y * 0.35, Math.max(0, 400 - size.y / 2));
      const center = map.project(marker.getLatLng(), zoom).subtract([0, offset]);
      map.setView(map.unproject(center, zoom), zoom, {animate:false});
      marker.openPopup();
      if (narrowLayout()&&!window.gwMobile?.active) mapWrap.scrollIntoView({behavior:'smooth',block:'start'});
    }

    function wellCard(x,i){return `<div class="well${Number.isInteger(i)?' well-select':''}"${Number.isInteger(i)?` role="button" tabindex="0" data-well-index="${i}" aria-pressed="false" aria-label="${escapeHtml(x.kind)} ${escapeHtml(x.id)} 지도와 상세 정보 보기"`:""}><div class="well-title"><b>${escapeHtml(x.kind)}</b><span>· ${escapeHtml(x.id)}</span><em>${x.distance} km</em></div><div class="well-address">${escapeHtml(x.address)}</div><div class="well-meta"><span><small>관정 심도</small><strong>${wellValue(x.depth,' m')}</strong></span><span><small>용도</small><strong>${wellValue(x.use)}</strong></span><span><small>굴착구경</small><strong>${wellValue(x.drilling_diameter,' mm')}</strong></span><span><small>파이프구경</small><strong>${wellValue(x.pipe_diameter,' mm')}</strong></span><span><small>펌프 동력</small><strong>${wellValue(x.pump_hp,' HP')}</strong></span><span><small>양수능력</small><strong>${wellValue(x.yield_capacity,' ㎥/일')}</strong></span><span><small>연간 이용량</small><strong>${wellValue(x.annual_use,' ㎥/년')}</strong></span><span><small>자료 연도</small><strong>${wellValue(x.record_year)}</strong></span></div></div>`}
    function wellPopup(x){return `<b>${escapeHtml(x.kind)} · ${escapeHtml(x.id)}</b><br>${escapeHtml(x.address)}<br>거리 ${x.distance} km · 심도 ${wellValue(x.depth,' m')}<br>용도 ${wellValue(x.use)} · 양수능력 ${wellValue(x.yield_capacity,' ㎥/일')}`}
    function wellYearNote(items){const years=[...new Set(items.map(x=>String(x.record_year??'').trim()).filter(x=>/^\d{4}$/.test(x)))].sort();return years.length?'표시 자료 연도: '+years.join(', ')+'년 · 정확한 조사·갱신일은 미제공':'표시 자료 연도: 확인 불가 · 정확한 조사·갱신일은 미제공'}
    async function wells(radius=state.wellRadius){
      radius=normalizeWellRadius(radius);
      if(radius!==state.wellRadius){
        state.wellRadius=radius;
        linkedWell=null;
        syncUrl('replace');
      }
      const token=++requestSeq;clear();base();const radiusLabel=radius<1?radius*1000+' m':radius+' km',largeQuery=radius>=5;panel.innerHTML=`<div class="eyebrow">주변 관정(우물) 정보</div><h1>주변 관정정보</h1>${wellControls(radius)}${wellStatus('loading','조회 중',`반경 ${radiusLabel} 안의 관정 자료를 불러오고 있습니다.${largeQuery?' 넓은 반경은 시간이 더 걸릴 수 있습니다.':' 잠시만 기다려 주세요.'}`)}`;bindWellControls();document.getElementById('loadWells').disabled=true;document.getElementById('loadWells').textContent='조회 중…';try{const r=await fetch(`/api/wells?lat=${state.lat}&lon=${state.lon}&radius=${radius}`,{signal:AbortSignal.timeout(60000)});if(token!==requestSeq)return;const d=await dataResponse(r);if(token!==requestSeq)return;const group=L.layerGroup().addTo(map);const range=L.circle([state.lat,state.lon],{radius:radius*1000,color:'#527d22',weight:2,dashArray:'6 6',fillColor:'#8dbd42',fillOpacity:.07}).addTo(group),markerCount=Math.min(d.items.length,1000),detailCount=d.returned_count??d.items.length,itemsComplete=d.items_complete!==false;const wellMarkers=[];let selectedIndex=-1;
function selectWell(i,fromList=false){const x=d.items[i],marker=wellMarkers[i];if(!x||!marker)return;
linkedWell={id:String(x.id),kind:x.kind,lat:x.lat,lon:x.lon};
if(!restoringWell)syncUrl('replace');
if(selectedIndex>=0)highlightWellMarker(wellMarkers[selectedIndex],false);selectedIndex=i;highlightWellMarker(marker,true);panel.querySelectorAll('[data-well-index]').forEach(card=>{const selected=Number(card.dataset.wellIndex)===i;card.classList.toggle('is-selected',selected);card.setAttribute('aria-pressed',String(selected))});const detail=document.getElementById('selectedWell');detail.hidden=false;detail.innerHTML='<h2>선택한 관정 상세 정보</h2>'+wellCard(x)+wellRoadviewButton(x)+
  '<p class="well-roadview-note">마커는 등록 좌표로 추정한 위치입니다. 지형에 따라 실제 위치와 차이가 나거나 시설이 가려질 수 있습니다.</p>';if(fromList) showWellPopup(marker);}
d.items.slice(0,markerCount).forEach((x,i)=>{const marker=L.circleMarker([x.lat,x.lon],{...wellMarkerStyle(),className:'well-map-marker',bubblingMouseEvents:false,fillColor:x.kind==='허가공'?'#4b7c9b':'#7b9657',fillOpacity:1}).bindPopup(() => '<div class="well-popup">'+wellCard(x)+'<button class="show-well" type="button">상세 보기</button>'+wellRoadviewButton(x)+'</div>',{
  maxWidth:320, maxHeight:360, autoPanPaddingTopLeft:window.gwMobile?.active?[8,8]:[8,60]
}).addTo(group);marker.on('click',()=>selectWell(i));wellMarkers.push(marker)});state.overlays.push(group);map.fitBounds(range.getBounds(),{padding:[20,20],animate:false});const limitNotice=d.count>markerCount||!itemsComplete?`<div class="card">전체 ${d.count}건을 확인했습니다. 지도에는 가까운 ${markerCount}건${itemsComplete?'':`, 상세자료와 CSV에는 가까운 ${detailCount}건`}을 표시합니다.</div>`:'',dedupNotice=d.duplicates_removed?` · 중복 ${d.duplicates_removed}건 제거`:'';panel.innerHTML=`<div class="eyebrow">주변 관정(우물) 정보</div><h1>주변 관정정보</h1>${wellControls(radius)}${wellMarkerKey()}<div class="metrics"><div class="metric"><span>전체 관정</span><b>${d.count}</b></div><div class="metric"><span>조회 반경</span><b>${radiusLabel}</b></div><div class="metric"><span>지도 표시</span><b>${markerCount}</b></div><div class="metric"><span>조회 페이지</span><b>${d.pages_fetched??1}</b></div></div>${limitNotice}${d.count?wellStatus('success','조회 완료',`반경 ${radiusLabel}에서 관정 ${d.count}건을 찾았습니다.`):wellStatus('empty','주변 관정 없음',`조회는 정상적으로 완료됐지만 반경 ${radiusLabel} 안에 등록된 관정 자료가 없습니다. ${radius<5?'반경을 넓혀 다시 조회해 보세요.':'다른 위치를 선택해 조회해 보세요.'}`,radius<5?'<button id="expandWells" type="button">반경 넓혀 조회</button>':'')}<section id="selectedWell" class="selected-well" aria-live="polite" hidden></section>${d.items.length?'<p>관정을 누르면 지도 위치와 상세 정보를 함께 볼 수 있습니다.</p>':''}${d.items.slice(0,30).map(wellCard).join('')}<button id="wellsCsv" class="csv-btn" type="button">CSV 다운로드 (${itemsComplete?`전체 ${detailCount}건`:`가까운 ${detailCount}건`})</button><p class="source">자료: 국가지하수정보센터 GIMS 공개 WFS · ${wellYearNote(d.items)} · 전체 페이지 확인 완료${dedupNotice} · 목록은 가까운 순 최대 30건 표시</p>`;bindWellControls();bindWellStatus(radius);document.getElementById('wellsCsv').hidden=!d.items.length;panel.querySelectorAll('[data-well-index]').forEach(card=>{card.onclick=()=>selectWell(Number(card.dataset.wellIndex),true);card.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();selectWell(Number(card.dataset.wellIndex),true)}}});restoreLinkedWell(d.items.slice(0,markerCount),selectWell);document.getElementById('wellsCsv').onclick=()=>downloadCsv(`wells_${radius}km.csv`,['종류','ID','거리(km)','주소','용도','관정심도(m)','굴착구경(mm)','파이프구경(mm)','펌프동력(HP)','계획양수량','양수능력(㎥/일)','연간이용량(㎥/년)','자료연도','위도','경도'],d.items.map(x=>[x.kind,x.id,x.distance,x.address,x.use,x.depth,x.drilling_diameter,x.pipe_diameter,x.pump_hp,x.planned_yield,x.yield_capacity,x.annual_use,x.record_year,x.lat,x.lon]))}catch(e){if(token!==requestSeq)return;panel.innerHTML=`<div class="eyebrow">주변 관정(우물) 정보</div><h1>주변 관정정보</h1>${wellControls(radius)}${wellStatus('error','조회 실패',e.name==='TimeoutError'?'응답이 오래 걸려 조회를 중단했습니다. 잠시 후 다시 시도하거나 반경을 줄여 주세요.':'관정 자료를 가져오지 못했습니다. 주변 관정이 없다는 뜻은 아닙니다. 연결 상태를 확인하고 다시 시도해 주세요.','<button id="retryWells" type="button">다시 조회</button>')}`;bindWellControls();bindWellStatus(radius)}}
    const gwChartColor='#1f78b4';
    async function groundwater(){
      base();
      const token=++requestSeq;
      panel.innerHTML=`<div class="eyebrow">GIMS 국가지하수관측망</div><h1>주변 지하수위 관측정</h1><p>${escapeHtml(state.address)}</p>${loading('가까운 국가지하수관측망 관측정을 찾는 중...')}`;
      try{
        const r=await fetch(`/api/groundwater-stations?lat=${state.lat}&lon=${state.lon}`);
        if(token!==requestSeq)return;
        const d=await dataResponse(r);
        if(token!==requestSeq)return;
        if(!d.items.length)throw new Error('주변에서 국가지하수관측망 관측정을 찾지 못했습니다.');
        const group=L.layerGroup().addTo(map);
        const markers=d.items.map(s=>L.circleMarker([s.lat,s.lon],{radius:5,color:'#fff',weight:2,fillColor:'#8dbd42',fillOpacity:.95})
          .bindPopup(`<b>${escapeHtml(s.name)}</b><br>관측소 ${escapeHtml(s.gennum)} · ${escapeHtml(s.distance)} km`).addTo(group));
        state.overlays.push(group);
        const bounds=L.latLngBounds(d.items.slice(0,5).map(s=>[s.lat,s.lon]).concat([[state.lat,state.lon]]));
        map.fitBounds(bounds,{padding:[45,45],maxZoom:12});
        const stations=d.items.slice(0,10);
        panel.innerHTML=`<div class="eyebrow">GIMS 국가지하수관측망</div><h1 id="gwTitle"></h1><p id="gwMeta"></p><div class="well-control"><label for="gwStation">관측정 선택</label><select id="gwStation">${stations.map(s=>`<option value="${escapeHtml(s.gennum)}">${escapeHtml(s.name)} (${escapeHtml(s.distance)} km)</option>`).join('')}</select><button id="loadGw" type="button">수위 조회</button></div><div id="gwPanel" aria-live="polite"></div><p class="source">관측정 위치: GIMS 국가지하수관측망(WT_DREAM_NATIONAL) WFS · 수위자료: GIMS 측정자료조회서비스 또는 공개 지도</p>`;
        const selector=document.getElementById('gwStation');
        const selectStation=(focusMap=true)=>{
          const station=stations.find(s=>String(s.gennum)===selector.value);
          if(!station)return;
          document.getElementById('gwTitle').textContent=`${station.name} 관측정`;
          document.getElementById('gwMeta').textContent=`관측소 ${station.gennum} · 검색 위치에서 ${station.distance} km · 심도 ${station.depth??'-'} m`;
          markers.forEach((marker,i)=>{
            const selected=d.items[i]===station;
            marker.setStyle({fillColor:selected?gwChartColor:'#8dbd42'});
            marker.setRadius(selected?7:5);
            if(selected)marker.bringToFront();
          });
          if(focusMap)map.fitBounds(L.latLngBounds([[state.lat,state.lon],[station.lat,station.lon]]),{padding:[45,45],maxZoom:12});
          // Clear the previous series immediately; requestSeq rejects late responses.
          return loadGroundwaterLevel(station.gennum);
        };
        selector.onchange=()=>selectStation();
        document.getElementById('loadGw').onclick=()=>selectStation();
        await selectStation(false);
      }catch(e){
        if(token!==requestSeq)return;
        panel.innerHTML=`<div class="eyebrow">GIMS 국가지하수관측망</div><h1>주변 지하수위 관측정</h1>${error(e.message)}`;
      }
    }
    function groundwaterChartSvg(series){const n=series.length;if(n<2)return '<div class="card">그래프를 그리기엔 자료가 부족합니다.</div>';const vals=series.map(s=>s.level_elev),nums=vals.filter(v=>v!=null);if(!nums.length)return '<div class="card">수위표고 자료가 없습니다.</div>';const w=660,h=200,plotL=8,plotR=592,plotT=10,plotB=174,x=i=>plotL+(plotR-plotL)*i/(n-1);const lo=Math.min(...nums),hi=Math.max(...nums),span=(hi-lo)||1,y=v=>plotT+(plotB-plotT)*(1-(v-lo)/span);const pts=vals.map((v,i)=>v==null?null:`${x(i).toFixed(1)},${y(v).toFixed(1)}`).filter(Boolean).join(' ');const dots=vals.map((v,i)=>v==null?'':`<circle cx="${x(i).toFixed(1)}" cy="${y(v).toFixed(1)}" r="2.5" fill="${gwChartColor}"><title>${series[i].date} · ${v} m</title></circle>`).join('');let lastI=-1;for(let i=vals.length-1;i>=0;i--){if(vals[i]!=null){lastI=i;break}}const lastLabel=lastI===-1?'':`<text x="${(plotR+6).toFixed(1)}" y="${(y(vals[lastI])+3).toFixed(1)}" font-size="9" fill="${gwChartColor}" font-weight="600">${vals[lastI]} m</text>`;const step=Math.max(1,Math.ceil(n/6)),labels=series.map((d,i)=>(i%step===0||i===n-1)?`<text x="${x(i).toFixed(1)}" y="${h-6}" font-size="8" fill="#636d67" text-anchor="middle">${d.date.slice(5).replace('-','/')}</text>`:'').join('');return `<svg class="weather-chart" viewBox="0 0 ${w} ${h}">${chartGridlines(plotL,plotR,plotT,plotB)}<polyline points="${pts}" fill="none" stroke="${gwChartColor}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>${dots}${lastLabel}${labels}</svg>`}
    async function loadGroundwaterLevel(gennum){const token=++requestSeq;const box=document.getElementById('gwPanel');if(!box)return;box.innerHTML=loading('수위 시계열을 불러오는 중...');try{const r=await fetch(`/api/groundwater-level?gennum=${gennum}`);if(token!==requestSeq)return;const d=await dataResponse(r);if(token!==requestSeq)return;if(!d.series.length){box.innerHTML=`<div class="data-notice warning" role="status"><b>조회 성공 · 최근 관측자료 없음</b><br>${d.interval==='daily'?'시간별 자료를 받을 수 없고 최근 일별 기록도 없습니다.':'관측소에서 최근 자료를 제공하지 않았습니다.'} 다른 관측소를 선택하거나 잠시 후 다시 조회해 주세요.<br>자료 확인: ${escapeHtml(dataTime(d.fetched_at))} (한국시간)</div>`;return}const values=d.series.map(x=>x.level_elev).filter(v=>v!=null);const lo=values.length?Math.min(...values):null,hi=values.length?Math.max(...values):null;const fileSafe=s=>String(s).replace(/[^0-9A-Za-z-]+/g,'-');const daily=d.interval==='daily',timeLabel=daily?'관측일':'관측 시각';box.innerHTML=`${groundwaterStatus(d)}${daily?'':'<div class="card">현재 연결된 서비스는 과거 기간 조회를 지원하지 않아, 가장 최근 실시간 관측값만 표시됩니다.</div>'}<div class="metrics"><div class="metric"><span>${timeLabel}</span><b>${d.period.start} ~ ${d.period.end}</b></div><div class="metric"><span>수위표고</span><b>${lo!=null?lo.toFixed(2)+' ~ '+hi.toFixed(2)+' m':'-'}</b></div></div>${groundwaterChartSvg(d.series)}<div class="table-scroll"><table class="weather-table"><thead><tr><th>${timeLabel}</th><th>수위표고(m)</th><th>수온(℃)</th><th>EC(전기전도도)</th></tr></thead><tbody>${[...d.series].reverse().map(x=>`<tr><td>${x.date}</td><td>${x.level_elev??'-'}</td><td>${x.water_temp??'-'}</td><td>${x.ec??'-'}</td></tr>`).join('')}</tbody></table></div><button id="gwCsv" class="csv-btn" type="button">CSV 다운로드</button>`;document.getElementById('gwCsv').onclick=()=>downloadCsv(`groundwater_${daily?'daily_':''}${gennum}_${fileSafe(d.period.start)}_${fileSafe(d.period.end)}.csv`,[timeLabel,'수위표고(m)','수온(℃)','EC(전기전도도)'],d.series.map(x=>[x.date,x.level_elev,x.water_temp,x.ec]))}catch(e){if(token!==requestSeq)return;box.innerHTML=error(e instanceof TypeError?'연결 장애 · 인터넷 연결을 확인하고 수위 조회를 다시 눌러 주세요.':e.message)}}
    const SIDE_KEY='aqua_side_layout',SIDE_MIN=260,SIDE_MAX=680,SIDE_DEFAULT=360,SIDE_STEP=24;
    const mainEl=document.querySelector('main'),resizerEl=document.getElementById('resizer'),sideToggleEl=document.getElementById('sideToggle');
    let sideWidth=SIDE_DEFAULT,sideCollapsed=false,sideDragging=false,invalidateFrame=null;
    function narrowLayout(){return window.matchMedia('(max-width:800px)').matches}
    // Leaflet caches the map container size, so every width change needs invalidateSize() or the
    // tiles stay laid out for the old width. rAF-throttled so dragging stays smooth.
    function scheduleMapResize(){if(invalidateFrame)return;invalidateFrame=requestAnimationFrame(()=>{invalidateFrame=null;map.invalidateSize({animate:false})})}
    function applySideWidth(px){sideWidth=Math.round(Math.min(SIDE_MAX,Math.max(SIDE_MIN,px)));document.documentElement.style.setProperty('--side-w',sideWidth+'px');resizerEl.setAttribute('aria-valuenow',String(sideWidth))}
    function saveSideLayout(){try{localStorage.setItem(SIDE_KEY,JSON.stringify({w:sideWidth,collapsed:sideCollapsed}))}catch(e){}}
    function setSideCollapsed(on,persist=true){sideCollapsed=on;mainEl.classList.toggle('side-collapsed',on);sideToggleEl.textContent=on?'›':'‹';sideToggleEl.title=on?'사이드바 펼치기':'사이드바 접기';sideToggleEl.setAttribute('aria-expanded',String(!on));resizerEl.style.cursor=on?'default':'';if(persist)saveSideLayout();scheduleMapResize()}
    sideToggleEl.onclick=e=>{e.stopPropagation();setSideCollapsed(!sideCollapsed)};
    resizerEl.addEventListener('pointerdown',e=>{if(e.target!==resizerEl||narrowLayout()||sideCollapsed)return;sideDragging=true;resizerEl.setPointerCapture(e.pointerId);document.body.classList.add('resizing');e.preventDefault()});
    resizerEl.addEventListener('pointermove',e=>{if(!sideDragging)return;applySideWidth(e.clientX-mainEl.getBoundingClientRect().left);scheduleMapResize()});
    function endSideDrag(e){if(!sideDragging)return;sideDragging=false;try{resizerEl.releasePointerCapture(e.pointerId)}catch(err){}document.body.classList.remove('resizing');saveSideLayout();scheduleMapResize()}
    resizerEl.addEventListener('pointerup',endSideDrag);resizerEl.addEventListener('pointercancel',endSideDrag);
    resizerEl.addEventListener('dblclick',()=>{if(narrowLayout())return;applySideWidth(SIDE_DEFAULT);saveSideLayout();scheduleMapResize()});
    resizerEl.addEventListener('keydown',e=>{if(narrowLayout())return;if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();if(sideCollapsed)setSideCollapsed(false,false);applySideWidth(sideWidth+(e.key==='ArrowRight'?SIDE_STEP:-SIDE_STEP));saveSideLayout();scheduleMapResize()}else if(e.key==='Enter'||e.key===' '){e.preventDefault();setSideCollapsed(!sideCollapsed)}});
    (function initSideLayout(){let saved=null;try{saved=JSON.parse(localStorage.getItem(SIDE_KEY))}catch(e){}applySideWidth(saved&&Number.isFinite(saved.w)?saved.w:SIDE_DEFAULT);setSideCollapsed(!!(saved&&saved.collapsed),false)})();
    const RECENT_KEY='aqua_recent_locations';
    let recentsExpanded=false;
    function loadRecents(){
      try{
        const rows=JSON.parse(localStorage.getItem(RECENT_KEY));
        return Array.isArray(rows)?rows.map(r=>({...r,address:decodeLinkLabel(r.address)})):[];
      }catch(e){return[]}
    }
    function saveRecents(list){try{localStorage.setItem(RECENT_KEY,JSON.stringify(list))}catch(e){}}
    function addRecent(lat,lon,address){if(!address||address==='지도에서 선택한 위치')return;const existing=loadRecents().find(r=>Math.abs(r.lat-lat)<.0005&&Math.abs(r.lon-lon)<.0005);let list=loadRecents().filter(r=>!(Math.abs(r.lat-lat)<.0005&&Math.abs(r.lon-lon)<.0005));list.unshift({lat,lon,address,pinned:existing?existing.pinned:false,ts:Date.now()});const pinned=list.filter(r=>r.pinned),others=list.filter(r=>!r.pinned).slice(0,10);saveRecents([...pinned,...others]);renderRecents()}
    function togglePin(i){const list=loadRecents();if(list[i]){list[i].pinned=!list[i].pinned;saveRecents(list);renderRecents()}}
    let recentUndoStack=[],recentUndoTimer;
    function hideRecentUndo(){clearTimeout(recentUndoTimer);recentUndoStack=[];const bar=document.getElementById('recentUndo');if(bar.contains(document.activeElement))document.getElementById('address').focus();bar.hidden=true}
    function showRecentUndo(){const bar=document.getElementById('recentUndo');bar.hidden=false;document.getElementById('recentUndoMessage').textContent=recentUndoStack.length>1?`기록 ${recentUndoStack.length}개를 삭제했습니다.`:'기록을 삭제했습니다.';clearTimeout(recentUndoTimer);recentUndoTimer=setTimeout(hideRecentUndo,15000)}
    function undoRecent(){const removed=recentUndoStack.pop();if(!removed)return;const list=loadRecents();const duplicate=list.some(r=>Math.abs(r.lat-removed.item.lat)<.0005&&Math.abs(r.lon-removed.item.lon)<.0005);if(!duplicate){list.splice(Math.min(removed.index,list.length),0,removed.item);saveRecents(list)}recentsExpanded=removed.expanded;renderRecents();scheduleMapResize();if(recentUndoStack.length)showRecentUndo();else{hideRecentUndo();const buttons=document.querySelectorAll('.recent-go');(buttons[Math.min(removed.index,buttons.length-1)]||document.getElementById('address')).focus()}}
    document.getElementById('undoRecent').onclick=undoRecent;
    document.getElementById('recentUndo').addEventListener('mouseenter',()=>clearTimeout(recentUndoTimer));
    document.getElementById('recentUndo').addEventListener('mouseleave',()=>{if(recentUndoStack.length)recentUndoTimer=setTimeout(hideRecentUndo,15000)});
    document.getElementById('recentUndo').addEventListener('focusin',()=>clearTimeout(recentUndoTimer));
    document.getElementById('recentUndo').addEventListener('focusout',()=>{clearTimeout(recentUndoTimer);if(recentUndoStack.length)recentUndoTimer=setTimeout(hideRecentUndo,15000)});
    function removeRecent(i){const list=loadRecents();if(!Number.isInteger(i)||i<0||i>=list.length)return;recentUndoStack.push({item:list[i],index:i,expanded:recentsExpanded});list.splice(i,1);saveRecents(list);renderRecents();scheduleMapResize();showRecentUndo();const buttons=document.querySelectorAll('.recent-remove');if(buttons.length)buttons[Math.min(i,buttons.length-1)].focus();else document.getElementById('undoRecent').focus()}
    function renderRecents(){const list=loadRecents(),el=document.getElementById('recentList');if(!list.length){el.style.display='none';el.innerHTML='';return}if(list.length<=3)recentsExpanded=false;el.style.display='flex';el.innerHTML='<div id="recentItems" class="recent-items">'+list.slice(0,recentsExpanded?list.length:3).map((r,i)=>`<span class="recent-chip"><button class="recent-go" data-i="${i}" title="${escapeHtml(r.address)}">${r.pinned?'★ ':''}${escapeHtml(r.address)}</button><button class="recent-pin" data-i="${i}" title="즐겨찾기 토글">${r.pinned?'★':'☆'}</button><button class="recent-remove" type="button" data-i="${i}" title="기록 삭제" aria-label="${escapeHtml(r.address)} 기록 삭제"><span aria-hidden="true">×</span></button></span>`).join('')+'</div>'+(list.length>3?`<button type="button" class="recent-toggle" aria-controls="recentItems" aria-expanded="${recentsExpanded}">${recentsExpanded?'접기':`더 보기 (${list.length-3})`}</button>`:'');const toggle=el.querySelector('.recent-toggle');if(toggle)toggle.onclick=()=>{recentsExpanded=!recentsExpanded;renderRecents();el.querySelector('.recent-toggle')?.focus();scheduleMapResize()};scheduleMapResize();el.querySelectorAll('.recent-go').forEach(btn=>btn.onclick=()=>{const r=loadRecents()[Number(btn.dataset.i)];if(!r)return;Object.assign(state,{lat:r.lat,lon:r.lon,address:r.address,isDefault:false});document.getElementById('address').value=r.address;pin.setLatLng([r.lat,r.lon]).bindPopup(escapeHtml(r.address));map.setView([r.lat,r.lon],14);document.getElementById('coord').textContent=coordText(r.lat,r.lon);activate(state.view)});el.querySelectorAll('.recent-pin').forEach(btn=>btn.onclick=e=>{e.stopPropagation();togglePin(Number(btn.dataset.i))});el.querySelectorAll('.recent-remove').forEach(btn=>btn.onclick=e=>{e.stopPropagation();removeRecent(Number(btn.dataset.i))})}
    let linkedWell = null, restoringWell=false;
    function normalizeWellRadius(value){
      return [0.2,0.5,1,2,5].includes(Number(value))?Number(value):0.2;
    }
    // URLSearchParams already decoded the outer query. Some redirectors also
    // encode the Korean label itself. Decode that layer once, never the whole URL.
    function decodeLinkLabel(value){
      if(!value || !/%E[A-D](?:%[89AB][\dA-F]){2}/i.test(value))return value;
      try{
        const text=decodeURIComponent(value.replace(/\+/g,' '));
        return /[가-힣]/.test(text) ? text : value;
      }catch{return value}
    }
    function wellFromUrl(params) {
      const id = params.get('well');
      const kind = decodeLinkLabel(params.get('kind'));
      if (params.get('view') !== 'wells' || !id || id.length > 80) return null;
      const lat=parseFloat(params.get('wellLat')), lon=parseFloat(params.get('wellLon'));
      if(!params.has('wellLat') && !params.has('wellLon'))return {id, kind, lat: state.lat, lon: state.lon};
      if(!Number.isFinite(lat)||!Number.isFinite(lon)||Math.abs(lat)>90||Math.abs(lon)>180)return null;
      return {id,kind,lat,lon};
    }
    function restoreLinkedWell(items, select) {
      if (!linkedWell) return;
      const matches = items.map((well, index) => ({well, index})).filter(({well}) =>
        String(well.id) === linkedWell.id &&
        (!linkedWell.kind || well.kind === linkedWell.kind) &&
        Math.abs(well.lat - linkedWell.lat) <= 0.000001 &&
        Math.abs(well.lon - linkedWell.lon) <= 0.000001);
      if (matches.length === 1) {
        restoringWell=true;
        try {select(matches[0].index, true)} finally {restoringWell=false}
        return;
      }
      const detail = document.getElementById('selectedWell');
      detail.hidden = false;
      detail.textContent = '링크의 등록 관정(' + linkedWell.id + ')을 이 좌표에서 하나로 확인할 수 없습니다. 아래 후보의 등록 ID와 위치를 확인해 주세요.';
    }
    function currentShareUrl(){const params=new URLSearchParams();params.set('lat',state.lat.toFixed(6));params.set('lon',state.lon.toFixed(6));params.set('addr',state.address);params.set('view',state.view);if(state.view==='wells'){
      params.set('lat',String(state.lat));params.set('lon',String(state.lon));
      params.set('radius',String(normalizeWellRadius(state.wellRadius)));
    }
    if(linkedWell && state.view === 'wells'){
      params.set('well',linkedWell.id);
      if(linkedWell.kind)params.set('kind',linkedWell.kind);
      params.set('wellLat',String(linkedWell.lat)); params.set('wellLon',String(linkedWell.lon));
    }if(state.satellite)params.set('sat','1');const url=new URL(location.href);url.search=params.toString();return url}
    let historyReady=false;
    function syncUrl(mode='push'){if(photoOnly)return;try{const url=currentShareUrl();if(!historyReady){history.replaceState(null,'',url);historyReady=true;return}if(mode==='push')history.pushState(null,'',url);else if(mode==='replace')history.replaceState(null,'',url)}catch(e){}}
    function applyUrlState(){const params=new URLSearchParams(location.search),lat=parseFloat(params.get('lat')),lon=parseFloat(params.get('lon'));if(!Number.isFinite(lat)||!Number.isFinite(lon))return false;state.lat=lat;state.lon=lon;state.isDefault=false;state.address=decodeLinkLabel(params.get('addr'))||`위도 ${lat.toFixed(5)}, 경도 ${lon.toFixed(5)}`;state.satellite=params.get('sat')==='1';return true}

    async function soil(){
      base();clear();
      const token=requestSeq,lat=state.lat,lon=state.lon;
      const heading='<div class="eyebrow">농촌진흥청 · 토양특성 상세 정보 V3</div><h1>선택 지점 토양정보</h1>';
      const intro=`<p>주소를 검색하거나 현재위치를 누르세요. 지도에서 지점을 누르면 해당 필지의 토양정보를 조회합니다.</p><div class="card"><b>${escapeHtml(state.address||'선택 위치')}</b><p>위도 ${lat.toFixed(6)} · 경도 ${lon.toFixed(6)} (WGS84)</p></div>`;
      const source='<p class="source">자료: 농촌진흥청 국립농업과학원 · 토양도 기반 토양특성 상세 정보 V3 (1:5,000). 선택 좌표를 포함하는 브이월드 필지번호로 조회합니다. 해당 필지의 토양도 정보이며, 좌표 지점에서 직접 측정한 결과는 아닙니다. 제공 자료의 조사일은 API에서 확인되지 않습니다. 공공누리 제4유형(출처표시·상업적 이용금지·변경금지).</p><a class="external" href="https://soil.rda.go.kr/soilmap/characteristic.do" target="_blank" rel="noopener noreferrer">흙토람 공식 지도에서 비교하기 ↗</a>';
      panel.innerHTML=heading+intro+loading('선택 좌표의 필지와 토양정보를 확인하고 있습니다…');
      try{
        const response=await fetch(`/api/soil?lat=${lat}&lon=${lon}`,{signal:AbortSignal.timeout(55000)});
        const data=await response.json();if(token!==requestSeq||state.view!=='soil')return;
        if(!response.ok)throw Error(typeof data.detail==='string'?data.detail:'토양정보를 조회하지 못했습니다.');
        if(data.parcel){const layer=L.geoJSON(data.parcel,{style:{color:'#8b642f',weight:3,fillColor:'#c59b54',fillOpacity:.16}}).addTo(map);state.overlays.push(layer)}
        const parcel=data.pnu?`<div class="card"><b>조회 필지</b><p>${escapeHtml(data.parcel_address||'주소 표시 없음')}<br>필지번호(PNU): ${escapeHtml(data.pnu)}</p><p>갈색 테두리: 조회한 필지 경계</p></div>`:'';
        if(data.status!=='ok'){panel.innerHTML=heading+intro+parcel+`<div class="status" role="status">${escapeHtml(data.message)}</div>`+source;return}
        const primary=['Soildra_Cd','Vldsoildep_Cd','Surtture_Cd','Matrix_Cd'];
        const records=data.records.map((record,i)=>{
          const metric=f=>`<div class="metric"><span>${escapeHtml(f.name)}</span><b style="font-size:16px;overflow-wrap:anywhere">${escapeHtml(f.value)}</b><small>원문 코드 ${escapeHtml(f.code||'없음')}</small></div>`;
          const main=primary.map(key=>record.fields.find(f=>f.key===key)).filter(Boolean).map(metric).join('');
          const details=record.fields.map(f=>`<div class="well"><b>${escapeHtml(f.name)}</b><p>${escapeHtml(f.value)} <small>(코드 ${escapeHtml(f.code||'없음')})</small></p></div>`).join('');
          return `${data.records.length>1?'<h2>토양정보 '+(i+1)+'</h2>':''}<div class="metrics">${main}</div><details class="card"><summary>토양특성 27개 항목 전체 보기</summary>${details}</details>`;
        }).join('');
        panel.innerHTML=heading+intro+parcel+records+'<p>유효토심은 관정 굴착 심도와 다릅니다. 토양특성만으로 지하수 질산성질소 농도를 판단할 수는 없습니다.</p>'+source;
      }catch(e){if(token!==requestSeq||state.view!=='soil')return;panel.innerHTML=heading+intro+error(e.name==='TimeoutError'?'조회 시간이 초과되었습니다. 잠시 후 다시 시도해 주세요.':e.message)+'<button id="soilRetry" type="button" class="csv-btn" style="min-height:44px">다시 조회</button>'+source;document.getElementById('soilRetry').onclick=()=>activate('soil')}
    }
    map.on('click',e=>{if(state.view!=='soil')return;state.lat=e.latlng.lat;state.lon=e.latlng.lng;state.address='지도에서 선택한 위치';state.isDefault=false;pin.setLatLng(e.latlng).bindPopup('토양 조회 위치');document.getElementById('address').value=`${state.lat.toFixed(6)}, ${state.lon.toFixed(6)}`;document.getElementById('coord').textContent=coordText(state.lat,state.lon);activate('soil')});

    document.getElementById('exportSummary').onclick=async()=>{const button=document.getElementById('exportSummary'),status=document.getElementById('exportStatus');const lat=state.lat,lon=state.lon,radius=Number(document.getElementById('exportRadius').value);button.disabled=true;status.textContent='주소·토양·관정정보를 모으고 있습니다. 최대 약 1분 소요됩니다.';try{const r=await fetch('/api/export-summary?lat='+lat+'&lon='+lon+'&radius='+radius,{signal:AbortSignal.timeout(60000)});if(!r.ok)throw Error('엑셀을 만들지 못했습니다. 잠시 후 다시 시도해 주세요.');const blob=await r.blob();const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='GW_'+lat.toFixed(5)+'_'+lon.toFixed(5)+'.xlsx';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);status.textContent='엑셀 저장을 요청했습니다. 파일의 조회 상태에서 누락·실패 항목을 확인해 주세요.'}catch(e){status.textContent=e.name==='TimeoutError'?'조회 시간이 초과되었습니다. 반경을 줄이거나 다시 시도해 주세요.':e.message}finally{button.disabled=false}};
    const views={fieldwork,soil,overview,topo:showTopo,geology,hydro,landuse,weather,wells,groundwater,streetview};
    async function activate(view,syncMode='push',targetWell=null,initialRadius=0.2){linkedWell=targetWell;syncPanelNavigation(view);state.view=view;window.gwMobile?.view(view);++requestSeq;clear();let activeTab=null;document.querySelectorAll('.tab').forEach(x=>{const on=x.dataset.view===view;x.classList.toggle('active',on);x.setAttribute('aria-selected',String(on));x.tabIndex=on?0:-1;if(on)activeTab=x});if(activeTab&&matchMedia('(max-width:800px)').matches){const reduceMotion=matchMedia('(prefers-reduced-motion: reduce)').matches;activeTab.scrollIntoView({behavior:reduceMotion?'auto':'smooth',block:'nearest',inline:'center'})}panel.setAttribute('aria-labelledby',`tab-${view}`);if(view==='wells')state.wellRadius=normalizeWellRadius(initialRadius);await views[view]();syncUrl(syncMode)}
    const tabButtons=[...document.querySelectorAll('.tab')];
    tabButtons.forEach(tabButton=>{tabButton.addEventListener('click',()=>activate(tabButton.dataset.view));tabButton.addEventListener('keydown',event=>{const visible=tabButtons.filter(b=>!b.hidden),index=visible.indexOf(tabButton);let nextIndex=null;if(event.key==='ArrowRight')nextIndex=(index+1)%visible.length;else if(event.key==='ArrowLeft')nextIndex=(index-1+visible.length)%visible.length;else if(event.key==='Home')nextIndex=0;else if(event.key==='End')nextIndex=visible.length-1;if(nextIndex==null)return;event.preventDefault();const nextTab=visible[nextIndex];nextTab.focus({preventScroll:true});activate(nextTab.dataset.view)})});
    function parseCoordInput(text) {
      // Excel separates adjacent cells with a tab, which may paste as spaces.
      const parts = text.trim().split(/\s*,\s*|\s+/);
      if (parts.length !== 2 || !parts.every(part => /^-?\d{1,3}(?:\.\d+)?$/.test(part))) return null;
      const [lat, lon] = parts.map(Number);
      if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
      return {lat, lon};
    }
    function applyResolvedLocation(lat,lon,displayName){if(window.gwMobile?.active)document.getElementById('address').blur();hideSearchError();Object.assign(state,{lat,lon,address:displayName,isDefault:false});document.getElementById('address').value=displayName;pin.setLatLng([lat,lon]).bindPopup(escapeHtml(displayName));map.setView([lat,lon],14);document.getElementById('coord').textContent=coordText(lat,lon);addRecent(lat,lon,displayName);activate(state.view)}
    async function search(){hideSuggest();const button=document.getElementById('search'),address=document.getElementById('address').value.trim();if(!address)return;button.disabled=true;button.textContent='검색 중';try{const coord=parseCoordInput(address);if(coord){await applyLocatedAddress(coord.lat,coord.lon);return}const r=await fetch(`/api/geocode?address=${encodeURIComponent(address)}`);if(!r.ok)throw new Error((await r.json()).detail||'주소 검색 실패');const d=await r.json();applyResolvedLocation(d.lat,d.lon,d.display_name)}catch(e){showSearchError(e.message)}finally{button.disabled=false;button.textContent='위치 검색'}}
    let suggestItems=[],suggestActive=-1,suggestTimer=null,suggestSeq=0;
    function hideSuggest(){suggestSeq++;const el=document.getElementById('addressSuggest');el.style.display='none';el.innerHTML='';suggestItems=[];suggestActive=-1;const addr=document.getElementById('address');addr.setAttribute('aria-expanded','false');addr.removeAttribute('aria-activedescendant')}
    function renderSuggest(){const el=document.getElementById('addressSuggest'),addr=document.getElementById('address');if(!suggestItems.length){hideSuggest();return}el.innerHTML=suggestItems.map((it,i)=>`<div class="suggest-item${i===suggestActive?' active':''}" role="option" id="suggest-item-${i}" aria-selected="${i===suggestActive}" data-i="${i}">${escapeHtml(it.text)}</div>`).join('');el.style.display='block';addr.setAttribute('aria-expanded','true');if(suggestActive>=0)addr.setAttribute('aria-activedescendant',`suggest-item-${suggestActive}`);else addr.removeAttribute('aria-activedescendant');el.querySelectorAll('.suggest-item').forEach(node=>node.onclick=()=>selectSuggest(Number(node.dataset.i)))}
    async function fetchSuggest(q){const token=++suggestSeq;try{const r=await fetch(`/api/address-suggest?q=${encodeURIComponent(q)}`);if(token!==suggestSeq||!r.ok)return;const d=await r.json();if(token!==suggestSeq)return;suggestItems=d.items||[];suggestActive=-1;renderSuggest()}catch(e){}}
    function selectSuggest(i){const it=suggestItems[i];if(!it)return;hideSuggest();applyResolvedLocation(it.lat,it.lon,it.text)}
    async function applyLocatedAddress(lat,lon,showCurrent=false,positionMeta=null){if(window.gwMobile?.active)document.getElementById('address').blur();hideSuggest();let address=`위도 ${lat.toFixed(5)}, 경도 ${lon.toFixed(5)}`;try{const r=await fetch(`/api/reverse-geocode?lat=${lat}&lon=${lon}`);if(r.ok){const d=await r.json();if(d.display_name)address=d.display_name}}catch(e){}hideSearchError();Object.assign(state,{lat,lon,address,isDefault:false});document.getElementById('address').value=address;pin.setLatLng([lat,lon]).bindPopup(escapeHtml(address));map.setView([lat,lon],14);document.getElementById('coord').textContent=coordText(lat,lon);addRecent(lat,lon,address);if(showCurrent){const box=document.getElementById('currentLocationInfo');const known=address!==`위도 ${lat.toFixed(5)}, 경도 ${lon.toFixed(5)}`;box.innerHTML=`<b>내 현재위치</b><p>${known?escapeHtml(address):'주소를 확인하지 못했습니다. 좌표는 아래에 표시됩니다.'}</p><dl><dt>위도</dt><dd>${lat.toFixed(6)}°</dd><dt>경도</dt><dd>${lon.toFixed(6)}°</dd><dt>좌표계</dt><dd>WGS 84 · EPSG:4326</dd><dt>좌표 단위</dt><dd>십진도(°)</dd><dt>정확도</dt><dd>${Number.isFinite(positionMeta?.accuracy)?'약 ±'+Math.round(positionMeta.accuracy)+' m':'확인 불가'}</dd><dt>확인 시각</dt><dd>${positionMeta?.timestamp?escapeHtml(new Date(positionMeta.timestamp).toLocaleString('ko-KR')):'확인 불가'}</dd></dl><p style="color:var(--muted);font-size:11px">현재위치 버튼으로 마지막 확인한 위치입니다.</p>`;box.hidden=false}await activate(state.view)}
    function locate(){const button=document.getElementById('locate');if(!navigator.geolocation){showSearchError('이 브라우저는 위치 정보를 지원하지 않습니다.');return}button.disabled=true;button.textContent='위치 확인 중';navigator.geolocation.getCurrentPosition(async pos=>{await applyLocatedAddress(pos.coords.latitude,pos.coords.longitude,true,{accuracy:pos.coords.accuracy,timestamp:pos.timestamp});button.disabled=false;button.textContent='현재위치'},err=>{button.disabled=false;button.textContent='현재위치';showSearchError('현재 위치를 가져오지 못했습니다. 위치 권한을 확인해 주세요.')},{enableHighAccuracy:true,timeout:15000,maximumAge:0})}
    document.getElementById('search').onclick=search;
    document.getElementById('address').oninput=e=>{const q=e.target.value.trim();clearTimeout(suggestTimer);if(parseCoordInput(q)||q.length<2){hideSuggest();return}suggestTimer=setTimeout(()=>fetchSuggest(q),300)};
    document.getElementById('address').onkeydown=e=>{if(e.isComposing)return;if(e.key==='ArrowDown'&&suggestItems.length){e.preventDefault();suggestActive=Math.min(suggestActive+1,suggestItems.length-1);renderSuggest()}else if(e.key==='ArrowUp'&&suggestItems.length){e.preventDefault();suggestActive=Math.max(suggestActive-1,-1);renderSuggest()}else if(e.key==='Escape'){hideSuggest()}else if(e.key==='Enter'){if(suggestActive>=0&&suggestItems[suggestActive]){e.preventDefault();selectSuggest(suggestActive)}else{hideSuggest();search()}}};
    document.getElementById('addressSuggest').addEventListener('mousedown',e=>e.preventDefault());
    document.getElementById('address').addEventListener('blur',()=>setTimeout(hideSuggest,120));
    document.getElementById('locate').onclick=locate;
    document.getElementById('copyLink').onclick=async()=>{const btn=document.getElementById('copyLink');try{await navigator.clipboard.writeText(currentShareUrl().toString());btn.textContent='복사됨'}catch(e){btn.textContent='복사 실패'}setTimeout(()=>btn.textContent='링크복사',1500)};
    async function boot(){renderRecents();const hadUrlState=applyUrlState();if(hadUrlState){document.getElementById('address').value=state.address;pin.setLatLng([state.lat,state.lon]).bindPopup(escapeHtml(state.address));map.setView([state.lat,state.lon],14);document.getElementById('coord').textContent=coordText(state.lat,state.lon);if(!photoOnly && performance.getEntriesByType('navigation')[0]?.type!=='reload')addRecent(state.lat,state.lon,state.address)}syncSatToggleUI();const requestedView=new URLSearchParams(location.search).get('view');await activate(views[requestedView]?requestedView:'overview','push',hadUrlState?wellFromUrl(new URLSearchParams(location.search)):null,hadUrlState?new URLSearchParams(location.search).get('radius'):null)}
    window.addEventListener('popstate',event=>{
      if (wellPhoto.open) {
        closeWellPhoto();
        return;
      }
      if (event.state?.wellPhoto) {
        showWellPhoto(event.state.wellPhoto);
        return;
      }
      const hadUrlState=applyUrlState();if(hadUrlState){document.getElementById('address').value=state.address;pin.setLatLng([state.lat,state.lon]).bindPopup(escapeHtml(state.address));map.setView([state.lat,state.lon],14);document.getElementById('coord').textContent=coordText(state.lat,state.lon)}syncSatToggleUI();const requestedView=new URLSearchParams(location.search).get('view');activate(views[requestedView]?requestedView:'overview','skip',hadUrlState?wellFromUrl(new URLSearchParams(location.search)):null,hadUrlState?new URLSearchParams(location.search).get('radius'):null)});
    boot();
  
