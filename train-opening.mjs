import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const RESOURCES = { L:0, C:1, S:2, W:3, O:4 };
const PIPS = [0,0,1,2,3,4,5,0,5,4,3,2,1];

export function readCsv(raw) {
  const groups = new Map();
  const [header,...lines] = raw.trim().split(/\r?\n/);
  if (!header.replace(/^\uFEFF/,'').startsWith('gameNum,player,points,me,')) throw new Error('Unexpected CSV schema.');
  for (const line of lines) {
    const row = line.split(','), [id,player,points] = row;
    if (row.length !== 36 || !Number.isInteger(Number(player)) || player === '' || points === '' || !Number.isFinite(Number(points))) {
      throw new Error('Invalid player row for game '+id);
    }
    const tiles = [];
    let harbor = false;
    for (let i=15;i<27;i+=2) {
      const number = Number(row[i]), type = row[i+1];
      if (/^[23][LCWSOG]$/.test(type) && number === 0) { harbor = true; continue; }
      if ((type === 'B' || type === 'D') && number === 0) continue;
      if (!(type in RESOURCES) || !PIPS[number]) throw new Error('Invalid opening tile in game '+id);
      tiles.push({res:RESOURCES[type],number});
    }
    if (!groups.has(id)) groups.set(id,[]);
    groups.get(id).push({id:Number(player),winner:Number(points)>=10,tiles,harbor});
  }
  return [...groups.values()].filter(players => players.length===4 && players.filter(player => player.winner).length===1);
}

function features({tiles,harbor}) {
  const pips = Array(5).fill(0);
  for (const {res,number} of tiles) pips[res] += PIPS[number];
  return [...pips.map(n => n/5),pips.filter(Boolean).length/5,Number(harbor)];
}
function split(games) {
  const shuffled = games.slice();
  let seed = 481612;
  for (let i=shuffled.length-1;i>0;i--) {
    seed = (Math.imul(seed,1664525)+1013904223) >>> 0;
    const j = seed%(i+1);
    [shuffled[i],shuffled[j]] = [shuffled[j],shuffled[i]];
  }
  const testCount = Math.max(2,Math.round(shuffled.length*.2));
  return {test:shuffled.slice(0,testCount),train:shuffled.slice(testCount)};
}
function predict(game,weights) {
  const logits = game.map(player => player.x.reduce((sum,x,j) => sum+x*weights[j],0));
  const peak = Math.max(...logits), exp = logits.map(n => Math.exp(n-peak));
  const total = exp.reduce((sum,n) => sum+n,0);
  return exp.map(n => n/total);
}
function evaluate(games,weights) {
  let correct = 0, loss = 0;
  for (const game of games) {
    const probabilities = predict(game,weights), winner = game.findIndex(player => player.winner);
    correct += Number(probabilities.indexOf(Math.max(...probabilities)) === winner);
    loss -= Math.log(probabilities[winner]);
  }
  return {games:games.length,correct,logLoss:loss/games.length};
}
function fit(games,penalty) {
  const weights = Array(7).fill(0);
  for (let step=0;step<900;step++) {
    const gradient = weights.map(w => penalty*w);
    for (const game of games) {
      const probabilities = predict(game,weights);
      game.forEach(({winner,x},i) => x.forEach((value,j) => {
        gradient[j] += (probabilities[i]-Number(winner))*value/games.length;
      }));
    }
    weights.forEach((_,i) => { weights[i] -= .35*gradient[i]; });
  }
  return weights;
}
export function train(raw) {
  const games = readCsv(raw).map(game => game.map(player => ({winner:player.winner,x:features(player)})));
  if (games.length<20) throw new Error('At least 20 complete games with exactly one winner are required.');
  const {train,test} = split(games);
  const weights = fit(train,.25);
  return {
    schema:1,
    source:'Lumin, My Settlers of Catan Games',
    weights,
    regularization:.25,
    sample:{total:games.length,train:train.length,test:test.length},
    test:evaluate(test,weights),
    uniformLogLoss:Math.log(4)
  };
}
export function browserArtifact(model) {
  return 'globalThis.CatanOpeningFit = '+JSON.stringify(model,null,2)+';\n';
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [input,output] = process.argv.slice(2);
  if (!input || !output) throw new Error('Usage: node train-opening.mjs catanstats.csv trained-opening.js');
  const model = train(readFileSync(input,'utf8'));
  writeFileSync(output,browserArtifact(model));
  console.log(JSON.stringify(model,null,2));
}
