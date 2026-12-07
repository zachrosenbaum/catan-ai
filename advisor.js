(() => {
  const { board, random, RES } = HexLab;
  const get = id => document.getElementById(id);
  const layout = board(random(2026));
  const coast = layout.edges.filter(({a,b}) => layout.vertices[a].tiles.filter(tile => tile.corners.includes(b)).length === 1);
  const portResources = map => coast.map(edge => map.ports.find(port => port.a === edge.a && port.b === edge.b)?.resource ?? -2);
  const { advice, scores, freeRoadPlan, tradeRates, productionLabel, costs, cardNames } = HexAdvisorStrategy.create(layout,coast);

  const colors = ['#f5c95f','#f28d87','#91b9f7','#dfabef','#88d69e','#f4a269'];
  const terrain = ['#3e7257','#984f3f','#82a665','#c89d50','#667d86'];
  const canvas = get('live-board'), ctx = canvas.getContext('2d');
  const undo = [];
  const originalRobber = layout.tiles.findIndex(tile => tile.res < 0);
  function fresh() {
    return {
      tiles: layout.tiles.map(({res,number}) => ({res,number})),
      ports: portResources(layout),
      robber: originalRobber,
      buildings: layout.vertices.map(() => ({owner:-1,level:0})),
      roads: layout.edges.map(() => -1),
      hands: colors.map(() => RES.map(() => 0)),
      dev: colors.map(() => ({
        cards: cardNames.map(() => 0),
        pending: [0,0,0,0],
        unknown: 0,
        played: false,
        knights: 0
      })),
      playerCount: 4,
      seat: 0,
      activeSeat: 0,
      turn: 1,
      phase: 'setup',
      opening: 'classic',
      useOpponents: false,
      followSeat: false,
      awards: {road:-1,army:-1},
      goal: null,
      winner: -1,
      rolls: [],
      activity: []
    };
  }
  let state = fresh();
  try {
    const saved = JSON.parse(localStorage.getItem('hexLabLiveBoard'));
    if (saved?.tiles.length === 19 && saved.buildings.length === 54 && saved.roads.length === 72) {
      const initial = fresh();
      state = {...initial,...saved,
        activeSeat:Math.min(saved.activeSeat ?? saved.seat ?? 0,(saved.playerCount ?? 4)-1),
        hands:initial.hands.map((hand,i) => saved.hands?.[i] ?? hand),
        dev:initial.dev.map((dev,i) => ({...dev,...saved.dev?.[i]}))};
    }
  } catch {}
  const collections = {tile:layout.tiles, number:layout.tiles, robber:layout.tiles, building:layout.vertices, road:layout.edges, port:coast};
  const names = {tile:'Tile ID',number:'Tile ID',robber:'Tile ID',building:'Intersection ID',road:'Edge ID',port:'Coastal edge ID'};
  const seat = () => Number(get('live-seat').value);
  const tool = () => get('live-tool').value;
  const location = () => get('live-location').valueAsNumber - 1;
  const midX = canvas.width/2, midY = canvas.height/2;
  const center = point => [midX+point.x*44,midY+point.y*25.4];
  function position(kind,index) {
    const item = collections[kind][index];
    if (kind !== 'road' && kind !== 'port') return center(item);
    const [ax,ay] = center(layout.vertices[item.a]), [bx,by] = center(layout.vertices[item.b]);
    const x = (ax+bx)/2, y = (ay+by)/2;
    if (kind === 'road') return [x,y];
    const distance = Math.hypot(x-midX,y-midY);
    return [x+(x-midX)*26/distance,y+(y-midY)*26/distance];
  }
  function save() {
    try { localStorage.setItem('hexLabLiveBoard',JSON.stringify(state)); } catch {}
  }
  function commit(update,message) {
    undo.push(JSON.stringify(state));
    if (undo.length > 60) undo.shift();
    update();
    if (message) state.activity = [...state.activity.slice(-119),{turn:state.turn,message}];
    const standing = scores(state);
    state.awards = standing.awards;
    save();
    render(standing);
  }
  function status(message) { get('live-status').textContent = message; }
  const popup = get('live-popup'), editor = get('live-editor');
  let setupView = true, mode = 'setup';
  let quickSeat = -1;
  let quickTarget = null;
  let placingRobber = false;
  const controlsPane = get('live-controls-pane'), boardPane = get('live-board-scroll');
  const positions = {setup:0,play:0};
  function showMode(next) {
    positions[mode] = controlsPane.scrollTop;
    mode = next;
    setupView = next === 'setup';
    const lite = next === 'lite', play = next === 'play' || lite;
    if (popup.open) popup.close();
    setRobberMode(false);
    get('advisor-panel').classList.toggle('advisor-setup-mode',setupView);
    get('advisor-panel').classList.toggle('advisor-lite-mode',lite);
    get('live-setup-panel').hidden = !setupView;
    const rollPanel = get('live-rolls-section'), quickSlot = get('live-quick-turn-slot');
    if (lite) quickSlot.append(rollPanel);
    else get('live-full-turn-slot').after(rollPanel);
    quickSlot.hidden = !lite;
    rollPanel.hidden = !play;
    try { localStorage.setItem('catanLiveMode',next); } catch {}
    get('live-advice-section').hidden = !play;
    get('live-hand-section').hidden = !play || lite;
    get('live-lite-hand').hidden = !lite;
    get('live-board-scroll').scrollTop = 0;
    controlsPane.scrollTop = positions[next] || 0;
    get('live-setup-tab').setAttribute('aria-pressed',String(setupView));
    get('live-play-tab').setAttribute('aria-pressed',String(next === 'play'));
    get('live-lite-tab').setAttribute('aria-pressed',String(lite));
    if (play && (state.followSeat || lite)) setQuickSeat(state.activeSeat);
    render();
  }
  get('live-setup-tab').addEventListener('click',() => showMode('setup'));
  get('live-play-tab').addEventListener('click',() => showMode('play'));
  get('live-lite-tab').addEventListener('click',() => showMode('lite'));
  let boardScale = null;
  const boardViewport = canvas.parentElement;
  function resizeBoard() {
    if (boardPane.clientWidth === 0) return;
    if (boardScale !== null) {
      boardViewport.style.width = boardScale+'%';
      return;
    }
    if (matchMedia('(max-width: 760px)').matches) {
      boardViewport.style.width = '100%';
      return;
    }
    const room = boardPane.clientHeight-42;
    const width = Math.max(220,Math.floor(room*canvas.width/canvas.height));
    boardViewport.style.width = 'min(100%, '+width+'px)';
  }
  function zoom(delta) {
    const base = Math.max(1,boardPane.clientWidth-24);
    const previous = canvas.getBoundingClientRect().width;
    const current = boardScale ?? previous/base*100;
    boardScale = Math.max(35,Math.min(250,Math.round(current+delta)));
    resizeBoard();
    const next = canvas.getBoundingClientRect().width;
    if (previous && next) {
      const center = boardPane.clientWidth/2;
      boardPane.scrollLeft = (boardPane.scrollLeft+center)*next/previous-center;
    }
  }
  get('live-zoom-out').addEventListener('click',() => zoom(-25));
  get('live-zoom-in').addEventListener('click',() => zoom(25));
  get('live-zoom-fit').addEventListener('click',() => {
    boardScale = null;
    resizeBoard();
    boardPane.scrollTo({top:0,left:0});
  });
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(resizeBoard).observe(boardPane);
  function reveal(kind,index) {
    const [x,y] = position(kind,index), view = boardPane.getBoundingClientRect(), bounds = canvas.getBoundingClientRect();
    boardPane.scrollTo({
      left:boardPane.scrollLeft+bounds.left-view.left+x*bounds.width/canvas.width-view.width/2,
      top:boardPane.scrollTop+bounds.top-view.top+y*bounds.height/canvas.height-view.height/2
    });
  }
  function painting() { return setupView && !popup.open && get('live-paint').checked; }
  function tabs(showAdvisor) {
    try { localStorage.setItem('catanWorkspace',showAdvisor ? 'advisor' : 'lab'); } catch {}
    get('lab-panel').hidden = showAdvisor;
    get('advisor-panel').hidden = !showAdvisor;
    get('lab-tab').setAttribute('aria-pressed',String(!showAdvisor));
    get('advisor-tab').setAttribute('aria-pressed',String(showAdvisor));
  }
  get('lab-tab').addEventListener('click',() => tabs(false));
  get('advisor-tab').addEventListener('click',() => tabs(true));
  function makePattern() {
    const pattern = document.createElement('canvas');
    pattern.width = 340; pattern.height = 230;
    const ink = pattern.getContext('2d');
    const symbols = ['⚒','⬡','⚄','♧','🌾︎','⛏','♙','≋','⌂','◆','⚂','⬢'];
    const palette = ['#9d6e51','#b28f55','#61947b','#8c9b99'];
    ink.textAlign = 'center'; ink.textBaseline = 'middle';
    symbols.forEach((symbol,i) => {
      const col = i%4, row = Math.floor(i/4);
      ink.save();
      ink.translate(35+col*84+(row%2)*11,36+row*76+(col%2)*8);
      ink.rotate((i%5-2)*0.11);
      ink.font = (i%3 === 0 ? 28 : 22) + 'px Segoe UI Symbol, sans-serif';
      ink.globalAlpha = 0.36;
      ink.fillStyle = palette[i%palette.length];
      ink.fillText(symbol,0,0);
      ink.restore();
    });
    document.body.style.setProperty('--catan-pattern','url('+pattern.toDataURL()+')');
  }
  function draw() {
    const boardInk = getComputedStyle(document.documentElement).getPropertyValue('--board-ink').trim() || '#eee0b7';
    ctx.clearRect(0,0,canvas.width,canvas.height);
    const selection = location(), kind = tool();
    const quick = quickSeat >= 0;
    const tileMode = !quick && (kind === 'tile' || kind === 'number' || kind === 'robber');
    layout.tiles.forEach((tile,id) => {
      const spot = state.tiles[id];
      ctx.beginPath();
      tile.corners.forEach((vertex,i) => {
        const [x,y] = center(layout.vertices[vertex]);
        if (i) ctx.lineTo(x,y); else ctx.moveTo(x,y);
      });
      ctx.closePath();
      ctx.fillStyle = terrain[spot.res] || '#aa8b66';
      ctx.fill();
      ctx.strokeStyle = tileMode && id === selection ? '#ffe19a' : '#152420';
      ctx.lineWidth = tileMode && id === selection ? 4 : 2;
      ctx.stroke();
      const [x,y] = center(tile);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#10201a';
      ctx.font = 'bold 19px system-ui';
      ctx.fillText(spot.number || '—',x,y+3);
      ctx.font = '12px system-ui';
      ctx.fillText(spot.res === -2 ? 'Unknown' : RES[spot.res] || 'Desert',x,y+18);
      if (tileMode || state.robber === id) ctx.fillText((tileMode ? id+1 : '')+(state.robber === id ? ' ●' : ''),x,y-17);
    });
    coast.forEach(({a,b},id) => {
      const resource = state.ports[id];
      if (!quick && kind === 'port') { marker(kind,id,id === selection,resource >= -1 ? '#d4be81' : null); return; }
      if (resource < -1) return;
      const [x,y] = position('port',id);
      const [ax,ay] = center(layout.vertices[a]), [bx,by] = center(layout.vertices[b]);
      ctx.beginPath(); ctx.moveTo((ax+bx)/2,(ay+by)/2); ctx.lineTo(x,y+3);
      ctx.strokeStyle = '#bd9954'; ctx.lineWidth = 1.4; ctx.stroke();
      ctx.font = 'bold 10px system-ui'; ctx.fillStyle = boardInk; ctx.textAlign = 'center';
      ctx.fillText(resource < 0 ? '3:1' : '2:1 '+RES[resource],x,y);
    });
    layout.edges.forEach((edge,id) => {
      const owner = state.roads[id], roadMode = !quick && kind === 'road';
      const selected = roadMode && id === selection;
      if (owner < 0 && !roadMode) {
        const [x,y] = position('road',id);
        ctx.fillStyle = '#cbd7b47a'; ctx.fillRect(x-2,y-2,4,4);
        return;
      }
      ctx.beginPath();
      ctx.moveTo(...center(layout.vertices[edge.a]));
      ctx.lineTo(...center(layout.vertices[edge.b]));
      ctx.strokeStyle = selected ? '#ffe19a' : '#16231d';
      ctx.lineWidth = selected ? 9 : 7; ctx.stroke();
      ctx.strokeStyle = colors[owner] || '#597269';
      ctx.lineWidth = 3; ctx.stroke();
      if (roadMode) marker(kind,id,selected);
    });
    layout.vertices.forEach((vertex,id) => {
      const {owner,level} = state.buildings[id];
      const buildingMode = !quick && kind === 'building';
      const selected = buildingMode && id === selection;
      const [x,y] = center(vertex);
      if (owner < 0) {
        if (buildingMode) marker(kind,id,selected);
        else {
          ctx.beginPath(); ctx.arc(x,y,3,0,2*Math.PI);
          ctx.fillStyle = '#213c32'; ctx.fill();
        }
        return;
      }
      ctx.fillStyle = colors[owner];
      ctx.strokeStyle = selected ? '#ffe19a' : '#14221d';
      ctx.lineWidth = selected ? 3 : 2;
      if (level === 2) {
        ctx.beginPath();
        ctx.moveTo(x,y-10);
        ctx.lineTo(x+9,y+7);
        ctx.lineTo(x-9,y+7);
        ctx.closePath();
        ctx.fill(); ctx.stroke();
      } else {
        ctx.fillRect(x-5.5,y-5.5,11,11);
        ctx.strokeRect(x-5.5,y-5.5,11,11);
      }
      if (buildingMode) marker(kind,id,selected,colors[owner],-20);
    });
    if (quickTarget) {
      const [target,id] = quickTarget;
      const [x,y] = position(target,id);
      ctx.beginPath(); ctx.arc(x,y,target === 'road' ? 8 : 12,0,2*Math.PI);
      ctx.lineWidth = 2; ctx.strokeStyle = '#ffe19a'; ctx.stroke();
    }
  }
  function marker(kind,id,selected,color,offset = 0) {
    const [x,baseY] = position(kind,id), y = baseY+offset;
    ctx.beginPath(); ctx.arc(x,y,selected ? 11 : 9,0,2*Math.PI);
    ctx.fillStyle = selected ? '#ffe19a' : color || '#172824'; ctx.fill();
    ctx.fillStyle = selected || color ? '#121d19' : '#fff5db';
    ctx.font = 'bold 10px system-ui'; ctx.textAlign = 'center';
    ctx.fillText(id+1,x,y+3);
  }
  function syncEditor(preserve = false) {
    const kind = tool(), index = location();
    get('live-location-label').firstChild.textContent = names[kind];
    get('live-location').max = collections[kind].length;
    document.querySelectorAll('#live-tools button').forEach(button =>
      button.setAttribute('aria-pressed',String(button.dataset.tool === kind)));
    get('live-port-field').hidden = kind !== 'port';
    get('live-tile-fields').hidden = kind !== 'tile' && kind !== 'number';
    get('live-terrain-field').hidden = kind === 'number';
    get('live-pay-field').hidden = setupView || (kind !== 'building' && kind !== 'road');
    get('live-place-robber').hidden = !popup.open || (kind !== 'tile' && kind !== 'number');
    get('live-piece-fields').hidden = kind === 'tile' || kind === 'number' || kind === 'robber' || kind === 'port';
    get('live-kind-field').hidden = kind !== 'building';
    if (preserve || !collections[kind][index]) { draw(); return; }
    if (kind === 'tile' || kind === 'number') {
      const tile = state.tiles[index];
      get('live-terrain').value = tile.res;
      get('live-number').disabled = tile.res === -1 || (kind === 'tile' && tile.res === -2);
      get('live-number').value = tile.number || 2;
      get('live-popup-title').textContent = kind === 'number' ? 'Edit number token' : 'Edit tile';
    } else if (kind === 'building') {
      const piece = state.buildings[index];
      get('live-owner').value = piece.owner;
      get('live-kind').value = piece.level || 1;
    } else if (kind === 'road') get('live-owner').value = state.roads[index];
    else if (kind === 'port') get('live-port').value = state.ports[index];
    if (kind !== 'tile' && kind !== 'number') {
      get('live-popup-title').textContent = {road:'Edit road',building:'Edit intersection',port:'Edit port',robber:'Move robber'}[kind];
    }
    draw();
  }
  function select(kind,index,preserve = false) {
    get('live-tool').value = kind;
    get('live-location').value = index+1;
    syncEditor(preserve);
  }
  get('live-tool').addEventListener('change',() => select(tool(),tool() === 'robber' ? Math.max(0,state.robber) : 0));
  document.querySelectorAll('#live-tools button').forEach(button => {
    button.addEventListener('click',() => select(button.dataset.tool,button.dataset.tool === 'robber' ? Math.max(0,state.robber) : 0));
  });
  get('live-location').addEventListener('input',() => syncEditor(painting()));
  get('live-paint').addEventListener('change',() => {
    if (get('live-paint').checked) {
      setQuickSeat(-1);
      brush.value = 'off'; updateBrush();
    }
    syncEditor();
  });
  get('live-terrain').addEventListener('change',() => {
    get('live-number').disabled = Number(get('live-terrain').value) < 0;
  });
  function openEditor(kind,index) {
    if (!popup.open) {
      get('live-pay-build').checked = true;
      get('live-payment-status').hidden = true;
      get('live-popup-fields').append(editor);
      get('live-edit-type').hidden = false;
      popup.showModal();
    }
    select(kind,index);
    const control = {tile:'live-terrain',number:'live-number',building:'live-owner',road:'live-owner',port:'live-port',robber:'live-location'}[kind];
    get(control).focus();
  }
  get('live-open-editor').addEventListener('click',() => openEditor(tool(), Math.max(0,location())));
  get('live-popup-close').addEventListener('click',() => popup.close());
  popup.addEventListener('close',() => {
    get('live-editor-dock').append(editor);
    get('live-edit-type').hidden = true;
    syncEditor();
  });
  get('live-place-robber').addEventListener('click',() => {
    const id = location();
    if (!state.tiles[id]) return;
    if (moveLiveRobber(id)) popup.close();
  });
  function setRobberMode(on) {
    placingRobber = on;
    get('live-move-robber').setAttribute('aria-pressed',String(on));
    canvas.style.cursor = on ? 'crosshair' : '';
    if (on) status('Click the tile that the robber moved to.');
  }
  function moveLiveRobber(id) {
    if (id === state.robber) {
      const message = 'Choose a different tile for the robber.';
      if (popup.open) {
        const error = get('live-payment-status');
        error.textContent = message;
        error.hidden = false;
      }
      status(message);
      return false;
    }
    setRobberMode(false);
    commit(() => {
      state.robber = id;
      const roll = currentSeven();
      if (roll) roll.robberResolved = true;
    },'Moved the robber to tile '+(id+1));
    status('Robber moved.');
    return true;
  }
  get('live-move-robber').addEventListener('click',() => setRobberMode(!placingRobber));
  function closest(kind,x,y,limit,filter = () => true) {
    let nearest = -1;
    collections[kind].forEach((_,id) => {
      if (!filter(id)) return;
      const [px,py] = position(kind,id), distance = Math.hypot(x-px,y-py);
      if (distance < limit) { limit = distance; nearest = id; }
    });
    return nearest;
  }
  function tileAt(x,y) {
    return layout.tiles.findIndex(point => {
      const [cx,cy] = center(point);
      return Math.abs(x-cx) <= 44 && Math.abs(y-cy) <= 50.8-Math.abs(x-cx)*.577;
    });
  }
  const brush = get('live-tile-brush');
  function updateBrush() {
    get('live-brush-terrain-field').hidden = brush.value !== 'terrain';
    get('live-brush-number-field').hidden = brush.value !== 'number';
  }
  brush.addEventListener('change',() => {
    if (brush.value !== 'off') {
      setQuickSeat(-1);
      get('live-paint').checked = false;
    }
    updateBrush();
  });
  function applyTileBrush(id) {
    if (id < 0) return;
    const tile = state.tiles[id];
    const next = {...tile};
    if (brush.value === 'terrain') {
      next.res = Number(get('live-brush-terrain').value);
      if (next.res === -1) next.number = 0;
    } else {
      next.number = Number(get('live-brush-number').value);
      if (next.res === -1 && next.number) next.res = -2;
    }
    if (tile.res === next.res && tile.number === next.number) return;
    commit(() => { state.tiles[id] = next; });
    select(brush.value === 'terrain' ? 'tile' : 'number',id);
    status('Tile '+(id+1)+' updated.');
  }
  function hit(x,y) {
    if (quickSeat < 0 && tool() === 'building') {
      const badge = closest('building',x,y+20,9,id => state.buildings[id].owner >= 0);
      if (badge >= 0) return ['building',badge];
    }
    const building = closest('building',x,y,quickSeat < 0 ? 13 : 18);
    if (building >= 0) return ['building',building];
    const port = closest('port',x,y,15,id => state.ports[id] >= -1 || tool() === 'port');
    if (port >= 0 && quickSeat < 0) return ['port',port];
    let road = -1, edgeDistance = quickSeat < 0 ? 9 : 14;
    layout.edges.forEach(({a,b},id) => {
      const [ax,ay] = center(layout.vertices[a]), [bx,by] = center(layout.vertices[b]);
      const dx = bx-ax, dy = by-ay;
      const t = Math.max(0,Math.min(1,((x-ax)*dx+(y-ay)*dy)/(dx*dx+dy*dy)));
      const distance = Math.hypot(x-ax-t*dx,y-ay-t*dy);
      if (distance < edgeDistance) { edgeDistance = distance; road = id; }
    });
    if (road >= 0) return ['road',road];
    if (port >= 0) return ['port',port];
    const tile = tileAt(x,y);
    if (tile < 0) return null;
    const [cx,cy] = center(layout.tiles[tile]);
    const number = state.tiles[tile].res !== -1 && Math.abs(x-cx) <= 15 && Math.abs(y-cy+5) <= 12;
    return [number ? 'number' : 'tile',tile];
  }
  function boardPoint(event) {
    const bounds = canvas.getBoundingClientRect();
    return [
      (event.clientX-bounds.left)*canvas.width/bounds.width,
      (event.clientY-bounds.top)*canvas.height/bounds.height
    ];
  }
  function updateQuickTarget(target) {
    if (quickTarget?.[0] === target?.[0] && quickTarget?.[1] === target?.[1]) return;
    quickTarget = target;
    canvas.style.cursor = target ? 'pointer' : '';
    updateQuickTip();
    draw();
  }
  canvas.addEventListener('pointermove',event => {
    if (quickSeat < 0 || placingRobber) return;
    const target = hit(...boardPoint(event));
    updateQuickTarget(target && (target[0] === 'road' || target[0] === 'building') ? target : null);
  });
  canvas.addEventListener('pointerleave',() => updateQuickTarget(null));
  canvas.addEventListener('click',event => {
    const [x,y] = boardPoint(event);
    if (setupView && brush.value !== 'off') { applyTileBrush(tileAt(x,y)); return; }
    if (placingRobber) {
      const tile = closest('tile',x,y,46);
      if (tile >= 0) moveLiveRobber(tile);
      return;
    }
    if (painting()) {
      const kind = tool(), index = closest(kind,x,y,kind === 'tile' || kind === 'robber' ? 49 : 23);
      if (index >= 0) { select(kind,index,true); applyEdit(); }
      return;
    }
    const selected = hit(x,y);
    if (!selected) return;
    const [kind,index] = selected;
    if (quickSeat >= 0 && (kind === 'building' || kind === 'road')) updateQuickTarget(selected);
    if (quickSeat < 0 || (kind !== 'road' && kind !== 'building')) {
      openEditor(kind,index);
      return;
    }
    if (kind === 'road' && state.roads[index] === quickSeat) {
      confirmRemoval(kind,index,costs.Road);
      return;
    }
    const piece = state.buildings[index];
    if (kind === 'building' && piece.owner >= 0 && piece.owner !== quickSeat) {
      openEditor(kind,index);
      return;
    }
    if (kind === 'building' && piece.level === 2) {
      confirmRemoval(kind,index,costs.Settlement.map((count,r) => count+costs.City[r]));
      return;
    }
    const owner = quickSeat;
    const edit = () => {
      select(kind,index);
      get('live-owner').value = owner;
      get('live-kind').value = kind === 'building' && piece.level === 1 ? 2 : 1;
      get('live-pay-build').checked = true;
      applyEdit({observed:true});
    };
    if (kind === 'road' && state.roads[index] >= 0) {
      previewAction('Reassign road','Edge '+(index+1)+' changes to Seat '+(owner+1)+'. No cards change hands.',edit);
    } else edit();
  });
  function confirmRemoval(kind,index,refund) {
    const name = kind === 'road' ? 'road' : 'city';
    const owner = quickSeat;
    previewAction('Remove '+name,'Remove the '+name+' and add '+productionLabel(refund)+' to Seat '+(owner+1)+'’s hand.',
      () => removeQuickPiece(kind,index,refund));
  }
  function removeQuickPiece(kind,index,refund) {
    commit(() => {
      if (kind === 'road') state.roads[index] = -1;
      else state.buildings[index] = {owner:-1,level:0};
      refund.forEach((count,r) => state.hands[quickSeat][r] += count);
    },'Seat '+(quickSeat+1)+' removed a '+(kind === 'road' ? 'road' : 'city')+' and recovered its resources');
    status((kind === 'road' ? 'Road' : 'City')+' removed. Refunded '+productionLabel(refund)+'.');
  }
  function shortfall(owner,cost) {
    return cost.map((count,r) => Math.max(0,count-state.hands[owner][r]));
  }
  function deduct(owner,cost) {
    cost.forEach((count,r) => state.hands[owner][r] -= count);
  }
  function paymentError(kind,index,owner,level,message) {
    if (!popup.open) {
      openEditor(kind,index);
      get('live-owner').value = owner;
      get('live-kind').value = level || 1;
    }
    const error = get('live-payment-status');
    error.textContent = message;
    error.hidden = false;
  }
  function applyEdit({observed = false,free = false,startingResources = null} = {}) {
    const index = location(), kind = tool(), owner = Number(get('live-owner').value);
    if (!collections[kind][index]) return;
    if (kind === 'robber') {
      if (moveLiveRobber(index) && popup.open) popup.close();
      return;
    }
    const level = owner < 0 ? 0 : Number(get('live-kind').value);
    let purchase;
    if (owner >= 0 && !setupView && !free && get('live-pay-build').checked) {
      if (kind === 'road' && state.roads[index] < 0) purchase = 'Road';
      if (kind === 'building') {
        const previous = state.buildings[index];
        if (previous.owner < 0 && level === 1) purchase = 'Settlement';
        if (previous.owner === owner && previous.level === 1 && level === 2) purchase = 'City';
        if (previous.owner < 0 && level === 2) {
          paymentError(kind,index,owner,level,'Place the settlement first, then upgrade it. Uncheck the cost box to record an existing city.');
          return;
        }
      }
    }
    const required = purchase ? costs[purchase] : null;
    const deficit = required ? shortfall(owner,required) : null;
    const missing = deficit ? productionLabel(deficit) : '';
    if (missing && !observed) {
      paymentError(kind,index,owner,level,'Seat '+(owner+1)+' still needs '+missing+'. Uncheck the cost box for a correction or free build.');
      return;
    }
    const payment = required?.map((count,r) => count-deficit[r]);
    commit(() => {
      if (payment) deduct(owner,payment);
      if (startingResources) startingResources.forEach((count,r) => state.hands[owner][r] += count);
      if (kind === 'tile') {
        const res = Number(get('live-terrain').value);
        state.tiles[index] = {res,number:res < 0 ? 0 : Number(get('live-number').value)};
      } else if (kind === 'number') {
        if (state.tiles[index].res !== -1) state.tiles[index].number = Number(get('live-number').value);
      } else if (kind === 'building') {
        state.buildings[index] = {owner,level};
      } else if (kind === 'road') state.roads[index] = owner;
      else if (kind === 'port') state.ports[index] = Number(get('live-port').value);

    },purchase ? 'Seat '+(owner+1)+' built '+(purchase === 'City' ? 'a city' : 'a '+purchase.toLowerCase())
      : kind === 'road' || kind === 'building' ? 'Updated '+(kind === 'road' ? 'road ' : 'intersection ')+(index+1) : null);
    if (popup.open) popup.close();
    const spent = payment ? productionLabel(payment) : '';
    const recorded = purchase ? purchase+' recorded.' : 'Board updated.';
    const gained = productionLabel(startingResources || []);
    status(recorded+(spent ? ' Deducted '+spent+'.' : '')+(missing ? ' Untracked cost: '+missing+'.' : '')+(gained ? ' Starting resources: '+gained+'.' : ''));
  }
  get('live-editor').addEventListener('submit',event => { event.preventDefault(); applyEdit(); });
  get('live-undo').addEventListener('click',() => {
    if (!undo.length) return;
    state = JSON.parse(undo.pop());
    save(); render();
    setRobberMode(false);
    if ((state.followSeat && mode === 'play') || mode === 'lite') setQuickSeat(state.activeSeat);
    status('Last update undone.');
  });
  get('live-clear').addEventListener('click',() => {
    commit(() => {
      const empty = fresh();
      Object.assign(state,{buildings:empty.buildings,roads:empty.roads,hands:empty.hands,dev:empty.dev,rolls:[],activity:[],turn:1,activeSeat:0,awards:{road:-1,army:-1}});
      state.robber = state.tiles.findIndex(tile => tile.res === -1);
    });
    status('Pieces, hands, and rolls cleared.');
  });
  get('live-blank').addEventListener('click',() => {
    commit(() => {
      state.tiles = layout.tiles.map(() => ({res:-2,number:0}));
      state.ports = coast.map(() => -2);
      state.robber = -1;
    });
    select('tile',0);
    status('Terrain and ports cleared. Paint the tiles to match your board.');
  });
  get('live-sample').addEventListener('click',() => {
    commit(() => {
      const sample = fresh();
      state.tiles = sample.tiles;
      state.ports = sample.ports;
      state.robber = sample.robber;
    });
    select('tile',0);
    status('Sample terrain and ports loaded.');
  });
  function randomizedMap() {
    const rng = random(Math.floor(Math.random()*4294967296));
    let randomized, adjacentRed;
    do {
      randomized = board(rng);
      const red = randomized.tiles.filter(tile => tile.number === 6 || tile.number === 8);
      adjacentRed = red.some((tile,i) => red.slice(i+1)
        .some(other => tile.corners.filter(corner => other.corners.includes(corner)).length === 2));
    } while (adjacentRed);
    return {
      tiles:randomized.tiles.map(({res,number}) => ({res,number})),
      ports:portResources(randomized),
      robber:randomized.tiles.findIndex(tile => tile.res === -1)
    };
  }
  get('live-randomize').addEventListener('click',() => {
    commit(() => Object.assign(state,randomizedMap()),'Randomized board terrain, numbers, and ports');
    select('tile',0);
    status('Board randomized. The robber moved to the desert.');
  });
  const resetPopup = get('live-reset-popup');
  get('live-reset-game').addEventListener('click',() => resetPopup.showModal());
  get('live-reset-cancel').addEventListener('click',() => resetPopup.close());
  get('live-reset-confirm').addEventListener('click',() => {
    resetPopup.close();
    get('live-paint').checked = false;
    brush.value = 'off'; updateBrush();
    setRobberMode(false);
    setQuickSeat(-1);
    commit(() => { state = {...fresh(),...randomizedMap()}; });
    positions.setup = positions.play = positions.lite = 0;
    controlsPane.scrollTop = 0;
    boardScale = null;
    resizeBoard();
    boardPane.scrollTo({top:0,left:0});
    select('tile',0);
    status('Game reset with a randomized board. Start with placements or log the first roll.');
  });
  function currentSeven() {
    const roll = state.rolls.at(-1);
    return roll?.total === 7 && roll.turn === state.turn ? roll : null;
  }

  function sevenVictims(roll) {
    const tile = layout.tiles[state.robber];
    if (!roll?.robberResolved || !tile) return [];
    return [...new Set(tile.corners.map(id => state.buildings[id].owner))]
      .filter(owner => owner >= 0 && owner !== roll.owner);
  }

  const syncPopup = get('live-hand-sync-popup');
  const syncFields = RES.map(resource => {
    const label = document.createElement('label'), input = document.createElement('input');
    label.textContent = resource;
    input.type = 'number'; input.min = 0; input.max = 99; input.required = true;
    label.append(input); get('live-hand-sync-fields').append(label);
    return input;
  });
  let syncMode = 'hand';
  function openHandSync(discard = false) {
    syncMode = discard ? 'discard' : 'hand';
    const hand = state.hands[seat()];
    const total = hand.reduce((sum,n) => sum+n,0);
    const required = total > 7 ? Math.floor(total/2) : 0;
    get('live-hand-sync-title').textContent = discard ? 'Record my discard' : 'Sync my hand';
    get('live-hand-sync-note').textContent = discard
      ? 'Enter the '+required+' cards discarded from your '+total+' tracked cards.'
      : 'Enter the five counts you actually have. This updates your hand and refreshes the advice.';
    get('live-hand-sync-apply').textContent = discard ? 'Record discard' : 'Save my hand';
    get('live-hand-sync-error').textContent = '';
    syncFields.forEach((input,r) => {
      input.max = discard ? hand[r] : 99;
      input.value = discard ? 0 : hand[r];
    });
    syncPopup.showModal();
    syncFields[0].focus();
    syncFields[0].select();
  }
  get('live-sync-hand').addEventListener('click',() => openHandSync());
  get('live-seven-discard').addEventListener('click',() => openHandSync(true));
  get('live-seven-robber').addEventListener('click',() => setRobberMode(true));
  get('live-seven-steal').addEventListener('click',() => {
    const roll = currentSeven(), victims = sevenVictims(roll);
    if (victims.length && !roll.stealRecorded) openTrade({player:roll.owner,partner:victims[0],steal:true});
  });
  get('live-hand-sync-close').addEventListener('click',() => syncPopup.close());
  get('live-hand-sync-form').addEventListener('submit',event => {
    event.preventDefault();
    const player = seat(), hand = state.hands[player], values = syncFields.map(input => input.valueAsNumber);
    const discard = syncMode === 'discard', roll = currentSeven();
    if (discard) {
      const total = hand.reduce((sum,n) => sum+n,0), required = total > 7 ? Math.floor(total/2) : 0;
      if (!roll || roll.discardRecorded || values.some((n,r) => n > hand[r]) || values.reduce((sum,n) => sum+n,0) !== required) {
        get('live-hand-sync-error').textContent = 'Enter exactly '+required+' cards from your current hand.';
        return;
      }
    }
    commit(() => {
      state.hands[player] = discard ? hand.map((n,r) => n-values[r]) : values;
      if (discard) roll.discardRecorded = true;
    },discard ? 'Seat '+(player+1)+' recorded their discard' : 'Seat '+(player+1)+' synced their hand');
    syncPopup.close();
    status(discard ? 'Discard recorded.' : 'Hand synced. Advice updated.');
  });
  function payout(total) {
    const production = Array.from({length:state.playerCount},() => RES.map(() => 0));
    if (total === 7) return production;
    layout.tiles.forEach((tile,index) => {
      const spot = state.tiles[index];
      if (index === state.robber || spot.number !== total || spot.res < 0) return;
      tile.corners.forEach(id => {
        const piece = state.buildings[id];
        if (piece.owner >= 0) production[piece.owner][spot.res] += piece.level;
      });
    });
    return production;
  }
  get('live-dice').addEventListener('submit',event => {
    event.preventDefault();
    const total = Number(event.submitter?.value);
    if (!Number.isInteger(total) || total < 2 || total > 12) return;
    const latest = state.rolls.at(-1);
    if (latest?.turn === state.turn) {
      status('Turn '+state.turn+' already has a roll. Use Undo to correct it or Next turn to continue.');
      return;
    }
    const production = payout(total);
    commit(() => {
      production.forEach((gain,owner) => gain.forEach((n,r) => state.hands[owner][r] += n));
      state.phase = 'play';
      state.rolls.push({total,production,owner:state.activeSeat,turn:state.turn});
    },'Seat '+(state.activeSeat+1)+' rolled '+total);
    if (total === 7) { setRobberMode(true); render(); }
  });
  for (let total=2; total<=12; total++) {
    const button = document.createElement('button');
    button.type = 'submit'; button.value = total; button.textContent = total;
    button.setAttribute('aria-label','Log roll of '+total);
    get('live-roll-buttons').append(button);
  }
  const handSelector = get('live-hand-seat'), opponentToggle = get('live-opponent-hands');
  let handSeat = state.seat;
  function seatOptions() {
    for (const id of ['live-seat','live-hand-seat','live-owner','live-active-seat','live-trade-from','live-trade-to']) {
      const select = get(id), previous = Number(select.value);
      const options = colors.slice(0,state.playerCount).map((_,i) => {
        const option = document.createElement('option');
        option.value = i; option.textContent = 'Seat '+(i+1);
        return option;
      });
      if (id === 'live-trade-to') {
        const bank = document.createElement('option'); bank.value = -1; bank.textContent = 'Bank or port'; options.unshift(bank);
      }
      if (id === 'live-owner') {
        const empty = document.createElement('option');
        empty.value = -1; empty.textContent = 'Empty';
        options.push(empty);
      }
      select.replaceChildren(...options);
      select.value = previous < state.playerCount ? previous : 0;
    }
  }
  get('live-opening').addEventListener('change',event => {
    state.opening = event.target.value;
    save();
    render();
  });
  get('live-player-count').addEventListener('change',event => {
    const count = Number(event.target.value);
    if (!Number.isInteger(count) || count < 2 || count > colors.length || count === state.playerCount) return;
    commit(() => {
      const empty = fresh();
      state.playerCount = count;
      state.seat = Math.min(state.seat,count-1);
      state.activeSeat = Math.min(state.activeSeat,count-1);
      for (const piece of state.buildings) if (piece.owner >= count) { piece.owner = -1; piece.level = 0; }
      state.roads = state.roads.map(owner => owner >= count ? -1 : owner);
      state.hands = state.hands.map((hand,i) => i >= count ? empty.hands[i] : hand);
      state.dev = state.dev.map((dev,i) => i >= count ? empty.dev[i] : dev);
    });
    status('Player count updated.');
  });
  handSelector.addEventListener('change',() => { handSeat = Number(handSelector.value); render(); });
  function setOpponentEstimates(enabled) {
    state.useOpponents = enabled;
    if (!state.useOpponents) handSeat = seat();
    save(); render();
  }
  opponentToggle.addEventListener('change',() => setOpponentEstimates(opponentToggle.checked));
  get('live-lite-estimates').addEventListener('change',event => setOpponentEstimates(event.target.checked));
  const handInputs = RES.map((resource,r) => {
    const label = document.createElement('label'), input = document.createElement('input');
    label.textContent = resource;
    input.type = 'number'; input.min = 0; input.step = 1; input.required = true;
    input.addEventListener('change',() => {
      if (input.checkValidity()) commit(() => { state.hands[handSeat][r] = input.valueAsNumber; });
      else input.value = state.hands[handSeat][r];
    });
    label.append(input); get('live-hand').append(label);
    return input;
  });
  for (const [id,key] of [['live-seat','seat'],['live-phase','phase']]) {
    get(id).addEventListener('change',event => {
      state[key] = key === 'seat' ? Number(event.target.value) : event.target.value;
      if (key === 'seat') handSeat = state.seat;
      save(); render();
    });
  }
  let recommendedCard = -1;
  const devInputs = cardNames.map((name,index) => {
    const label = document.createElement('label'), input = document.createElement('input');
    label.textContent = name;
    input.type = 'number'; input.min = 0; input.step = 1; input.required = true;
    input.addEventListener('change',() => {
      if (input.checkValidity()) commit(() => { state.dev[seat()].cards[index] = input.valueAsNumber; });
      else input.value = state.dev[seat()].cards[index];
    });
    label.append(input); get('live-dev-hand').append(label);
    return input;
  });
  function playCard(card,effect) {
    const player = seat(), dev = state.dev[player];
    if (card < 0 || dev.played || !dev.cards[card]) return;
    commit(() => {
      dev.cards[card]--;
      dev.played = true;
      if (card === 0) dev.knights++;
      if (effect) effect(player);
    },'Seat '+(player+1)+' played '+cardNames[card]);
    if (card === 0 && !effect) setRobberMode(true);
    else status(effect ? cardNames[card]+' played. Board and tracked hands updated.' : cardNames[card]+' marked played. Apply its effects to the board and hands.');
  }
  get('live-dev-used').addEventListener('click',() => playCard(recommendedCard));
  function startDevelopmentTurn(player) {
    const dev = state.dev[player];
    dev.played = false;
    dev.pending.forEach((count,i) => dev.cards[i] += count);
    dev.pending.fill(0);
  }
  get('live-new-turn').addEventListener('click',() => commit(() => startDevelopmentTurn(seat())));
  function setActivePlayer(player,advance = false) {
    const seven = currentSeven();
    if (advance && seven && !seven.robberResolved) {
      setRobberMode(true);
      status('Move the robber before starting the next turn.');
      return;
    }
    commit(() => {
      if (advance) {
        state.turn++;
        startDevelopmentTurn(player);
      }
      state.activeSeat = player;
    },advance ? 'Seat '+(player+1)+' started a turn' : null);
    setRobberMode(false);
    if (state.followSeat || mode === 'lite') setQuickSeat(player);
    if (advance) status('Seat '+(player+1)+' is up.');
  }
  get('live-active-seat').addEventListener('change',event => setActivePlayer(Number(event.target.value)));
  get('live-next-turn').addEventListener('click',() => setActivePlayer((state.activeSeat+1)%state.playerCount,true));
  get('live-follow-seat').addEventListener('change',event => {
    state.followSeat = event.target.checked;
    save();
    if (state.followSeat) setQuickSeat(state.activeSeat);
  });
  get('live-buy-active').addEventListener('click',() => buyCard(seat()));

  const tradePopup = get('live-trade-popup');
  const tradeFrom = get('live-trade-from'), tradeTo = get('live-trade-to');
  const tradeFields = ['Gives','Receives'].map(title => {
    const group = document.createElement('fieldset'), legend = document.createElement('legend');
    group.className = 'trade-card-group';
    legend.textContent = title;
    group.append(legend);
    const fields = RES.map(resource => {
      const label = document.createElement('label'), input = document.createElement('input');
      label.textContent = resource;
      input.type='number'; input.min=0; input.max=99; input.step=1; input.value=0; input.required=true;
      label.append(input); group.append(label);
      return input;
    });
    get('live-trade-cards').append(group);
    return fields;
  });
  let recordingSteal = false;
  function updateTradeNote() {
    const from = Number(tradeFrom.value), to = Number(tradeTo.value);
    get('live-trade-note').textContent = recordingSteal ? 'Record the one resource card the roller took from an adjacent opponent.' : to < 0
      ? 'Bank rates for this seat: '+tradeRates(state,from).map((rate,r) => RES[r]+' '+rate+':1').join(' · ')
      : 'Enter what the selected player gives and receives. For a steal or gift, leave one side at zero.';
  }
  tradeFrom.addEventListener('change',updateTradeNote);
  tradeTo.addEventListener('change',updateTradeNote);
  function openTrade({player = state.activeSeat,partner = -1,offer,request,steal = false} = {}) {
    recordingSteal = steal;
    tradeFrom.value=player; tradeTo.value=partner;
    tradeFields.forEach((fields,i) => fields.forEach((input,r) => { input.value = (i ? request : offer)?.[r] ?? 0; }));
    get('live-trade-error').textContent = '';
    updateTradeNote();
    tradePopup.showModal();
  }
  get('live-record-trade').addEventListener('click',() => openTrade());
  get('live-trade-close').addEventListener('click',() => tradePopup.close());
  get('live-trade-form').addEventListener('submit',event => {
    event.preventDefault();
    const from = Number(tradeFrom.value), to = Number(tradeTo.value);
    const [give,receive] = tradeFields.map(fields => fields.map(input => input.valueAsNumber));
    const error = message => { get('live-trade-error').textContent = message; };
    if (from === to) return error('Choose a different trading partner.');
    if (![...give,...receive].some(Boolean)) return error('Enter at least one card to transfer.');
    const roll = recordingSteal ? currentSeven() : null;
    if (recordingSteal && (!roll || roll.stealRecorded || from !== roll.owner || !sevenVictims(roll).includes(to)
        || give.some(Boolean) || receive.reduce((sum,n) => sum+n,0) !== 1)) {
      return error('Choose an adjacent opponent and enter exactly one card received.');
    }
    if (to < 0) {
      const donor = give.findIndex(Boolean), recipient = receive.findIndex(Boolean);
      if (donor < 0 || recipient < 0 || donor === recipient || give.filter(Boolean).length !== 1 ||
          receive.filter(Boolean).length !== 1 || give[donor] !== tradeRates(state,from)[donor]*receive[recipient]) {
        return error('For a bank or port trade, exchange one resource type for another at the displayed rate.');
      }
    }
    for (const [player,cards] of [[from,give],[to,receive]]) {
      if (player !== seat()) continue;
      const missing = productionLabel(shortfall(player,cards));
      if (missing) return error('Your tracked hand is short '+missing+'.');
    }
    const fromMissing = productionLabel(shortfall(from,give));
    const toMissing = to >= 0 ? productionLabel(shortfall(to,receive)) : '';
    const untracked = [fromMissing && 'Seat '+(from+1)+': '+fromMissing,toMissing && 'Seat '+(to+1)+': '+toMissing].filter(Boolean);
    const partner = to < 0 ? 'the bank or port' : 'Seat '+(to+1);
    commit(() => {
      give.forEach((n,r) => state.hands[from][r] = Math.max(0,state.hands[from][r]-n)+receive[r]);
      if (to >= 0) receive.forEach((n,r) => state.hands[to][r] = Math.max(0,state.hands[to][r]-n)+give[r]);
      if (roll) roll.stealRecorded = true;
    },'Seat '+(from+1)+' with '+partner+' · Gave '+(productionLabel(give)||'nothing')+' · Received '+(productionLabel(receive)||'nothing'));
    tradePopup.close();
    status((roll ? 'Steal recorded.' : 'Trade recorded.')+(untracked.length ? ' Untracked cards: '+untracked.join(' · ')+'.' : ''));
  });

  const monopolyPopup = get('live-monopoly-popup');
  let monopolyResource, monopolyFields;
  function openMonopoly(resource) {
    monopolyResource = resource;
    const player = seat();
    get('live-monopoly-note').textContent = 'Enter the actual '+RES[resource].toLowerCase()+' cards each opponent gives you.';
    monopolyFields = state.hands.slice(0,state.playerCount).flatMap((cards,owner) => {
      if (owner === player) return [];
      const label = document.createElement('label'), input = document.createElement('input');
      label.textContent = 'Seat '+(owner+1);
      input.type='number'; input.min=0; input.max=19; input.step=1; input.required=true;
      input.value=state.useOpponents ? cards[resource] : 0;
      label.append(input);
      return [{owner,input,label}];
    });
    get('live-monopoly-counts').replaceChildren(...monopolyFields.map(field => field.label));
    monopolyPopup.showModal();
  }
  get('live-monopoly-cancel').addEventListener('click',() => monopolyPopup.close());
  get('live-monopoly-form').addEventListener('submit',event => {
    event.preventDefault();
    const resource = monopolyResource;
    playCard(3,player => {
      for (const {owner,input} of monopolyFields) {
        const n = input.valueAsNumber;
        state.hands[owner][resource] = Math.max(0,state.hands[owner][resource]-n);
        state.hands[player][resource] += n;
      }
    });
    monopolyPopup.close();
  });

  const preview = get('live-action-preview');
  let pendingAction;
  function previewAction(title,effect,action,label = 'Record after doing this') {
    get('live-action-title').textContent = title;
    get('live-action-effect').textContent = effect;
    get('live-action-confirm').textContent = label;
    pendingAction = action;
    preview.showModal();
  }
  get('live-action-cancel').addEventListener('click',() => preview.close());
  get('live-action-confirm').addEventListener('click',() => {
    const action = pendingAction;
    pendingAction = null;
    preview.close();
    if (action) action();
  });
  function explanation(item) {
    if (item.win || item.winNow) return 'This reaches 10 tracked victory points.';
    if (item.robberMove) return 'Resolve the robber before continuing the turn.';
    if (item.card === 2) return 'This converts a development card into resources for an immediate build.';
    if (item.card === 3) return 'This may unlock a build. Confirm the actual cards received.';
    if (item.card === 0) return 'This reduces opposing production or restores your own.';
    if (item.card === 1) return 'This expands your road network without spending resources.';
    if (item.uncertain) return 'The other player must agree and may have a different hand.';
    if (item.trade) return 'This covers the missing resource for the suggested build.';
    if (item.track) return 'Holding the cards keeps this point-scoring option open.';
    if (item.kind === 'building') return 'This adds a point and improves expected production.';
    if (item.kind === 'road') return 'This opens or extends a route toward another settlement.';
    return 'This gives you another option when a build is out of reach.';
  }
  function recordingEffect(item) {
    if (item.trade) return 'Give '+productionLabel(item.trade.offer)+' and receive '+productionLabel(item.trade.request)+'. The trade form lets you confirm who actually traded.';
    if (item.card === 0) return 'Use one Knight and move the robber to tile '+(item.id+1)+'. Record any steal separately.';
    if (item.card === 1) {
      const planned = freeRoadPlan(state,item.id,seat());
      return 'Use Road Building and place '+planned.map(id => 'edge '+(id+1)).join(' and ')+'. No resource cards are spent.';
    }
    if (item.card === 2) return 'Use Year of Plenty and add '+productionLabel(item.gain)+' to your hand.';
    if (item.card === 3) return 'Use Monopoly. Enter the actual '+RES[item.resource].toLowerCase()+' each opponent handed over.';
    if (item.robberMove) return 'Move the robber to tile '+(item.id+1)+'. Use Record trade for the steal once resolved.';
    if (item.win) return 'Record Seat '+(seat()+1)+' as the winner.';
    if (item.track) return 'Pin the resource requirements in the advice panel. Your hand stays the same.';
    if (item.ready && item.kind) {
      const name = item.free ? item.name : item.name.replace(/^Build /,'');
      const site = item.kind === 'road' ? 'edge ' : 'intersection ';
      const gained = productionLabel(item.startingResources || []);
      return 'Place '+name.toLowerCase()+' at '+site+(item.id+1)+'. '+(item.free ? 'No resource cards are spent.' : 'Deduct '+item.cost+'.')
        +(gained ? ' Add '+gained+' from the second settlement.' : '');
    }
    return 'Deduct one sheep, one wheat, and one ore and add one unidentified development card.';
  }

  function recommendationAction(recommendation) {
    const {name,kind,id,trade,card,ready,free,robberMove,gain,resource,track,win,startingResources} = recommendation;
    if (trade) return ['Record trade',() => openTrade(trade)];
    if (card === 0) return ['Play Knight',() => {
      setRobberMode(false);
      playCard(card,() => { state.robber = id; });
    }];
    if (card === 1) return ['Place free roads',() => playCard(card,player => { for (const edge of freeRoadPlan(state,id,player)) state.roads[edge] = player; })];
    if (card === 2) return ['Take cards',() => playCard(card,player => gain.forEach((n,r) => state.hands[player][r] += n))];
    if (card === 3) return ['Resolve Monopoly',() => openMonopoly(resource)];
    if (robberMove) return ['Move robber',() => moveLiveRobber(id)];
    if (win) return ['Record win',() => {
      commit(() => { state.winner = seat(); },'Seat '+(seat()+1)+' declared victory');
      status('Victory recorded for Seat '+(seat()+1)+'.');
    }];
    if (track) return ['Track goal',() => {
      commit(() => { state.goal = {name:track,player:seat()}; });
      status('Now tracking '+track.toLowerCase()+'.');
    }];
    if (ready && kind) return [free ? 'Place piece' : 'Build now',() => {
      select(kind,id);
      get('live-owner').value = seat();
      get('live-kind').value = name === 'Build city' ? 2 : 1;
      get('live-pay-build').checked = true;
      applyEdit({free,startingResources});
    }];
    return ['Buy card',() => buyCard(seat())];
  }

  let renderedCount;
  const resourceSymbols = ['◆','▦','♧','✦','⛏'];
  const columns = get('live-resource-columns');
  RES.forEach((name,index) => {
    const heading = document.createElement('th'), icon = document.createElement('span');
    heading.scope = 'col';
    icon.className = 'resource-icon resource-icon-'+index;
    icon.setAttribute('aria-hidden','true');
    icon.textContent = resourceSymbols[index];
    heading.append(icon, name);
    columns.append(heading);
  });
  for (const title of ['Resources','Dev cards']) {
    const heading = document.createElement('th');
    heading.scope = 'col'; heading.textContent = title; columns.append(heading);
  }
  const devPopup = get('live-dev-popup');
  let devEdit;
  const devTotal = dev => dev.unknown+[...dev.cards,...dev.pending].reduce((sum,count) => sum+count,0);
  function buyCard(player) {
    const missing = productionLabel(shortfall(player,costs.Development));
    if (missing) {
      status('Seat '+(player+1)+' needs '+missing+' to buy a development card.');
      return;
    }
    if (player === seat()) openDevEditor(player,'buy');
    else recordDevPurchase(player,cardNames.length);
  }
  function recordDevPurchase(player,index) {
    if (shortfall(player,costs.Development).some(Boolean)) return;
    const unknown = index === cardNames.length;
    const name = unknown ? 'an unidentified development card' : cardNames[index];
    commit(() => {
      deduct(player,costs.Development);
      const dev = state.dev[player];
      if (unknown) dev.unknown++;
      else if (index === 4) dev.cards[index]++;
      else dev.pending[index]++;
    },'Seat '+(player+1)+' bought '+name);
    status('Seat '+(player+1)+' bought '+name+'. '+(!unknown && index < 4
      ? 'This card becomes playable on your next turn.'
      : 'Deducted one sheep, wheat, and ore.'));
  }
  function openDevEditor(player,mode) {
    const dev = state.dev[player], unknownIndex = cardNames.length;
    const choices = [...cardNames,'Identify later'].map((name,index) => ({name,index,count:index === unknownIndex ? dev.unknown : dev.cards[index]}));
    if (mode === 'remove') {
      choices[unknownIndex].name = 'Unidentified';
      dev.pending.forEach((count,i) => choices.push({name:cardNames[i]+' (new this turn)',index:unknownIndex+1+i,count}));
    }
    const options = choices.flatMap(({name,index,count}) => {
      if (mode === 'identify' && index === unknownIndex) return [];
      if (mode === 'remove' && !count) return [];
      const option = document.createElement('option');
      option.value = index; option.textContent = name;
      return [option];
    });
    if (!options.length) return;
    devEdit = {player,mode};
    const select = get('live-dev-popup-kind');
    if (mode === 'buy') {
      const prompt = document.createElement('option');
      prompt.value = ''; prompt.textContent = 'Choose the card you drew'; prompt.disabled = true;
      select.replaceChildren(prompt,...options);
      select.value = '';
    } else {
      select.replaceChildren(...options);
      if (mode === 'add' || (mode === 'remove' && dev.unknown)) select.value = unknownIndex;
    }
    const verb = {add:'Add',remove:'Remove',identify:'Identify',buy:'Record purchase of'}[mode];
    get('live-dev-popup-title').textContent = mode === 'buy' ? 'Which development card did you draw?' : verb+' a development card · Seat '+(player+1);
    get('live-dev-popup-apply').textContent = mode === 'buy' ? 'Record purchase' : verb+' card';
    devPopup.showModal();
  }
  get('live-dev-popup-close').addEventListener('click',() => devPopup.close());
  get('live-dev-popup-form').addEventListener('submit',event => {
    event.preventDefault();
    const {player,mode} = devEdit, value = get('live-dev-popup-kind').value;
    const index = Number(value), unknown = index === cardNames.length, pending = index-cardNames.length-1;
    const dev = state.dev[player];
    if (value === '' || !Number.isInteger(index) || index < 0) return;
    if (mode === 'buy') {
      if (index > cardNames.length) return;
      recordDevPurchase(player,index);
    } else {
      if (mode === 'identify' && (!dev.unknown || index >= cardNames.length)) return;
      if (mode === 'remove' && !(pending >= 0 ? dev.pending[pending] : unknown ? dev.unknown : dev.cards[index])) return;
      commit(() => {
        if (mode === 'identify') {
          dev.unknown--;
          dev.cards[index]++;
        } else {
          const change = mode === 'add' ? 1 : -1;
          if (pending >= 0) dev.pending[pending] += change;
          else if (unknown) dev.unknown += change;
          else dev.cards[index] += change;
        }
      });
    }
    devPopup.close();
  });
  get('live-dev-identify').addEventListener('click',() => openDevEditor(seat(),'identify'));
  function trackerButton(text,label,player,key,action,disabled = false) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = text;
    button.setAttribute('aria-label',label+' for Seat '+(player+1));
    button.dataset.trackerKey = player+'-'+key;
    button.disabled = disabled;
    button.addEventListener('click',action);
    return button;
  }
  function counter(name,count,player,key,adjust) {
    const group = document.createElement('div'), value = document.createElement('span');
    group.className = 'resource-counter';
    value.textContent = count;
    group.append(
      trackerButton('−','Remove one '+name,player,key+'-minus',() => adjust(-1),count === 0),
      value,
      trackerButton('+','Add one '+name,player,key+'-plus',() => adjust(1))
    );
    return group;
  }
  function renderLiteHand() {
    const player = state.seat, host = get('live-lite-cards');
    const focused = document.activeElement?.dataset.trackerKey;
    host.replaceChildren(...state.hands[player].map((count,r) => {
      const cell = document.createElement('div'), label = document.createElement('span');
      label.textContent = RES[r];
      cell.append(label,counter(RES[r],count,player,'lite-'+r,change => {
        commit(() => { state.hands[player][r] += change; });
      }));
      return cell;
    }));
    if (focused?.includes('-lite-')) {
      const button = host.querySelector('[data-tracker-key="'+focused+'"]');
      if (button?.disabled) button.parentElement.querySelector('button:last-child')?.focus({preventScroll:true});
      else button?.focus({preventScroll:true});
    }
  }
  function renderResources() {
    const focused = document.activeElement?.dataset.trackerKey;
    const rows = state.hands.slice(0,state.playerCount).map((hand,player) => {
      const row = document.createElement('tr'), name = document.createElement('th');
      const marker = document.createElement('span');
      name.scope = 'row';
      marker.className = 'resource-seat';
      marker.style.setProperty('--seat',colors[player]);
      marker.setAttribute('aria-hidden','true');
      name.append(marker,'Seat '+(player+1)+(player === state.seat ? ' (you)' : ' · est.'));
      row.append(name);
      hand.forEach((count,r) => {
        const cell = document.createElement('td');
        cell.append(counter(RES[r],count,player,r,change => {
          commit(() => { hand[r] += change; });
        }));
        row.append(cell);
      });
      const total = document.createElement('td'), development = document.createElement('td');
      total.textContent = hand.reduce((sum,n) => sum+n,0);
      development.append(
        counter('development card',devTotal(state.dev[player]),player,'dev',change => openDevEditor(player,change < 0 ? 'remove' : 'add')),
        trackerButton('Buy','Buy development card',player,'buy',() => buyCard(player))
      );
      row.append(total,development);
      return row;
    });
    const table = get('live-resource-rows');
    table.replaceChildren(...rows);
    if (focused) {
      const button = table.querySelector('[data-tracker-key="'+focused+'"]');
      if (button?.disabled) button.parentElement.querySelector('button:last-child')?.focus({preventScroll:true});
      else button?.focus({preventScroll:true});
    }
  }
  function render(standing = scores(state)) {
    renderResources();
    if (renderedCount !== state.playerCount) {
      renderedCount = state.playerCount;
      seatOptions();
      renderLegend();
    }
    get('live-player-count').value = state.playerCount;
    get('live-opening').value = state.opening;
    if (handSeat >= state.playerCount) handSeat = state.seat;
    get('live-seat').value = state.seat;
    get('live-active-seat').value = state.activeSeat;
    get('live-follow-seat').checked = state.followSeat;
    const currentRoll = state.rolls.at(-1);
    const rollLabel = currentRoll?.turn === state.turn && currentRoll.owner === state.activeSeat ? ' · Rolled '+currentRoll.total : '';
    get('live-turn-status').textContent = 'Turn '+state.turn+' · Seat '+(state.activeSeat+1)+(state.activeSeat === state.seat ? ' (you)' : '')+rollLabel;
    get('live-buy-active').textContent = 'Buy my dev card';
    get('live-phase').value = state.phase;
    get('live-undo').disabled = !undo.length;
    opponentToggle.checked = state.useOpponents;
    get('live-lite-estimates').checked = state.useOpponents;
    renderLiteHand();
    handSelector.disabled = !state.useOpponents;
    if (!state.useOpponents) handSeat = seat();
    handSelector.value = handSeat;
    handInputs.forEach((input,r) => input.value = state.hands[handSeat][r]);
    get('live-hand-note').textContent = state.useOpponents
      ? 'Opponent hands are estimates from recorded production and actions. Correct counts when you know them.'
      : 'Keep your own hand current. Opponent estimates are off for advice.';
    const dev = state.dev[seat()];
    devInputs.forEach((input,i) => input.value = dev.cards[i]);
    get('live-dev-identify').hidden = !dev.unknown;
    const readiness = dev.played ? 'An action card has been marked played this turn.' : 'One action card can be played this turn.';
    const pendingCards = dev.pending.map((count,i) => count ? count+' '+cardNames[i] : '').filter(Boolean);
    get('live-dev-status').textContent = readiness
      +(pendingCards.length ? ' Available next turn: '+pendingCards.join(', ')+'.' : '')
      +(dev.unknown ? ' Unidentified cards: '+dev.unknown+'. Identify action cards when they become playable.' : '');
    const seven = currentSeven(), sevenPanel = get('live-seven-panel');
    sevenPanel.hidden = !seven;
    if (seven) {
      const handSize = state.hands[state.seat].reduce((sum,n) => sum+n,0);
      get('live-seven-discard').disabled = !!seven.discardRecorded || handSize <= 7;
      get('live-seven-robber').disabled = !!seven.robberResolved;
      const victims = sevenVictims(seven);
      get('live-seven-steal').disabled = !!seven.stealRecorded || !victims.length;
      get('live-seven-note').textContent = seven.robberResolved ? (seven.stealRecorded ? 'Robber move and steal recorded.' : victims.length ? 'Robber moved. Record any steal that happened.' : 'Robber moved. No opponent is adjacent to that tile.')
        : handSize > 7 && !seven.discardRecorded ? 'Discard '+Math.floor(handSize/2)+' cards, then pick the robber tile.'
        : 'Pick the robber’s new tile after resolving discards.';
    }
    const latest = state.rolls.at(-1);
    get('live-last-roll').textContent = !latest ? 'No rolls logged.' : latest.total === 7
      ? 'Rolled 7'+(latest.owner === undefined ? '.' : ' by Seat '+(latest.owner+1)+'.')
      : 'Rolled '+latest.total+(latest.owner === undefined ? '' : ' by Seat '+(latest.owner+1))+' · '+(productionLabel(latest.production[seat()]) || 'No production for your seat');
    get('live-roll-log').replaceChildren(...state.rolls.slice(-12).reverse().map(roll => {
      const li = document.createElement('li');
      li.textContent = (roll.owner === undefined ? '' : 'Seat '+(roll.owner+1)+' · ')+roll.total+' · '+(productionLabel(roll.production[seat()]) || 'No production');
      return li;
    }));
    const rows = standing.visible.map((points,player) => {
      const row = document.createElement('tr'), label = document.createElement('th');
      label.scope = 'row';
      label.textContent = 'Seat '+(player+1)+(player === state.seat ? ' (you)' : '');
      const known = player === state.seat ? state.dev[player].cards[4] : 0;
      const pointsCell = document.createElement('td'), roadCell = document.createElement('td'), armyCell = document.createElement('td');
      pointsCell.textContent = points+known;
      roadCell.textContent = standing.routes[player]+(standing.awards.road === player ? ' · +2 VP' : '');
      armyCell.append(counter('played knight',standing.armies[player],player,'knights',change => {
        commit(() => { state.dev[player].knights += change; });
      }));
      if (standing.awards.army === player) armyCell.append(' +2 VP');
      row.append(label,pointsCell,roadCell,armyCell);
      return row;
    });
    get('live-score-rows').replaceChildren(...rows);
    const ownVP = standing.visible[state.seat]+dev.cards[4];
    const opponents = standing.visible.map((points,player) => ({points,player})).filter(entry => entry.player !== state.seat);
    const leader = opponents.sort((a,b) => b.points-a.points)[0];
    get('live-score-context').textContent = state.winner >= 0
      ? 'Victory recorded for Seat '+(state.winner+1)+'.'
      : 'You have '+ownVP+' tracked VP. Seat '+(leader.player+1)+' leads opponents with '+leader.points+' visible VP.'+(leader.points>=8 ? ' They are within '+Math.max(0,10-leader.points)+' visible points of winning.' : '');
    const goal = state.goal, goalLine = get('live-tracked-goal');
    goalLine.hidden = !goal || goal.player !== state.seat;
    if (!goalLine.hidden) {
      const missing = productionLabel(shortfall(goal.player,costs[goal.name]));
      goalLine.textContent = 'Tracking '+goal.name.toLowerCase()+' · '+(missing ? 'Still need '+missing : 'Resources ready');
    }
    const history = state.activity.slice(-20).reverse().map(({turn,message}) => {
      const li = document.createElement('li');
      li.textContent = 'Turn '+turn+' · '+message;
      return li;
    });
    get('live-activity').replaceChildren(...history);
    const recommendations = advice(state,standing);
    const best = recommendations[0];
    const alternate = best && (recommendations.find(item => item.name !== best.name) || recommendations[1]);
    const ordered = [best,alternate,...recommendations.filter(item => item !== best && item !== alternate)].filter(Boolean);
    get('live-advice-uncertainty').textContent = state.useOpponents
      ? 'Advice can use estimated opponent hands. Confirm the actual cards before trading or playing Monopoly.'
      : 'Advice uses your tracked hand and public board information. Opponent hands are excluded.';
    recommendedCard = recommendations.find(item => item.card !== undefined)?.card ?? -1;
    get('live-dev-used').disabled = recommendedCard < 0;
    get('live-dev-used').textContent = recommendedCard < 0 ? 'Mark card played' : 'Mark '+cardNames[recommendedCard]+' played';
    get('live-new-turn').disabled = !dev.played && !dev.pending.some(Boolean);
    const list = get('live-advice-list');
    list.replaceChildren();
    if (!recommendations.length) list.textContent = state.phase === 'setup'
      ? 'Starting placements are complete or no legal placement remains. Log the first roll to get turn advice.'
      : 'No candidate builds found. Add your pieces and roads to see advice during play.';
    (mode === 'lite' ? ordered.slice(0,2) : ordered).forEach((recommendation,i) => {
      const {name,kind,id,detail,cost} = recommendation;
      const row = document.createElement('div'), description = document.createElement('div');
      const title = document.createElement('strong'), text = document.createElement('p'), button = document.createElement('button');
      row.className = 'advice-item';
      const place = kind === 'road' ? 'edge' : kind === 'robber' ? 'tile' : 'intersection';
      title.textContent = (i === 0 ? 'Best next action · ' : i === 1 ? 'Fallback · ' : '')+name+(kind && !name.startsWith('Play ') && !name.startsWith('Resolve') ? ' · '+place+' '+(id+1) : '');
      text.textContent = detail+' · '+cost;
      if (i < 2) text.textContent += ' '+explanation(recommendation);
      button.type = 'button'; button.textContent = 'Show on board';
      button.addEventListener('click',() => {
        select(kind,id);
        reveal(kind,id);
      });
      description.append(title,text); row.append(description);
      if (kind) row.append(button);
      const [label,action] = recommendationAction(recommendation);
      row.append(trackerButton('Review '+label.toLowerCase(),name,seat(),
        recommendation.ready && kind ? 'advice-build-'+kind+'-'+id : 'advice-action-'+i,
        () => previewAction(name,recordingEffect(recommendation),action,recommendation.track ? 'Pin goal' : undefined)));
      list.append(row);
    });
    syncEditor(painting());
    updateQuickTip();
  }
  function updateQuickTip() {
    const tip = get('live-seat-tip');
    if (quickSeat < 0) {
      tip.textContent = 'Choose a seat below to place pieces with one click.';
      return;
    }
    let action = 'Click a road or intersection.';
    if (quickTarget) {
      const [kind,index] = quickTarget;
      if (kind === 'road') {
        const owner = state.roads[index];
        action = owner === quickSeat ? 'Remove road and refund.' : owner < 0 ? 'Place road.' : 'Reassign road.';
      } else {
        const {owner,level} = state.buildings[index];
        action = owner < 0 ? 'Place settlement.' : owner !== quickSeat ? 'Open intersection editor.'
          : level === 1 ? 'Upgrade to a city.' : 'Remove city and refund.';
      }
    }
    tip.textContent = 'Seat '+(quickSeat+1)+' selected. '+action;
  }
  function setQuickSeat(player) {
    quickSeat = player;
    quickTarget = null;
    canvas.style.cursor = '';
    if (player >= 0) {
      get('live-paint').checked = false;
      brush.value = 'off'; updateBrush();
    }
    [...get('live-legend').children].forEach((button,i) => button.setAttribute('aria-pressed',String(i === player)));
    updateQuickTip();
    draw();
  }
  function renderLegend() {
    const legend = colors.slice(0,state.playerCount).map((color,i) => {
      const entry = document.createElement('button');
      entry.type = 'button';
      entry.style.setProperty('--seat',color);
      entry.textContent = 'Seat '+(i+1);
      entry.addEventListener('click',() => setQuickSeat(quickSeat === i ? -1 : i));
      return entry;
    });
    get('live-legend').replaceChildren(...legend);
    setQuickSeat(quickSeat < state.playerCount ? quickSeat : -1);
  }
  document.addEventListener('keydown',event => {
    if (event.key !== 'Escape' || popup.open || devPopup.open || tradePopup.open || monopolyPopup.open || resetPopup.open || preview.open || syncPopup.open) return;
    if (placingRobber) setRobberMode(false);
    else setQuickSeat(-1);
  });
  makePattern();
  render();
  try {
    const remembered = localStorage.getItem('catanLiveMode');
    if (['setup','play','lite'].includes(remembered)) showMode(remembered);
    if (localStorage.getItem('catanWorkspace') === 'advisor') tabs(true);
  } catch {}
  document.addEventListener('hex-theme-change',draw);
})();
