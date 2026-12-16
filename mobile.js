// Keep the desktop sidebar intact. Move the live nodes so field edits survive rotation.
(() => {
  const mobile = matchMedia('(max-width:800px), (max-width:1000px) and (max-height:500px) and (orientation:landscape)');
  const short = matchMedia('(max-height:610px)');
  const $ = id => document.getElementById(id);
  const body = document.body;
  const make = (tag, cls, html) => {
    const el = document.createElement(tag);
    el.className = cls;
    el.innerHTML = html;
    return el;
  };
  const mini = make('button','mini-switch','미니맵 보기');
  mini.type = 'button';
  mini.setAttribute('aria-controls','map');
  const toggleMini = on => {
    mapWrap.classList.toggle('mini-open',on);
    mini.setAttribute('aria-expanded',String(on));
    mini.textContent = on ? '미니맵 접기' : '미니맵 보기';
    scheduleMapResize();
  };
  mini.onclick = () => toggleMini(!mapWrap.classList.contains('mini-open'));
  const sizeMap = () => {
    mapWrap.style.setProperty('--map-height',mapWrap.clientHeight+'px');
    scheduleMapResize();
    roadviewViewer?.relayout?.();
    requestAnimationFrame(()=>{
      if(mobile.matches)map.eachLayer(layer=>{
        if(layer instanceof L.Popup)layer.update();
      });
    });
  };
  const resize = new ResizeObserver(sizeMap);
  function setMode() {
    document.documentElement.classList.toggle('mobile-map-root', mobile.matches);
    body.classList.toggle('mobile-ui',mobile.matches);
    // Resize existing circles too, e.g. when rotating across the desktop breakpoint.
    map.eachLayer(layer=>{
      if(layer.options?.className !== 'well-map-marker')return;
      const selected=layer.getElement()?.classList.contains('is-selected-well');
      layer.setRadius(wellMarkerStyle(selected).radius);
    });
    if(mobile.matches) {
      mapWrap.append(mini);
      toggleMini(false);
      resize.observe(mapWrap);
    } else {
      mini.remove();
      resize.disconnect();
      mapWrap.style.removeProperty('--map-height');
    }
    scheduleMapResize();
  }
  if(photoOnly) {
    mobile.addEventListener('change',setMode);
    setMode();
    return;
  }

  const side = $('side'), footer = document.querySelector('.map-contact');
  const recents = $('recentList'), header = document.querySelector('header');
  const sheet = make('section','mobile-sheet','');
  const handle = make('button','sheet-handle','<span></span><strong></strong>');
  const content = make('div','sheet-content','');
  handle.type = 'button';
  content.id = 'sheetContent';
  handle.setAttribute('aria-controls',content.id);
  sheet.setAttribute('aria-label','조회 결과 및 도구');
  sheet.append(handle,content);
  const parts = [$('currentLocationInfo'),panel,side.querySelector('.summary-export')];
  const opacity = make('div','map-opacity','<select aria-label="투명도 조절 주제도"></select><label>투명도 <output></output><input type="range" min="0" max="100" step="5" aria-label="지도 위 투명도"></label>');
  const picker = opacity.querySelector('select'), slider = opacity.querySelector('input');
  const currentRange = () => $('opacity-'+picker.value);
  function syncRange() {
    const input = currentRange();
    if(!input)return;
    slider.value = input.value;
    opacity.querySelector('output').textContent = slider.value+'%';
  }
  picker.onchange = syncRange;
  slider.oninput = () => {
    const input = currentRange();
    if(!input)return;
    input.value = slider.value;
    input.dispatchEvent(new Event('input',{bubbles:true}));
    syncRange();
  };
  function syncOpacity() {
    const layers = HYDRO_LAYER_DEFS.filter(l => $('opacity-'+l.id));
    opacity.hidden = !layers.length;
    const key = layers.map(l=>l.id).join(',');
    if(key!==picker.dataset.layers){
      const prev = picker.value;
      picker.replaceChildren(...layers.map(l=>new Option(l.name,l.id)));
      if(layers.some(l=>l.id===prev))picker.value = prev;
      picker.dataset.layers = key;
    }
    syncRange();
  }

  let opened = false;
  function label() {
    const wells = state.view==='wells';
    let title = $('tab-'+state.view)?.textContent.trim() || '선택 위치';
    const count = panel.querySelector('.metrics .metric b');
    if(wells && count && $('wellRadius'))title = '관정 '+count.textContent+'건 · '+$('wellRadius').selectedOptions[0].text;
    if(wells && panel.querySelector('.well-status-error')) title = '관정 조회 실패';
    if(state.view==='groundwater' && $('gwTitle'))title = $('gwTitle').textContent+' 수위';
    if(state.view==='hydro')title = '수문지질 주제도 선택';
    if(state.view==='fieldwork')title = '현장 도구 · 지점 관리';
    handle.firstChild.textContent = title;
    handle.lastChild.textContent = opened ? '지도 보기 ↓' : wells ? '목록 보기 ↑' : '열기 ↑';
  }
  function open(on) {
    if(!mobile.matches)return;
    opened = on;
    content.inert = !on;
    handle.setAttribute('aria-expanded',String(on));
    sheet.classList.toggle('expanded',on);
    label();
  }
  handle.onclick = () => open(!opened);
  handle.onkeydown = e => {
    if(['ArrowUp','ArrowDown'].includes(e.key)){
      e.preventDefault();
      open(e.key==='ArrowUp');
    }
  };
  sheet.addEventListener('keydown',e=>{
    if(e.key==='Escape' && opened) {open(false);handle.focus()}
  });
  let drag;
  handle.onpointerdown = e => {
    if(e.button!==0 || !e.isPrimary)return;
    handle.setPointerCapture(e.pointerId);
    drag = {y:e.clientY, id:e.pointerId};
  };
  handle.onpointermove = e => {
    if(drag?.id!==e.pointerId)return;
    const dy = e.clientY-drag.y;
    if(Math.abs(dy)<6 && !drag.moved)return;
    drag.moved = true;
    sheet.style.transition = 'none';
    const max = sheet.offsetHeight-handle.offsetHeight;
    sheet.style.transform = 'translateY('+Math.min(max,Math.max(0,(opened?0:max)+dy))+'px)';
  };
  handle.onpointercancel = handle.onpointerup = e => {
    if(drag?.id!==e.pointerId)return;
    const dy = e.clientY-drag.y;
    sheet.style.removeProperty('transition');
    sheet.style.removeProperty('transform');
    if(drag.moved){
      if(e.type==='pointerup' && Math.abs(dy)>28)open(dy<0);
      handle.onclick = null;
      setTimeout(()=>{handle.onclick=()=>open(!opened)},250);
    }
    drag = null;
  };

  function view(name) {
    if(!mobile.matches)return;
    toggleMini(false);
    content.scrollTop = 0;
    body.dataset.mapView = name;
    open(['fieldwork','hydro','weather','groundwater'].includes(name));
    requestAnimationFrame(()=>{
      const tab=$('tab-'+name), tabs=$('mapTabs');
      if(tab)tabs.scrollLeft=tab.offsetLeft-(tabs.clientWidth-tab.offsetWidth)/2;
    });
  }
  function fieldPoint() {
    if(!mobile.matches || !$('fieldEntry'))return;
    open(true);
    $('fieldEntry').scrollIntoView({block:'start'});
  }
  window.gwMobile = {get active(){return mobile.matches},view,fieldPoint};

  // Fit the axes to the readable width, with fewer tick labels on narrow phones.
  const charts = new Map();
  function fitCharts() {
    for(const [svg,original] of charts) {
      if(!svg.isConnected) {charts.delete(svg);continue}
      if(!mobile.matches) {
        svg.innerHTML = original;
        svg.setAttribute('viewBox','0 0 660 200');
        charts.delete(svg);
        continue;
      }
      const width = Math.max(250,Math.min(660,Math.round(svg.clientWidth)));
      if(svg.viewBox.baseVal.width===width && svg.viewBox.baseVal.height===216)continue;
      svg.innerHTML = original;
      svg.setAttribute('viewBox','0 0 '+width+' 216');
      const scale = (width-100)/584;
      const plot = makeSVG('g');
      plot.setAttribute('transform','translate(24 5) scale('+scale+' 1) translate(-8 0)');
      const ticks = [], values = [];
      for(const node of [...svg.children]) {
        if(node.tagName==='text') {
          if(node.hasAttribute('text-anchor'))ticks.push(node);
          else {
            node.setAttribute('x',width-70);
            values.push(node);
          }
        } else if(node.tagName==='circle'){
          node.setAttribute('cx',24+(Number(node.getAttribute('cx'))-8)*scale);
          node.setAttribute('cy',Number(node.getAttribute('cy'))+5);
        } else plot.append(node);
      }
      svg.prepend(plot);
      values.sort((a,b)=>Number(a.getAttribute('y'))-Number(b.getAttribute('y')));
      let baseline=0;
      values.forEach((node,i)=>{
        const maxY=184-(values.length-i-1)*18;
        baseline=Math.min(maxY,Math.max(baseline+18,Number(node.getAttribute('y'))+5));
        node.setAttribute('y',baseline);
      });
      let last = -100;
      for(const tick of ticks){
        const x = 24+(Number(tick.getAttribute('x'))-8)*scale;
        if(tick!==ticks.at(-1) && (x-last<49 || width-76-x<49))tick.remove();
        else {tick.setAttribute('x',x);tick.setAttribute('y',204);last=x}
      }
    }
  }
  function makeSVG(tag){return document.createElementNS('http://www.w3.org/2000/svg',tag)}
  function refresh() {
    if(!mobile.matches)return;
    label();
    syncOpacity();
    panel.querySelectorAll('svg.weather-chart').forEach(svg=>{
      if(!charts.has(svg))charts.set(svg,svg.innerHTML);
    });
    fitCharts();
  }
  const observer = new MutationObserver(refresh);
  const panelResize = new ResizeObserver(fitCharts);
  function compact() {
    if(!mobile.matches)return;
    if(short.matches) {
      content.append(recents,header,footer);
    } else {
      body.prepend(header);
      $('recentUndo').before(recents);
    }
  }
  function layout() {
    setMode();
    if(mobile.matches){
      body.append(sheet);
      content.append(...parts,footer);
      mapWrap.append(opacity);
      compact();
      view(state.view);
      observer.observe(panel,{subtree:true,childList:true});
      panelResize.observe(panel);
      refresh();
    } else {
      observer.disconnect();
      panelResize.disconnect();
      side.append(...parts);
      body.prepend(header);
      $('recentUndo').before(recents);
      mainEl.after(footer);
      sheet.remove();
      opacity.remove();
      delete body.dataset.mapView;
      fitCharts();
    }
  }
  // Safari can scroll the whole page to reveal a focused control. Keep the
  // scroll adjustment inside the sheet and restore the map after dismissal.
  let frame=0, settleTimer, wasEditing=false;
  function keyboard() {
    if(frame || !mobile.matches)return;
    frame=requestAnimationFrame(()=>{
      frame=0;
      if(!mobile.matches)return;
      const v=window.visualViewport, focus=document.activeElement;
      const editing=focus?.matches('input,select,textarea');
      const inSheet=editing && opened && content.contains(focus);
      const zoomed=v && Math.abs(v.scale-1)>0.02;
      if(zoomed)return;
      const bottom=v ? Math.max(0,innerHeight-v.height-v.offsetTop) : 0;
      sheet.style.setProperty('--keyboard',(inSheet?bottom:0)+'px');
      if(inSheet){
        const area=content.getBoundingClientRect(), rect=focus.getBoundingClientRect();
        const low=area.top+10, high=area.bottom-10;
        if(rect.top<low || rect.height>high-low)content.scrollTop+=rect.top-low;
        else if(rect.bottom>high)content.scrollTop+=rect.bottom-high;
      }
      if(editing)wasEditing=true;
      if(wasEditing && !editing && bottom<2){
        if(window.scrollX || window.scrollY)window.scrollTo(0,0);
        scheduleMapResize();
      }
    });
  }
  function afterEdit(){
    keyboard();
    clearTimeout(settleTimer);
    settleTimer=setTimeout(()=>{
      keyboard();
      requestAnimationFrame(()=>{
        if(!document.activeElement?.matches('input,select,textarea'))wasEditing=false;
      });
    },450);
  }
  window.visualViewport?.addEventListener('resize',keyboard);
  window.visualViewport?.addEventListener('scroll',keyboard);
  document.addEventListener('focusin',keyboard);
  document.addEventListener('focusout',afterEdit);
  $('address').addEventListener('focus',()=>open(false));
  panel.addEventListener('click',e=>{
    if(e.target.closest('[data-field-view],[data-hydro-zoom]'))open(false);
  });
  map.on('popupopen',()=>open(false));
  mapWrap.addEventListener('click',e=>{
    if(!mobile.matches || !e.target.closest('.show-well'))return;
    map.closePopup();
    open(true);
    const target=$('selectedWell');
    if(target && !target.hidden)content.scrollTop+=target.getBoundingClientRect().top-content.getBoundingClientRect().top-6;
  },true);
  short.addEventListener('change',compact);
  mobile.addEventListener('change',layout);
  if(mobile.matches)layout();
})();
