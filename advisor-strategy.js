(() => {
  const { RES, longestRoad, award, evaluateOpening, trainedOpeningScore, OPENING_STUDY_WEIGHT } = HexLab;
  const cardNames = ['Knight','Road Building','Year of Plenty','Monopoly','Victory Point'];
  const odds = [0,0,1,2,3,4,5,0,5,4,3,2,1];
  const costs = { Settlement:[1,1,1,1,0], City:[0,0,0,2,3], Road:[1,1,0,0,0], Development:[0,0,1,1,1] };

  function productionLabel(cards = []) {
    return cards.map((count,r) => count ? count+' '+RES[r].toLowerCase() : '').filter(Boolean).join(', ');
  }

  function create(layout,coast) {
    const tileIds = new Map(layout.tiles.map((tile,id) => [tile,id]));
    const adjacent = layout.vertices.map(vertex => vertex.tiles.map(tile => tileIds.get(tile)));
    let roadKey, routes;

    function tradeRates(state,player) {
      const ratios = RES.map(() => 4);
      coast.forEach(({a,b},i) => {
        if (state.buildings[a].owner !== player && state.buildings[b].owner !== player) return;
        const port = state.ports[i];
        if (port === -1) ratios.forEach((n,r) => ratios[r] = Math.min(n,3));
        else if (port >= 0) ratios[port] = 2;
      });
      return ratios;
    }

    function freeRoadPlan(state,first,player) {
      if (state.roads[first] >= 0) return [];
      const roads = state.roads.slice();
      roads[first] = player;
      if (roads.filter(owner => owner === player).length >= 15) return [first];
      function canConnect(vertex) {
        const owner = state.buildings[vertex].owner;
        return owner === player || owner < 0 && layout.vertices[vertex].edges.some(edge => roads[edge] === player);
      }
      const anchor = layout.edges[first];
      function continuation(id) {
        const {a,b} = layout.edges[id];
        const targets = [a,b].filter(v => state.buildings[v].owner < 0 && layout.vertices[v].neighbors.every(n => state.buildings[n].owner < 0));
        return Number([a,b].some(v => v === anchor.a || v === anchor.b))*25
          + Math.max(0,...targets.map(v => layout.vertices[v].tiles.reduce((sum,tile) =>
            sum+odds[state.tiles[tileIds.get(tile)].number],0)));
      }
      const choices = layout.edges.map(({a,b},id) => roads[id] < 0 && (canConnect(a) || canConnect(b)) ? id : -1)
        .filter(id => id >= 0).sort((a,b) => continuation(b)-continuation(a));
      return choices.length ? [first,choices[0]] : [first];
    }

    function scores(state) {
      const key = state.playerCount+'|'+state.roads.join(',')+'|'+state.buildings.map(piece => piece.owner).join(',');
      if (key !== roadKey) {
        const roadCounts = Array(state.playerCount).fill(0);
        for (const owner of state.roads) if (owner >= 0 && owner < state.playerCount) roadCounts[owner]++;
        const edges = layout.edges.map((edge,i) => ({...edge,owner:state.roads[i]}));
        routes = roadCounts.map((count,owner) => count>0 && count<=15 ? longestRoad(state.buildings,edges,owner) : 0);
        roadKey = key;
      }
      const armies = state.dev.slice(0,state.playerCount).map(dev => dev.knights);
      const awards = {road:award(routes,5,state.awards.road),army:award(armies,3,state.awards.army)};
      const visible = Array(state.playerCount).fill(0);
      for (const {owner,level} of state.buildings) if (owner >= 0 && owner < state.playerCount) visible[owner] += level;
      for (const owner of Object.values(awards)) if (owner >= 0) visible[owner] += 2;
      return {routes,armies,awards,visible};
    }

    function advice(state,standing) {
      const player = state.seat, setup = state.phase === 'setup', hand = state.hands[player];
      const dev = state.dev[player];
      const ownVP = standing.visible[player]+dev.cards[4];
      const open = id => state.buildings[id].owner < 0 && layout.vertices[id].neighbors.every(n => state.buildings[n].owner < 0);
      const serves = id => layout.vertices[id].edges.some(edge => state.roads[edge] === player);
      const coverage = new Set();
      layout.tiles.forEach((tile,id) => {
        if (tile.corners.some(v => state.buildings[v].owner === player)) coverage.add(state.tiles[id].res);
      });
      const research = setup && (state.opening === 'study' || state.opening === 'trained');
      const startSites = research ? state.buildings.flatMap((piece,id) => piece.owner === player ? [id] : []) : [];
      const startingTiles = startSites.flatMap(id => adjacent[id].map(tile => state.tiles[tile]));
      const harborAt = id => coast.some(({a,b},i) => (a === id || b === id) && state.ports[i] >= -1);
      function score(id,expand = true) {
        const tiles = adjacent[id].filter(t => state.tiles[t].res >= 0);
        const types = new Set(tiles.map(t => state.tiles[t].res));
        const hits = tiles.reduce((sum,t) => sum + (t === state.robber ? 0 : odds[state.tiles[t].number]),0);
        const newTypes = [...types].filter(res => !coverage.has(res));
        if (research && expand) {
          const harbor = harborAt(id) || startSites.some(harborAt);
          const opening = evaluateOpening(startingTiles,tiles.map(tile => state.tiles[tile]),{
            harbor,finish:startSites.length > 0
          });
          const route = opening.plan === 'city' ? 'Ore–wheat city opening' : 'Wood–brick expansion opening';
          const adjustment = state.opening === 'trained' ? trainedOpeningScore(opening.byResource,harbor) : OPENING_STUDY_WEIGHT*opening.score;
          return {hits,newTypes,value:hits+types.size+newTypes.length*2+adjustment,route,harbor};
        }
        return {hits,newTypes,value:hits+(expand ? types.size+newTypes.length*2 : 0)};
      }
      function missing(cost) {
        return costs[cost].map((n,r) => Math.max(0,n-hand[r]));
      }
      const results = [];
      const owned = state.buildings.filter(piece => piece.owner === player);
      const roadCount = state.roads.filter(owner => owner === player).length;
      const startingRoadPending = setup && roadCount < Math.min(2,owned.length);
      const settlements = [];
      const cities = [];
      const roads = [];
      layout.vertices.forEach((_,id) => {
        const piece = state.buildings[id];
        if (open(id) && (setup || serves(id))) settlements.push({id,...score(id)});
        if (piece.owner === player && piece.level === 1) cities.push({id,...score(id,false)});
      });
      if (startingRoadPending) {
        const connections = layout.vertices.flatMap((vertex,id) => {
          if (state.buildings[id].owner !== player || serves(id)) return [];
          return vertex.edges.map(edge => ({id,edge}));
        });
        connections.forEach(({id,edge}) => {
          if (state.roads[edge] >= 0) return;
          const {a,b} = layout.edges[edge], next = a === id ? b : a;
          const targets = [next,...layout.vertices[next].neighbors].filter(open);
          roads.push({id:edge,value:Math.max(0,...targets.map(target => score(target).value))});
        });
      }
      const canExpand = owned.filter(piece => piece.level === 1).length < 5;
      if (!setup && state.roads.filter(owner => owner === player).length < 15) {
        const ownRoads = standing.routes[player];
        const projectedEdges = ownRoads >= 3 ? layout.edges.map((edge,id) => ({...edge,owner:state.roads[id]})) : null;
        function connects(id) {
          const owner = state.buildings[id].owner;
          return owner === player || owner < 0 && serves(id);
        }
        layout.edges.forEach(({a,b},id) => {
          if (state.roads[id] >= 0 || (!connects(a) && !connects(b))) return;
          const targets = [a,b].filter(v => state.buildings[v].owner < 0 && !serves(v));
          const sites = canExpand ? targets.filter(open) : [];
          const direct = Math.max(0,...sites.map(v => score(v).value));
          const future = canExpand ? targets.flatMap(v => layout.vertices[v].edges.filter(edge => edge !== id && state.roads[edge] < 0)
            .map(edge => layout.edges[edge].a === v ? layout.edges[edge].b : layout.edges[edge].a)
            .filter(site => open(site) && !serves(site))) : [];
          let route = ownRoads, bonus = 0;
          if (projectedEdges) {
            projectedEdges[id].owner = player;
            route = longestRoad(state.buildings,projectedEdges,player);
            projectedEdges[id].owner = -1;
            const lengths = standing.routes.map((length,owner) => owner === player ? route : length);
            bonus = Number(standing.awards.road !== player && award(lengths,5,standing.awards.road) === player)*2;
          }
          const followUp = sites.length && costs.Road.every((n,r) => n+costs.Settlement[r] <= hand[r]);
          const value = Math.max(direct,...future.map(site => score(site).value*.5),0);
          if (value > 0 || route > ownRoads) roads.push({id,value,direct,route,bonus,followUp});
        });
      }
      const goals = [];
      function add(items,name,kind,limit,detail,base) {
        items.sort((a,b) => (b.rank ?? b.value)-(a.rank ?? a.value) || a.id-b.id);
        items.slice(0,limit).forEach(item => {
          const points = kind === 'building' ? 1 : item.bonus || 0;
          const goal = {
            name,kind,id:item.id,detail:detail(item),points,
            priority:base+Math.min(item.value,20)+(item.bonus ? 85 : 0)+(item.followUp && ownVP === 9 ? 100 : 0),
            winNow:!setup && points > 0 && ownVP+points >= 10
          };
          if (setup) {
            const startingResources = name === 'Settlement' && owned.length === 1
              ? adjacent[item.id].reduce((cards,id) => {
                  const resource = state.tiles[id].res;
                  if (resource >= 0) cards[resource]++;
                  return cards;
                },RES.map(() => 0))
              : null;
            results.push({...goal,ready:true,free:true,startingResources,cost:'Starting placement'});
          }
          else goals.push(goal);
        });
      }
      if (setup ? owned.length < 2 && !startingRoadPending : canExpand) add(settlements,'Settlement','building',3,item =>
        item.hits+'/36 production per roll'+(item.newTypes.length ? ' · Adds '+item.newTypes.map(r => RES[r]).join(', ') : '')
        +(item.route ? ' · '+item.route : '')+(item.harbor && harborAt(item.id) ? ' · Port access' : ''),70);
      if (!setup && owned.filter(p => p.level === 2).length < 4) add(cities,'City','building',1,item =>
        '+'+item.hits+'/36 production per roll',71);
      roads.forEach(road => { road.rank = road.value+(road.bonus ? 90 : 0)+(road.followUp && ownVP === 9 ? 100 : 0)+(road.route || 0); });
      if (setup ? startingRoadPending : roadCount < 15) add(roads,'Road','road',2,item => {
        if (setup) return 'Extends a starting settlement';
        if (item.bonus) return 'Claims Longest Road for two victory points';
        if (item.followUp && ownVP === 9) return 'Opens a settlement site. Your hand can pay for both builds and reach 10 VP';
        if (item.direct) return 'Opens a legal settlement site';
        return item.route > standing.routes[player] ? 'Extends your longest route to '+item.route+' roads' : 'Extends toward a legal settlement site';
      },48);
      if (setup) return results;
      const pieces = standing.visible[player];
      if (state.winner < 0 && dev.cards[4] > 0 && pieces+dev.cards[4] >= 10) {
        results.push({name:'Reveal Victory Point cards',win:true,priority:200,detail:'Your tracked points and VP cards reach 10.',cost:'Ready now'});
      }
      goals.push({name:'Development',priority:43,detail:'Buy one card from the deck if cards remain.'});
      const ratios = tradeRates(state,player);
      const pointGoals = goals.filter(goal => goal.points > 0).sort((a,b) =>
        Number(b.winNow)-Number(a.winNow) || missing(a.name).reduce((sum,n) => sum+n,0)-missing(b.name).reduce((sum,n) => sum+n,0)
        || b.priority-a.priority);
      const reserved = pointGoals[0];
      const short = reserved ? missing(reserved.name).reduce((sum,n) => sum+n,0) : 0;
      let riskyTrade = false;
      function tradeRisk(partner,offer,request) {
        const vp = standing.visible[partner];
        if (vp < 7) return 0;
        let risk = vp >= 9 ? 14 : vp === 8 ? 8 : 4;
        if (!state.useOpponents) return risk;
        const before = state.hands[partner], after = before.slice();
        after[offer]++; after[request]--;
        const city = state.buildings.some(piece => piece.owner === partner && piece.level === 1)
          && state.buildings.filter(piece => piece.owner === partner && piece.level === 2).length < 4;
        const settlement = state.buildings.filter(piece => piece.owner === partner && piece.level === 1).length < 5
          && layout.vertices.some((vertex,id) => open(id) && vertex.edges.some(edge => state.roads[edge] === partner));
        for (const name of [city && 'City',settlement && 'Settlement'].filter(Boolean)) {
          const shortage = cards => costs[name].reduce((sum,n,r) => sum+Math.max(0,n-cards[r]),0);
          if (shortage(after) < shortage(before)) risk = Math.max(risk,shortage(after) === 0 && vp >= 9 ? 100 : vp >= 8 ? 24 : 10);
        }
        return risk;
      }
      const cardActions = new Map();
      const bundle = (resource,count) => RES.map((_,r) => r===resource ? count : 0);
      const suggestCard = (index,option) => {
        if (dev.played || !dev.cards[index]) return;
        if ((cardActions.get(index)?.priority ?? -Infinity) < option.priority) {
          cardActions.set(index,{...option,card:index,name:'Play '+cardNames[index],cost:'1 development card'});
        }
      };
      for (const goal of goals) {
        const cost = costs[goal.name], deficit = missing(goal.name);
        const need = deficit.reduce((a,b) => a+b,0);
        const otherSpend = reserved && goal !== reserved && short <= 2 && goal.points === 0 && !goal.winNow;
        const reservePenalty = otherSpend ? costs[reserved.name].reduce((sum,n,r) => sum+Math.min(n,cost[r]),0)*(ownVP >= 8 ? 12 : 5) : 0;
        goal.priority += (goal.winNow ? 135 : 0)-reservePenalty;
        if (!need) {
          results.push({...goal,ready:true,name:goal.name === 'Development' ? 'Buy a development card' : 'Build '+goal.name.toLowerCase(),
            cost:productionLabel(cost),priority:goal.priority,detail:goal.winNow ? goal.detail+' · Reaches 10 VP' : goal.detail});
          continue;
        }
        const target = deficit.findIndex(Boolean);
        if (need <= 2) {
          const gain = deficit.slice();
          if (need === 1) {
            const spare = hand.indexOf(Math.min(...hand));
            gain[spare]++;
          }
          suggestCard(2,{...goal,gain,priority:goal.priority+8,
            detail:'Take '+productionLabel(gain)+' from the bank to fund '+goal.name.toLowerCase()+'.'});
        }
        if (need === deficit[target]) {
          if (state.useOpponents) {
            const available = state.hands.slice(0,state.playerCount).reduce((sum,cards,i) => sum+(i === player ? 0 : cards[target]),0);
            if (available >= need) suggestCard(3,{...goal,resource:target,priority:goal.priority+5+Math.min(available,6),
              detail:'Name '+RES[target]+'. Tracked estimates suggest '+available+' available, enough for '+goal.name.toLowerCase()+'.'});
          } else {
            suggestCard(3,{...goal,priority:goal.priority-17,
              detail:'Name '+RES[target]+' if opponents are likely to hold at least '+need+' to fund '+goal.name.toLowerCase()+'.'});
          }
        }
        if (need !== 1) continue;
        const surplus = hand.map((n,r) => n-cost[r]);
        const maritime = RES.map((_,r) => r).filter(r => surplus[r] >= ratios[r]).sort((a,b) => ratios[a]-ratios[b])[0];
        if (maritime !== undefined) results.push({...goal,name:'Trade '+ratios[maritime]+':1 for '+RES[target],
          priority:goal.priority-7-ratios[maritime],trade:{player,offer:bundle(maritime,ratios[maritime]),request:bundle(target,1)},detail:'Give '+ratios[maritime]+' '+RES[maritime].toLowerCase()+' to fund '+goal.name.toLowerCase()+'.',cost:ratios[maritime] < 4 ? 'Port trade' : 'Bank trade'});
        const partners = standing.visible.map((vp,partner) => ({vp,partner})).filter(({partner}) => partner !== player &&
          (!state.useOpponents || state.hands[partner][target] > 0));
        const offers = partners.flatMap(({partner,vp}) => surplus.flatMap((n,donor) => {
          if (n <= 0 || (state.useOpponents && state.hands[partner][donor] > 0)) return [];
          const risk = tradeRisk(partner,donor,target);
          if (!goal.winNow && (risk >= 100 || (!state.useOpponents && vp >= 9))) {
            riskyTrade = true;
            return [];
          }
          return [{partner,vp,donor,risk}];
        })).sort((a,b) => a.risk-b.risk || a.vp-b.vp || a.partner-b.partner);
        const offer = offers[0];
        if (offer) {
          const warning = offer.risk >= 8 ? ' Seat '+(offer.partner+1)+' has '+offer.vp+' visible VP. This may help their next build.' : '';
          results.push({...goal,name:state.useOpponents ? 'Offer Seat '+(offer.partner+1)+' a trade' : 'Ask Seat '+(offer.partner+1)+' for '+RES[target],
            priority:goal.priority-(state.useOpponents ? 4 : 16)-Math.min(offer.risk,35),
            trade:{player,partner:offer.partner,offer:bundle(offer.donor,1),request:bundle(target,1)},uncertain:true,
            detail:'Offer '+RES[offer.donor]+' for '+RES[target]+' to fund '+goal.name.toLowerCase()+'.'+warning,cost:'Requires agreement'});
        }
      }
      if (roads.length && state.roads.filter(owner => owner === player).length < 15) {
        const route = roads.slice().sort((a,b) => b.rank-a.rank)[0];
        suggestCard(1,{kind:'road',id:route.id,priority:61+Math.min(route.value,20)+(route.bonus ? 85 : 0),
          detail:'Start at edge '+(route.id+1)+'. Place up to two connected roads without spending resources.'});
      }
      let robberValue = -Infinity, robberTarget = -1;
      const ownBlock = state.robber >= 0 && layout.tiles[state.robber].corners.some(v => state.buildings[v].owner === player);
      layout.tiles.forEach((tile,index) => {
        if (index === state.robber || state.tiles[index].res < 0) return;
        const value = odds[state.tiles[index].number]*tile.corners.reduce((sum,id) => {
          const piece = state.buildings[id];
          if (piece.owner < 0) return sum;
          return sum+piece.level*(piece.owner === player ? -3 : 1);
        },0);
        if (value > robberValue) { robberValue = value; robberTarget = index; }
      });
      const lastRoll = state.rolls.at(-1);
      const pendingSeven = lastRoll?.total === 7 && lastRoll.turn === state.turn
        && lastRoll.owner === player && !lastRoll.robberResolved;
      if (robberTarget >= 0 && (robberValue > 0 || ownBlock || pendingSeven)) {
        const detail = 'Move the robber to tile '+(robberTarget+1)+(ownBlock ? ' to restore your blocked production.' : ' to block opponent production.');
        if (!pendingSeven) suggestCard(0,{kind:'robber',id:robberTarget,priority:55+Math.max(0,robberValue)+(ownBlock ? 15 : 0),detail});
        if (pendingSeven) {
          results.push({name:'Resolve the robber if you rolled 7',robberMove:true,kind:'robber',id:robberTarget,priority:400,
            detail,cost:'Resolve discards first'});
        }
      }
      results.push(...cardActions.values());
      if (reserved && short && (short <= 2 || ownVP >= 8 || riskyTrade)) {
        results.push({...reserved,name:'Hold cards for '+reserved.name.toLowerCase(),track:reserved.name,
          priority:(ownVP >= 8 ? 96 : 71)+(riskyTrade ? 15 : 0),
          detail:'Keep the resources for '+reserved.name.toLowerCase()+'. Still need '+productionLabel(missing(reserved.name))
            +(riskyTrade ? '. Avoid a trade that could hand a nine-point opponent the last card they need.' : '.'),
          cost:'No cards spent'});
      }
      if (!results.length) {
        const goal = goals.slice().sort((a,b) => b.priority-a.priority)[0];
        results.push({...goal,name:'Save for '+goal.name.toLowerCase(),track:goal.name,detail:'Still needed: '+productionLabel(missing(goal.name)),cost:'Wait for production or a trade'});
      }
      return results.sort((a,b) => b.priority-a.priority).slice(0,8);
    }

    return { advice, scores, freeRoadPlan, tradeRates, productionLabel, costs, cardNames };
  }
  window.HexAdvisorStrategy = {create};
})();
