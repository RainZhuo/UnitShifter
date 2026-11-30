const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const { runInNewContext } = require('node:vm');

const html = readFileSync(join(__dirname, '..', 'dist', 'index.html'), 'utf8');
const gameScript = html.match(/<script>([\s\S]*?)<\/script>/)[1];
const engine = gameScript.slice(0, gameScript.indexOf('const $ ='));
const { LEVELS, DIRECTIONS, createState, move, cast, boxAt, indexAt, mechanisms, neighbors, canEnter, selectable, cleared } =
  runInNewContext(engine + '\n({ LEVELS, DIRECTIONS, createState, move, cast, boxAt, indexAt, mechanisms, neighbors, canEnter, selectable, cleared })');

const level = LEVELS[3];
const frontCell = indexAt(4, 4);
const waterCell = indexAt(5, 4);
const plateCell = indexAt(8, 4);

function walk(state, ...directions) {
  for (const direction of directions) {
    const next = move(state, direction);
    assert.ok(next, `Movement ${direction} should work from cell ${state.player}`);
    state = next;
  }
  return state;
}

test('Standing on the exit is the entire victory condition in every level', () => {
  for (const level of LEVELS) {
    const state = createState(level);
    assert.equal(cleared(state), false);
    state.player = state.tiles.indexOf('E');
    assert.equal(cleared(state), true);
  }
});

test('Level 4 extinguishes fire, pushes two cm crates, then sends the rear crate across the bridge', () => {
  const first = cast(walk(createState(level), 'right'), 'cm');
  assert.equal(move(first, 'right'), null, 'One cm crate cannot move the other kg crate');
  const beforeWater = walk(first, 'up', 'up', 'up');
  const quenched = cast(beforeWater, 'L');
  assert.equal(beforeWater.tiles[indexAt(3, 2)], '!');
  assert.equal(quenched.tiles[indexAt(3, 2)], 'f');
  const byFront = walk(quenched, 'down', 'right', 'right', 'right', 'down', 'down');
  assert.equal(byFront.player, waterCell, 'The player can wade before the bridge is built');
  assert.equal(byFront.target, boxAt(byFront, frontCell).id);
  const both = cast(byFront, 'cm');
  assert.equal(both.stock.cm, 0);
  assert.equal(byFront.stock.cm, 1);

  const inPlace = walk(both, 'up', 'up', 'left', 'left', 'left', 'down', 'down');
  const bridge = walk(inPlace, 'right');
  assert.equal(boxAt(bridge, waterCell).bridge, true);
  assert.equal(boxAt(bridge, frontCell).bridge, false);
  assert.equal(canEnter(bridge, bridge.tiles.indexOf('r'), mechanisms(bridge)), false);

  const onBridge = walk(bridge, 'right');
  assert.equal(boxAt(onBridge, waterCell).id, boxAt(bridge, frontCell).id);
  assert.equal(boxAt(onBridge, waterCell).bridge, false);
  assert.ok(mechanisms(onBridge).bridges.has(waterCell));
  const onPlate = walk(onBridge, 'right', 'right', 'right');
  assert.equal(boxAt(onPlate, plateCell).unit, 'cm');
  assert.equal(mechanisms(onPlate).heavy.size, 0);
  const weighted = cast(onPlate, 't');
  assert.ok(mechanisms(weighted).heavy.has(plateCell));
  assert.ok(cleared(walk(weighted, 'up', 'right', 'right', 'down', 'right')));
});

function hasSolution(initial, mayEnterState = () => true) {
  const pending = [initial];
  const visited = new Set();
  function visit(state) {
    if (!state || !mayEnterState(state)) return;
    const boxes = state.boxes.map(({ id, cell, unit, bridge }) => [id, cell, unit, bridge]);
    const key = JSON.stringify([state.player, state.stock, boxes, state.tiles.join('')]);
    if (visited.has(key)) return;
    visited.add(key);
    pending.push(state);
  }
  for (let i = 0; i < pending.length; i++) {
    const state = pending[i];
    if (cleared(state)) return true;
    for (const direction of Object.keys(DIRECTIONS)) visit(move(state, direction));
    for (const box of selectable(state)) {
      for (const unit of Object.keys(state.stock)) visit(cast({ ...state, target: box.id }, unit));
    }
  }
  return false;
}

test('Level 4 cannot bypass the fire, bridge, or heavy plate', () => {
  for (const [unit, charges] of [['L', 0], ['cm', 1], ['t', 0]]) {
    const state = createState(level);
    state.stock[unit] = charges;
    assert.equal(hasSolution(state), false, `Exit must stay unreachable with ${charges} ${unit} charges`);
  }
  assert.equal(hasSolution(createState(level), state => state.boxes.every(box => !box.bridge)), false);
});

function terrainReachesExit(state, devices) {
  const queue = [state.player];
  const visited = new Set(queue);
  for (let i = 0; i < queue.length; i++) {
    if (state.tiles[queue[i]] === 'E') return true;
    for (const cell of neighbors(queue[i])) {
      if (visited.has(cell) || !canEnter(state, cell, devices)) continue;
      visited.add(cell);
      queue.push(cell);
    }
  }
  return false;
}

test('Levels 3 and 5 physically block the exit until both terminal lights are on', () => {
  for (const [i, cells] of [[2, [[5, 3], [6, 3], [7, 3]]], [4, [[10, 4], [10, 3], [10, 2]]]]) {
    const state = createState(LEVELS[i]);
    if (i === 4) state.tiles[state.tiles.indexOf('S')] = 's';
    state.boxes = cells.map(([x, y], id) => ({ id, cell: indexAt(x, y), unit: id ? 'L' : 'v', bridge: false }));
    const full = mechanisms(state);
    assert.equal(full.terminals.length, 2);
    assert.equal(full.power.size, 2);
    assert.equal(terrainReachesExit(state, full), true);
    state.boxes.splice(1, 1);
    const incomplete = mechanisms(state);
    assert.equal(incomplete.power.size, 1);
    assert.equal(terrainReachesExit(state, incomplete), false);
  }
});

test('Casting water moves the target to the adjacent unconverted cargo', () => {
  const state = createState(LEVELS[2]);
  state.player = indexAt(6, 3);
  state.boxes = [[5, 3], [7, 3]].map(([x, y], id) => ({ id, cell: indexAt(x, y), unit: 'kg', bridge: false }));
  state.target = 1;
  const water = cast(state, 'L');
  assert.equal(water.target, 0);
  const powered = cast(water, 'v');
  assert.equal(boxAt(powered, indexAt(7, 3)).unit, 'L');
  assert.equal(boxAt(powered, indexAt(5, 3)).unit, 'v');
});
