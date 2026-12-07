(() => {
  const RES = ['Wood', 'Brick', 'Sheep', 'Wheat', 'Ore'];
  const COST = { road:[1,1,0,0,0], settlement:[1,1,1,1,0], city:[0,0,0,2,3], development:[0,0,1,1,1] };
  const BASE = { production:1, diversity:1.5, expansion:1, balance:0, priority:'city' };
  const POLICIES = {
    baseline: BASE,
    growth: { production:1, diversity:4, expansion:5, balance:2, priority:'settlement' },
    study: { ...BASE, opening:'study' },
    trained: { ...BASE, opening:'trained' },
    economy: { production:1.5, diversity:2, expansion:0.5, balance:3, priority:'city' }
  };
  const OPENING_STUDY_WEIGHT = .2;
  const PIPS = [0,0,1,2,3,4,5,0,5,4,3,2,1];
  // The pasted study provides aggregate associations, not training examples.
  // This score uses them as preferences for the two starting settlements.
  function evaluateOpening(priorTiles, newTiles, {harbor = false, finish = false, priority = 'city'} = {}) {
    const byResource = RES.map(() => 0);
    for (const tile of [...priorTiles,...newTiles]) {
      if (tile.res >= 0) byResource[tile.res] += PIPS[tile.number] || 0;
    }
    const [wood,brick,wool,grain,ore] = byResource;
    const pips = byResource.reduce((sum,n) => sum+n,0);
    const coverage = [wood,brick,wool,grain,ore].reduce((sum,n,r) =>
      sum+(n ? [5.5,2.6,.35,.8,7.3][r] : 0),0);
    const cityShare = pips ? (ore+grain)/pips : 0;
    const roadShare = pips ? (wood+brick)/pips : 0;
    const cityLean = Math.min(1,cityShare*2)*(priority === 'city' ? 7.2 : 5.4);
    const roadLean = Math.min(1,roadShare*2)*(priority === 'settlement' ? 5.5 : 3.4);
    const score = coverage*(finish ? 1 : .65)+Math.max(cityLean,roadLean)+pips*.45
      +(harbor ? 4.3 : 0)+(byResource.every(Boolean) ? 2.8 : 0);
    return {score,byResource,pips,plan:cityLean >= roadLean ? 'city' : 'settlement'};
  }
  function trainedOpeningScore(byResource,harbor) {
    const fit = globalThis.CatanOpeningFit;
    if (!fit || fit.schema !== 1) return 0;
    const features = [...byResource.map(n => n/5),byResource.filter(Boolean).length/5,Number(harbor)];
    return 3*features.reduce((sum,value,i) => sum+value*fit.weights[i],0);
  }
  function random(seed) {
    let state = seed >>> 0;
    return () => {
      state = (Math.imul(1664525, state) + 1013904223) >>> 0;
      return state / 4294967296;
    };
  }
  function shuffle(values, rng) {
    for (let i = values.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [values[i], values[j]] = [values[j], values[i]];
    }
    return values;
  }
  function board(rng) {
    const resources = shuffle([0,0,0,0,1,1,1,2,2,2,2,3,3,3,3,4,4,4,-1], rng);
    const numbers = shuffle([2,3,3,4,4,5,5,6,6,8,8,9,9,10,10,11,11,12], rng);
    const tiles = [], vertices = [], edges = [];
    const locations = new Map(), links = new Map();
    for (let r = -2; r <= 2; r++) for (let q = -2; q <= 2; q++) {
      if (Math.abs(q + r) > 2) continue;
      const x = 2*q+r, y = 3*r;
      const res = resources.pop();
      const tile = { x, y, res, number: res < 0 ? 0 : numbers.pop(), corners:[] };
      for (const [dx,dy] of [[0,-2],[1,-1],[1,1],[0,2],[-1,1],[-1,-1]]) {
        const key = [x+dx,y+dy].join(',');
        if (!locations.has(key)) {
          locations.set(key, vertices.length);
          vertices.push({ x:x+dx, y:y+dy, tiles:[], neighbors:[], edges:[], owner:-1, level:0 });
        }
        const id = locations.get(key);
        vertices[id].tiles.push(tile);
        tile.corners.push(id);
      }
      tile.corners.forEach((a,i) => {
        const b = tile.corners[(i+1)%6], key = [Math.min(a,b), Math.max(a,b)].join(',');
        if (links.has(key)) return;
        links.set(key, edges.length);
        vertices[a].neighbors.push(b); vertices[b].neighbors.push(a);
        vertices[a].edges.push(edges.length); vertices[b].edges.push(edges.length);
        edges.push({ a, b, owner:-1 });
      });
      tiles.push(tile);
    }
    const coast = edges.filter(({a,b}) => vertices[a].tiles.filter(tile => tile.corners.includes(b)).length === 1);
    const angle = ({a,b}) => Math.atan2(vertices[a].y+vertices[b].y,vertices[a].x+vertices[b].x);
    coast.sort((a,b) => angle(a)-angle(b));
    const types = shuffle([-1,-1,-1,-1,0,1,2,3,4],rng);
    const ports = types.map((resource,i) => {
      const {a,b} = coast[Math.floor(i*coast.length/types.length)];
      return {a,b,resource};
    });
    return { tiles, vertices, edges, ports };
  }
  function longestRoad(vertices, edges, owner) {
    const owned = edges.filter(edge => edge.owner === owner);
    const adjacency = vertices.map(() => []);
    owned.forEach(({a,b},i) => {
      adjacency[a].push({next:b,bit:1<<i});
      adjacency[b].push({next:a,bit:1<<i});
    });
    function walk(vertex,used) {
      if (used && vertices[vertex].owner >= 0 && vertices[vertex].owner !== owner) return 0;
      let length = 0;
      for (const {next,bit} of adjacency[vertex]) {
        if (!(used & bit)) length = Math.max(length,1+walk(next,used|bit));
      }
      return length;
    }
    return adjacency.reduce((longest,links,id) => links.length ? Math.max(longest,walk(id,0)) : longest,0);
  }
  function award(lengths, minimum, incumbent) {
    const high = Math.max(...lengths);
    if (high < minimum) return -1;
    if (lengths[incumbent] === high) return incumbent;
    const leaders = lengths.map((length,id) => length === high ? id : -1).filter(id => id >= 0);
    return leaders.length === 1 ? leaders[0] : -1;
  }
  function play(seed, candidate, opponents, seat, settings = {}) {
    const {target = 10, turnLimit = 400, tradeRate = 4, useRobber = true, usePorts = true, playerTrading = true, development = true, bonuses = true, replay = false} = settings;
    const rng = random(seed ^ 0x5a17d3c1), dice = random(seed ^ 0x83e2bd4f), map = board(random(seed));
    const { tiles, vertices, edges, ports } = map;
    const harborVertices = new Set(ports.flatMap(({a,b}) => [vertices[a],vertices[b]]));
    const players = Array.from({length:4}, (_,i) => ({
      id:i, weights:i === seat ? candidate : opponents, hand:[0,0,0,0,0], vp:0, roads:0, towns:0, cities:0, access:new Set(), cards:[], knights:0, hiddenVP:0
    }));
    const bank = [19,19,19,19,19];
    let robber = tiles.find(tile => tile.res < 0);
    const frames = [];
    const deck = development ? shuffle([
      ...Array(14).fill('Knight'), ...Array(5).fill('Victory Point'),
      ...Array(2).fill('Road Building'), ...Array(2).fill('Year of Plenty'), ...Array(2).fill('Monopoly')
    ],random(seed ^ 0x6eb4a901)) : [];
    const stats = {portTrades:0,playerTrades:0,cardsBought:0,cardsPlayed:0};
    const awards = {road:-1,army:-1};
    let roadChanged = false, turns = 0;
    const totalPoints = p => p.vp+p.hiddenVP+2*Number(awards.road === p.id)+2*Number(awards.army === p.id);
    function refreshRoad() {
      if (bonuses && roadChanged) awards.road = award(players.map(p => longestRoad(vertices,edges,p.id)),5,awards.road);
      roadChanged = false;
    }
    const legal = v => v.owner < 0 && v.neighbors.every(n => vertices[n].owner < 0);
    const gain = (p,r) => { if (bank[r]) { bank[r]--; p.hand[r]++; } };
    const spend = (p,r,n) => { p.hand[r] -= n; bank[r] += n; };
    function value(p,v) {
      const types = new Set(v.tiles.filter(t => t.res >= 0).map(t => t.res));
      const newTypes = p.weights.balance ? [...types].filter(type => !p.access.has(type)).length : 0;
      return (p.weights.balance || 0) * newTypes + p.weights.production * v.tiles.reduce((sum,t) => sum + PIPS[t.number],0)
        + p.weights.diversity * types.size
        + p.weights.expansion * (v.neighbors.length - 2)
        + (usePorts && harborVertices.has(v) ? 1.25 : 0);
    }
    function best(items, score) {
      let selected, max = -Infinity;
      for (const item of items) {
        const current = score(item);
        if (current > max) { max = current; selected = item; }
      }
      return selected;
    }
    function settle(p,v) {
      v.owner = p.id;
      v.level = 1;
      p.vp++;
      p.towns++;
      roadChanged = true;
      for (const tile of v.tiles) if (tile.res >= 0) p.access.add(tile.res);
    }
    function road(p,e) { e.owner = p.id; p.roads++; roadChanged = true; }
    function nextVertex(e,v) { return vertices[e.a] === v ? vertices[e.b] : vertices[e.a]; }
    function reachScore(p,v) {
      if (v.owner >= 0 && v.owner !== p.id) return -1;
      const future = v.neighbors.filter(n => legal(vertices[n])).map(n => value(p,vertices[n]));
      const direct = legal(v) ? value(p,v) : 0;
      return Math.max(direct, ...future.map(score => score * 0.55));
    }
    function openingValue(p,v) {
      if (p.weights.opening !== 'study' && p.weights.opening !== 'trained') return value(p,v);
      const placed = vertices.filter(vertex => vertex.owner === p.id);
      const harbor = usePorts && (harborVertices.has(v) || placed.some(vertex => harborVertices.has(vertex)));
      const result = evaluateOpening(placed.flatMap(vertex => vertex.tiles),v.tiles,{
        harbor,
        finish:placed.length > 0,
        priority:p.weights.priority
      });
      const bonus = p.weights.opening === 'trained' ? trainedOpeningScore(result.byResource,harbor) : OPENING_STUDY_WEIGHT*result.score;
      return value(p,v)+bonus;
    }
    for (const i of [0,1,2,3,3,2,1,0]) {
      const p = players[i], v = best(vertices.filter(legal), v => openingValue(p,v));
      settle(p,v);
      const edge = best(v.edges.map(n => edges[n]).filter(e => e.owner < 0), e => reachScore(p,nextVertex(e,v)));
      road(p,edge);
      if (p.towns === 2) for (const tile of v.tiles) if (tile.res >= 0) gain(p,tile.res);
    }
    function rates(p) {
      const base = tradeRate || Infinity;
      const result = RES.map(() => base);
      if (!tradeRate || !usePorts) return result;
      for (const port of ports) {
        if (vertices[port.a].owner !== p.id && vertices[port.b].owner !== p.id) continue;
        if (port.resource < 0) result.forEach((rate,r) => result[r] = Math.min(rate,3));
        else result[port.resource] = Math.min(result[port.resource],2);
      }
      return result;
    }
    function afford(p,cost) {
      const hands = players.map(player => player.hand.slice()), hand = hands[p.id];
      const available = bank.slice(), ratios = rates(p);
      let domestic = 0, maritime = 0;
      for (let r = 0; r < RES.length; r++) {
        while (hand[r] < cost[r]) {
          let exchanged = false;
          if (playerTrading) {
            for (let donor = 0; donor < RES.length && !exchanged; donor++) {
              if (hand[donor] <= cost[donor]) continue;
              const partner = players.find(other => {
                if (other.id === p.id) return false;
                const supply = hands[other.id];
                const goal = other.weights.priority === 'settlement' ? COST.settlement : COST.city;
                return supply[r] > Math.max(1,goal[r]) && supply[donor] < Math.max(1,goal[donor]);
              });
              if (partner) {
                hands[partner.id][r]--; hands[partner.id][donor]++;
                hand[r]++; hand[donor]--; domestic++; exchanged = true;
              }
            }
          }
          if (exchanged) continue;
          const donors = RES.map((_,i) => i).filter(i => hand[i]-cost[i] >= ratios[i]);
          const donor = best(donors,i => -ratios[i]);
          if (donor === undefined || !available[r]) return false;
          const rate = ratios[donor];
          hand[donor] -= rate; available[donor] += rate; hand[r]++; available[r]--;
          if (rate < tradeRate) maritime++;
        }
      }
      players.forEach(player => player.hand = hands[player.id]);
      for (let r = 0; r < RES.length; r++) {
        hand[r] -= cost[r]; bank[r] = available[r] + cost[r];
      }
      stats.playerTrades += domestic;
      stats.portTrades += maritime;
      return true;
    }
    function rollSeven(p) {
      for (const other of players) {
        const total = other.hand.reduce((a,b) => a+b,0);
        if (total <= 7) continue;
        for (let i = 0; i < Math.floor(total/2); i++) {
          spend(other,other.hand.indexOf(Math.max(...other.hand)),1);
        }
      }
      moveRobber(p);
    }
    function moveRobber(p) {
      robber = best(tiles.filter(t => t !== robber), t => PIPS[t.number] * t.corners.reduce((sum,n) => {
        const v = vertices[n];
        return sum + v.level * (v.owner === p.id ? -2 : 1);
      },0));
      const victim = robber.corners.map(n => vertices[n].owner)
        .find(id => id >= 0 && id !== p.id && players[id].hand.some(Boolean));
      if (victim !== undefined) {
        const cards = players[victim].hand.flatMap((count,r) => Array(count).fill(r));
        const resource = cards[Math.floor(rng() * cards.length)];
        players[victim].hand[resource]--; p.hand[resource]++;
      }
    }
    function roadChoice(p,includeNetwork) {
      if (p.roads >= 15) return;
      const choices = [];
      for (const v of vertices) {
        if (v.owner !== p.id && (v.owner >= 0 || !v.edges.some(e => edges[e].owner === p.id))) continue;
        for (const id of v.edges) {
          const edge = edges[id], next = nextVertex(edge,v);
          if (edge.owner >= 0 || (next.owner >= 0 && next.owner !== p.id)) continue;
          const reach = reachScore(p,next);
          if (reach > 0 && !next.edges.some(e => edges[e].owner === p.id)) choices.push({edge,score:reach});
          else if (includeNetwork) choices.push({edge,score:0});
        }
      }
      return best(choices,choice => choice.score)?.edge;
    }
    function buyDevelopment(p) {
      if (!deck.length || !afford(p,COST.development)) return false;
      const type = deck.pop();
      p.cards.push({type,bought:turns,played:false});
      if (type === 'Victory Point') p.hiddenVP++;
      stats.cardsBought++;
      return true;
    }
    function playDevelopment(p) {
      const card = p.cards.find(item => !item.played && item.bought < turns && (
        (item.type === 'Knight' && (bonuses || useRobber))
        || (item.type === 'Road Building' && roadChoice(p,true))
        || (item.type === 'Year of Plenty' && bank.some(Boolean))
        || (item.type === 'Monopoly' && RES.some((_,r) => players.some(other => other.id !== p.id && other.hand[r] > 0)))
      ));
      if (!card) return;
      card.played = true;
      stats.cardsPlayed++;
      if (card.type === 'Knight') {
        p.knights++;
        if (useRobber) moveRobber(p);
        if (bonuses) awards.army = award(players.map(player => player.knights),3,awards.army);
      } else if (card.type === 'Road Building') {
        for (let i=0; i<2; i++) {
          const edge = roadChoice(p,true);
          if (!edge) break;
          road(p,edge);
          refreshRoad();
          if (totalPoints(p) >= target) break;
        }
      } else if (card.type === 'Year of Plenty') {
        const goal = p.weights.priority === 'settlement' ? COST.settlement : COST.city;
        for (let i=0; i<2; i++) {
          const resource = best(RES.map((_,r) => r).filter(r => bank[r] > 0),r => goal[r]-p.hand[r]);
          if (resource !== undefined) gain(p,resource);
        }
      } else {
        const resource = best(RES.map((_,r) => r),r => players.reduce((sum,other) => sum+(other.id === p.id ? 0 : other.hand[r]),0));
        for (const other of players) if (other.id !== p.id) {
          p.hand[resource] += other.hand[resource];
          other.hand[resource] = 0;
        }
      }
    }
    function build(p) {
      for (let action = 0; action < 8 && totalPoints(p) < target; action++) {
        const city = p.cities < 4 && best(vertices.filter(v => v.owner === p.id && v.level === 1), v => value(p,v));
        const town = p.towns < 5 && best(vertices.filter(v => legal(v) && v.edges.some(e => edges[e].owner === p.id)), v => value(p,v));
        if (p.weights.priority === 'settlement' && town && afford(p,COST.settlement)) {
          settle(p,town);
        } else if (city && afford(p,COST.city)) {
          city.level++; p.cities++; p.towns--; p.vp++;
        } else if (town && afford(p,COST.settlement)) {
          settle(p,town);
        } else {
          const edge = !town && roadChoice(p,false);
          if (edge && afford(p,COST.road)) road(p,edge);
          else if (!buyDevelopment(p)) {
            const bonusRoad = bonuses && awards.road !== p.id && roadChoice(p,true);
            if (!bonusRoad || !afford(p,COST.road)) break;
            road(p,bonusRoad);
          }
        }
        refreshRoad();
      }
    }
    let winner = -1;
    function record(roll, activeSeat) {
      if (!replay) return;
      frames.push({
        roll, activeSeat, robber:tiles.indexOf(robber),
        buildings:vertices.map(v => v.owner < 0 ? 0 : v.owner*2+v.level),
        roads:edges.map(e => e.owner),
        points:players.map(totalPoints),
        awards:{...awards}, stats:{...stats},
        hands:players.map(p => p.hand.reduce((sum,n) => sum+n,0))
      });
    }
    refreshRoad();
    record(null,null);
    while (turns < turnLimit && winner < 0) {
      const p = players[turns % 4];
      const roll = 2 + Math.floor(dice()*6) + Math.floor(dice()*6);
      if (roll === 7 && useRobber) rollSeven(p);
      else {
        const claims = Array.from({length:5}, () => [0,0,0,0]);
        for (const tile of tiles) if (tile.number === roll && tile !== robber) {
          for (const id of tile.corners) {
            const v = vertices[id];
            if (v.owner >= 0) claims[tile.res][v.owner] += v.level;
          }
        }
        claims.forEach((counts,r) => {
          const recipients = counts.filter(Boolean).length;
          if (recipients > 1 && counts.reduce((a,b) => a+b,0) > bank[r]) return;
          counts.forEach((n,id) => { for (let i=0; i<n; i++) gain(players[id],r); });
        });
      }
      if (totalPoints(p) < target) playDevelopment(p);
      build(p);
      if (totalPoints(p) >= target) winner = p.id;
      turns++;
      record(roll,p.id);
    }
    return { map, winner, turns, points:players.map(totalPoints), seat, bank, frames,
      awards, stats, portsEnabled:usePorts, hands:players.map(p => p.hand) };

  }
  globalThis.HexLab = { BASE, POLICIES, RES, random, board, play, longestRoad, award, evaluateOpening, trainedOpeningScore, OPENING_STUDY_WEIGHT };
})();
