(() => {
  const { POLICIES, RES, random, play } = HexLab;
  const get = id => document.getElementById(id);
  const keys = ['production','diversity','expansion','balance'];
  const colors = ['#f5c95f','#f28d87','#91b9f7','#dfabef'];
  const terrain = ['#3e7257','#984f3f','#82a665','#c89d50','#667d86'];
  const form = get('setup'), canvas = get('board'), ctx = canvas.getContext('2d');
  form.addEventListener('invalid',event => {
    const group = event.target.closest('details');
    if (group) group.open = true;
  },true);
  let report, replay, replaySeed, timer, cancelled;
  const settingsIds = [...keys,'priority','opening','opponent','games','seed','seating','trials','target','turnLimit','tradeRate','useRobber','usePorts','playerTrading','development','bonuses'];
  try {
    const saved = JSON.parse(localStorage.getItem('hexLabSettings')) || {};
    settingsIds.forEach(id => { if (id in saved) get(id).value = saved[id]; });
  } catch {}
  function saveSettings() {
    try {
      localStorage.setItem('hexLabSettings', JSON.stringify(Object.fromEntries(settingsIds.map(id => [id,get(id).value]))));
    } catch {}
  }
  form.addEventListener('change', event => {
    if (keys.includes(event.target.id) || ['priority','opening'].includes(event.target.id)) get('preset').value = '';
    saveSettings();
  });
  function applyWeights(weights) {
    keys.forEach(key => get(key).value = weights[key]);
    get('priority').value = weights.priority;
    get('opening').value = weights.opening ?? 'classic';
  }
  get('preset').addEventListener('change', event => {
    if (event.target.value) applyWeights(POLICIES[event.target.value]);
  });
  function settings() {
    return {
      target:get('target').valueAsNumber,
      turnLimit:get('turnLimit').valueAsNumber,
      tradeRate:Number(get('tradeRate').value),
      useRobber:get('useRobber').value === 'on',
      usePorts:get('usePorts').value === 'on',
      playerTrading:get('playerTrading').value === 'on',
      development:get('development').value === 'on',
      bonuses:get('bonuses').value === 'on'
    };
  }
  function readWeights() {
    return {...Object.fromEntries(keys.map(key => [key,get(key).valueAsNumber])), priority:get('priority').value, opening:get('opening').value};
  }
  function draw(game, turn) {
    ctx.clearRect(0,0,canvas.width,canvas.height);
    const frame = game.frames[turn];
    const { tiles, vertices, edges, ports } = game.map;
    const boardInk = getComputedStyle(document.documentElement).getPropertyValue('--board-ink').trim() || '#eee0b7';
    const x = v => 360 + v.x * 44;
    const y = v => 285 + v.y * 25.4;
    for (const [index,tile] of tiles.entries()) {
      ctx.beginPath();
      tile.corners.forEach((id,i) => {
        const v = vertices[id];
        if (i === 0) ctx.moveTo(x(v),y(v));
        else ctx.lineTo(x(v),y(v));
      });
      ctx.closePath();
      ctx.fillStyle = terrain[tile.res] || '#aa8b66';
      ctx.fill();
      ctx.strokeStyle = '#172723'; ctx.lineWidth = 2; ctx.stroke();
      ctx.fillStyle = '#14201b';
      ctx.textAlign = 'center';
      ctx.font = 'bold 20px system-ui';
      ctx.fillText(tile.number || '—',x(tile),y(tile)+4);
      ctx.font = '12px system-ui';
      ctx.fillText(RES[tile.res] || 'Desert',x(tile),y(tile)+20);
      if (index === frame.robber) ctx.fillText('●',x(tile),y(tile)-22);
    }
    if (game.portsEnabled) for (const {a,b,resource} of ports) {
      const midX = (x(vertices[a])+x(vertices[b]))/2;
      const midY = (y(vertices[a])+y(vertices[b]))/2;
      const dx = midX-360, dy = midY-285, length = Math.hypot(dx,dy);
      const px = midX+dx/length*27, py = midY+dy/length*27;
      ctx.beginPath(); ctx.moveTo(midX,midY); ctx.lineTo(px,py);
      ctx.strokeStyle = '#d6bc85'; ctx.lineWidth = 2; ctx.stroke();
      ctx.fillStyle = boardInk; ctx.font = 'bold 11px system-ui'; ctx.textAlign = 'center';
      ctx.fillText(resource < 0 ? '3:1' : '2:1 '+RES[resource],px,py+3);
    }
    for (const [index,edge] of edges.entries()) if (frame.roads[index] >= 0) {
      const a = vertices[edge.a], b = vertices[edge.b];
      ctx.beginPath(); ctx.moveTo(x(a),y(a)); ctx.lineTo(x(b),y(b));
      ctx.strokeStyle = '#13201d'; ctx.lineWidth = 10; ctx.stroke();
      ctx.strokeStyle = colors[frame.roads[index]]; ctx.lineWidth = 5; ctx.stroke();
    }
    for (const [index,v] of vertices.entries()) if (frame.buildings[index]) {
      const code = frame.buildings[index] - 1;
      const px = x(v), py = y(v);
      ctx.fillStyle = colors[Math.floor(code/2)]; ctx.strokeStyle = '#13201d'; ctx.lineWidth = 2;
      if (code % 2) {
        ctx.beginPath();
        ctx.moveTo(px,py-10);
        ctx.lineTo(px+9,py+7);
        ctx.lineTo(px-9,py+7);
        ctx.closePath();
        ctx.fill(); ctx.stroke();
      } else {
        ctx.fillRect(px-5.5,py-5.5,11,11);
        ctx.strokeRect(px-5.5,py-5.5,11,11);
      }
    }
    const outcome = game.winner < 0 ? 'Turn cap reached' : 'Seat ' + (game.winner+1) + ' won';
    const turnDetail = turn ? `Seat ${frame.activeSeat+1} rolled ${frame.roll}` : 'Starting placements';
    get('game-detail').textContent = `Seed ${replaySeed} · Turn ${turn}/${game.turns} · ${turnDetail}${turn === game.turns ? ' · ' + outcome : ''}`;
    const bonuses = [
      frame.awards.road >= 0 && 'Longest Road: Seat '+(frame.awards.road+1),
      frame.awards.army >= 0 && 'Largest Army: Seat '+(frame.awards.army+1)
    ].filter(Boolean);
    const activity = [];
    if (frame.stats.portTrades) activity.push(frame.stats.portTrades+' port trades');
    if (frame.stats.playerTrades) activity.push(frame.stats.playerTrades+' player trades');
    if (frame.stats.cardsBought) activity.push(frame.stats.cardsBought+' dev cards bought, '+frame.stats.cardsPlayed+' played');
    get('replay-mechanics').textContent = [...bonuses,...activity].join(' · ');
    get('legend').replaceChildren(...frame.points.map((vp,i) => {
      const item = document.createElement('span');
      item.style.setProperty('--seat',colors[i]);
      item.textContent = `Seat ${i+1}${game.seat === i ? ' (candidate)' : ''} · ${vp} VP · ${frame.hands[i]} cards`;
      return item;
    }));
  }
  function stopReplay() {
    clearInterval(timer);
    timer = null;
    get('play').textContent = 'Play';
  }
  function seek(turn) {
    turn = Math.max(0,Math.min(replay.turns,turn));
    get('turn').value = turn;
    draw(replay,turn);
    get('back').disabled = turn === 0;
    get('forward').disabled = turn === replay.turns;
  }
  function showReplay(game, seed, atEnd = true) {
    stopReplay();
    replay = game;
    replaySeed = seed;
    get('turn').max = game.turns;
    seek(atEnd ? game.turns : 0);
  }
  get('turn').addEventListener('input', () => { stopReplay(); seek(Number(get('turn').value)); });
  for (const [id,offset] of [['back',-1],['forward',1]]) {
    get(id).addEventListener('click', () => { stopReplay(); seek(Number(get('turn').value)+offset); });
  }
  get('play').addEventListener('click', () => {
    if (timer) { stopReplay(); return; }
    if (Number(get('turn').value) === replay.turns) seek(0);
    get('play').textContent = 'Pause';
    timer = setInterval(() => {
      seek(Number(get('turn').value)+1);
      if (Number(get('turn').value) === replay.turns) stopReplay();
    }, 200);
  });
  get('simulate').addEventListener('click', () => {
    if (!form.reportValidity()) return;
    const seed = get('seed').valueAsNumber;
    const seating = get('seating').value;
    const seat = seating === 'all' ? 0 : Number(seating);
    const game = play(seed,readWeights(),POLICIES[get('opponent').value],seat,{...settings(),replay:true});
    showReplay(game,seed,false);
  });
  const helpItems = [...document.querySelectorAll('.setting-help')];
  for (const item of helpItems) {
    item.querySelector('summary').addEventListener('click', () => {
      for (const other of helpItems) if (other !== item) other.open = false;
    });
  }
  document.addEventListener('click', event => {
    if (!event.target.closest('.setting-help')) {
      for (const item of helpItems) item.open = false;
    }
  });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    const item = helpItems.find(help => help.open);
    if (item) {
      item.open = false;
      item.querySelector('summary').focus();
    }
  });
  get('cancel').addEventListener('click', () => { cancelled = true; });
  function seeds(start,count) {
    return Array.from({length:count},(_,i) => (start+i) >>> 0);
  }
  async function evaluate(weights, opponent, sample, seats, rules, label) {
    let wins = 0, totalPoints = 0, caps = 0;
    const activity = {portTrades:0,playerTrades:0,cardsBought:0,cardsPlayed:0,roadAwards:0,armyAwards:0};
    for (let i = 0; i < sample.length; i++) {
      if (cancelled) return null;
      for (const seat of seats) {
        const game = play(sample[i],weights,opponent,seat,rules);
        wins += Number(game.winner === seat);
        caps += Number(game.winner < 0);
        for (const [key,count] of Object.entries(game.stats)) activity[key] += count;
        activity.roadAwards += Number(game.awards.road >= 0);
        activity.armyAwards += Number(game.awards.army >= 0);
        totalPoints += game.points[seat];
      }
      get('status').textContent = `${label} · ${i+1}/${sample.length} seeds`;
      await new Promise(resolve => setTimeout(resolve,0));
    }
    const games = sample.length * seats.length;
    return { weights, games, wins, winRate:wins/games, averageVP:totalPoints/games, caps, activity };
  }
  function render(candidate, baseline) {
    const rows = [['Candidate',candidate],['Opponent self-play',baseline]];
    get('results').replaceChildren(...rows.map(([label,result]) => {
      const row = document.createElement('tr');
      const cells = [label,`${result.wins} / ${result.games}`,(result.winRate*100).toFixed(1)+'%',result.averageVP.toFixed(2),result.caps,
        result.activity.portTrades,result.activity.playerTrades,
        result.activity.cardsBought+' / '+result.activity.cardsPlayed,
        result.activity.roadAwards+' / '+result.activity.armyAwards];
      cells.forEach((value,i) => {
        const cell = document.createElement(i === 0 ? 'th' : 'td');
        if (i === 0) cell.scope = 'row';
        cell.textContent = value;
        row.append(cell);
      });
      return row;
    }));

  }
  function rank(trials) {
    return trials.slice().sort((a,b) => b.wins-a.wins || b.averageVP-a.averageVP);
  }
  function renderTrials(trials) {
    get('trial-details').hidden = !trials.length;
    get('trial-results').replaceChildren(...rank(trials).map((trial,i) => {
      const row = document.createElement('tr');
      const values = [i+1,...keys.map(key => trial.weights[key]),trial.weights.priority,({study:'Research',trained:'Trained'})[trial.weights.opening] ?? 'Classic',`${(trial.winRate*100).toFixed(1)}%`,trial.averageVP.toFixed(2)];
      values.forEach(value => {
        const cell = document.createElement('td');
        cell.textContent = value;
        row.append(cell);
      });
      return row;
    }));
  }
  form.addEventListener('submit',async event => {
    event.preventDefault();
    const search = event.submitter?.id === 'search';
    const count = get('games').valueAsNumber, seed = get('seed').valueAsNumber;
    const profile = get('opponent').value, opponent = POLICIES[profile];
    const seating = get('seating').value, seats = seating === 'all' ? [0,1,2,3] : [Number(seating)];
    const trialCount = get('trials').valueAsNumber, rules = settings();
    let weights = readWeights();
    const inputs = [...form.elements,get('simulate')].filter(input => input.id !== 'cancel');
    const cancel = get('cancel');
    cancelled = false;
    cancel.hidden = false;
    inputs.forEach(input => input.disabled = true);
    get('export').disabled = true;
    try {
      const training = search ? seeds(seed,count) : [];
      const evaluation = seeds(search ? seed+count : seed,count);
      const trials = [];
      if (search) {
        const rng = random(seed ^ 0xa120be7f);
        const options = [weights, opponent];
        for (let i=2; i<trialCount; i++) {
          options.push({
            production:Math.round((0.5+rng()*2.5)*10)/10,
            diversity:Math.round(rng()*90)/10,
            expansion:Math.round(rng()*100)/10,
            balance:Math.round(rng()*80)/10,
            priority:rng()<0.5 ? 'city' : 'settlement',
            opening:['classic','study','trained'][Math.floor(rng()*3)]
          });
        }
        for (const option of options) {
          const trial = await evaluate(option,opponent,training,seats,rules,`Training ${trials.length+1}/${options.length}`);
          if (!trial || cancelled) return;
          trials.push(trial);
        }
        weights = rank(trials)[0].weights;
      }
      const candidate = await evaluate(weights,opponent,evaluation,seats,rules,'Testing candidate');
      if (!candidate || cancelled) return;
      const baseline = await evaluate(opponent,opponent,evaluation,seats,rules,'Testing opponent');
      if (!baseline || cancelled) return;
      if (search) { applyWeights(weights); get('preset').value = ''; saveSettings(); }
      render(candidate,baseline);
      renderTrials(trials);
      const lastSeed = evaluation[evaluation.length-1];
      showReplay(play(lastSeed,weights,opponent,seats[seats.length-1],{...rules,replay:true}),lastSeed);
      report = { ruleset:'hex-lab-5', mode:search ? 'search' : 'benchmark', profile, rules, seats, training, evaluation, trials, candidate, baseline };
      get('result-info').textContent = `${candidate.games} games per policy · ${profile} opponents · ${search ? 'held-out' : 'benchmark'} seed ${evaluation[0]}`;
      get('status').textContent = search ? 'Selected weights loaded into the form.' : 'Benchmark complete.';
    } catch (error) {
      get('status').textContent = 'Experiment failed. ' + error.message;
    } finally {
      inputs.forEach(input => input.disabled = false);
      cancel.hidden = true;
      if (cancelled) get('status').textContent = 'Experiment cancelled.';
      get('export').disabled = !report;
    }
  });
  get('export').addEventListener('click', () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}));
    const link = document.createElement('a');
    link.href = url; link.download = 'catan-ai-experiment.json'; link.click();
    setTimeout(() => URL.revokeObjectURL(url),1000);
  });
  document.addEventListener('hex-theme-change',() => { if (replay) draw(replay,Number(get('turn').value)); });
  const firstSeed = get('seed').valueAsNumber;
  showReplay(play(firstSeed,readWeights(),POLICIES[get('opponent').value],0,{...settings(),replay:true}),firstSeed);
})();
