const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const { runInNewContext } = require('node:vm');
const solutions = require('./level-solutions.json');

const html = readFileSync(join(__dirname, '..', 'dist', 'index.html'), 'utf8');
const gameScript = html.match(/<script>([\s\S]*?)<\/script>/)[1];
const engine = gameScript.slice(0, gameScript.indexOf('const $ ='));
const {
  LEVELS, WIDTH, HEIGHT, DIRECTIONS, createState, move, cast, boxAt, indexAt,
  mechanisms, neighbors, canEnter, selectable, cleared, runSignature, replayRun
} = runInNewContext(engine + '\n({ LEVELS, WIDTH, HEIGHT, DIRECTIONS, createState, move, cast, boxAt, indexAt,'
  + ' mechanisms, neighbors, canEnter, selectable, cleared, runSignature, replayRun })');

const level = LEVELS[19];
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

test('A saved run restores resized and pushed boxes and each undo state', () => {
  const stage = LEVELS[1];
  const draft = {
    signature: runSignature(stage),
    actions: [
      { direction: 'right' },
      { direction: 'right' },
      { unit: 'mm', target: 0 },
      { direction: 'right', target: 0 },
      { direction: 'down', target: 1 },
      { direction: 'up', pushSmall: true, target: 0 }
    ],
    target: 0
  };
  const { state, history, actions } = replayRun(stage, draft);
  assert.equal(state.player, indexAt(4, 3));
  assert.equal(boxAt(state, indexAt(4, 2)).unit, 'mm');
  assert.equal(state.stock.mm, 0);
  assert.equal(state.turns, draft.actions.length);
  assert.equal(history.length, actions.length);
  assert.equal(boxAt(history.at(-1), indexAt(4, 3)).unit, 'mm');
  assert.equal(history[2].stock.mm, 1);
  assert.equal(replayRun(LEVELS[0], draft), null);
  assert.equal(replayRun(stage, { ...draft, actions: [{ direction: 'invalid' }] }), null);
});

test('Level 20 extinguishes fire, pushes two cm crates, then sends the rear crate across the bridge', () => {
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
    const targets = selectable(state);
    const nearSmall = targets.some(box => box.unit === 'mm');
    for (const direction of Object.keys(DIRECTIONS)) {
      visit(move(state, direction));
      if (nearSmall) visit(move(state, direction, true));
    }
    for (const box of targets) {
      for (const unit of Object.keys(state.stock)) visit(cast({ ...state, target: box.id }, unit));
    }
  }
  return false;
}

test('Level 20 cannot bypass the fire, bridge, or heavy plate', () => {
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

test('Two-terminal gates physically block exit until both lights are on', () => {
  const layouts = [
    [8, [[5, 2], [6, 2]]],
    [9, [[5, 2], [6, 2], [6, 3]]],
    [21, [[8, 3], [8, 2]]],
    [23, [[8, 4], [8, 3], [8, 2]]]
  ];
  for (const [i, cells] of layouts) {
    const state = createState(LEVELS[i]);
    if (state.tiles.includes('S')) state.tiles[state.tiles.indexOf('S')] = 's';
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
  const state = createState(LEVELS[8]);
  state.player = indexAt(6, 3);
  state.boxes = [[5, 3], [6, 2]].map(([x, y], id) => ({ id, cell: indexAt(x, y), unit: 'kg', bridge: false }));
  state.target = 1;
  const water = cast(state, 'L');
  assert.equal(water.target, 0);
  const powered = cast(water, 'v');
  assert.equal(boxAt(powered, indexAt(6, 2)).unit, 'L');
  assert.equal(boxAt(powered, indexAt(5, 3)).unit, 'v');
});

test('Lessons separate stepping over a millimetre crate, coordinated pushing, and crossing a fence', () => {
  const lessons = [[0, 'mm', 0], [1, 'mm', 0], [2, 'cm', 1], [3, 'mm', 0], [3, 'cm', 0],
    [5, 'L', 0], [6, 'L', 0], [7, 'v', 0], [10, 't', 0], [11, 't', 0]];
  for (const [index, unit, charges] of lessons) {
    const state = createState(LEVELS[index]);
    state.stock[unit] = charges;
    assert.equal(hasSolution(state), false, `Level ${index + 1} should need more than ${charges} ${unit} casts`);
  }
  for (const phase of LEVELS.slice(0, 5)) {
    assert.ok(Object.keys(phase.stock).every(unit => unit === 'mm' || unit === 'cm'));
  }
  const shunting = createState(LEVELS[1]);
  assert.equal(hasSolution(shunting, state => state.boxes.every(box =>
    box.unit !== 'mm' || box.cell === shunting.boxes.find(original => original.id === box.id).cell)), false);
  const fence = createState(LEVELS[3]);
  assert.equal(hasSolution(fence, state => state.boxes.every(box => state.tiles[box.cell] !== 'F')), false);
});

test('A gate linked to two plates stays closed until both matching plates are occupied', () => {
  for (const [i, type, unit] of [[16, 'P', 'kg'], [22, 'H', 't']]) {
    const state = createState(LEVELS[i]);
    const positions = state.tiles.flatMap((tile, cell) => tile === type ? [cell] : []);
    assert.equal(positions.length, 2);
    state.boxes = [{ id: 0, cell: positions[0], unit, bridge: false }];
    assert.equal(terrainReachesExit(state, mechanisms(state)), false);
    state.boxes.push({ id: 1, cell: positions[1], unit, bridge: false });
    assert.equal(terrainReachesExit(state, mechanisms(state)), true);
  }
});

const shortcuts = { U: 'up', R: 'right', D: 'down', L: 'left' };

function recordedRoute(level, index) {
  const label = `Level ${index + 1} (${level.name})`;
  let state = createState(level);
  const states = [state];
  for (const step of solutions[index].split(' ')) {
    const direction = shortcuts[step.toUpperCase()];
    if (direction) {
      state = move(state, direction, step === step.toLowerCase());
    } else {
      const [, unit, x, y] = step.match(/^([A-Za-z]+)(\d+),(\d+)$/);
      const target = selectable(state).find(box => box.cell === indexAt(Number(x), Number(y)));
      assert.ok(target, label + ' has no adjacent spell target for ' + step);
      state = cast({ ...state, target: target.id }, unit);
    }
    assert.ok(state, label + ' has a blocked solution step ' + step);
    states.push(state);
  }
  return states;
}

test('Every published map and recorded solution works through the game engine', () => {
  assert.equal(LEVELS.length, 50);
  assert.equal(LEVELS.length, solutions.length);
  assert.equal(new Set(LEVELS.map(level => level.map.join(''))).size, LEVELS.length);
  assert.equal(new Set(LEVELS.map(level => level.clue)).size, LEVELS.length);
  LEVELS.forEach((level, index) => {
    const label = `Level ${index + 1} (${level.name})`;
    assert.equal(level.map.length, HEIGHT, label);
    assert.ok(level.map.every(row => row.length === WIDTH), label);
    assert.ok(Object.keys(level.stock).length <= 4, label);
    const tiles = level.map.join('');
    assert.equal(tiles.match(/@/g)?.length, 1, label);
    assert.equal(tiles.match(/E/g)?.length, 1, label);
    const route = recordedRoute(level, index);
    if (/[rdDG!]/.test(tiles)) {
      assert.equal(terrainReachesExit(route[0], mechanisms(route[0])), false, label + ' must physically block the exit');
    }
    assert.ok(cleared(route.at(-1)), label + ' must reach the exit');
  });
});

test('The relay, freight bridge and plate handoff cannot lose their required spell charges', () => {
  for (const [index, unit, remaining] of [[26, 't', 0], [33, 'cm', 0], [37, 'L', 0], [40, 'cm', 1]]) {
    const state = createState(LEVELS[index]);
    state.stock[unit] = remaining;
    assert.equal(hasSolution(state), false, `${LEVELS[index].name} must need more ${unit} charges`);
  }
});

test('Levels 25 through 32 keep multiple mechanisms in the same run', () => {
  for (let index = 24; index <= 31; index++) {
    const level = LEVELS[index];
    const state = recordedRoute(level, index).at(-1);
    const devices = mechanisms(state);
    const completed = {
      normal: devices.normalPlates > 0 && devices.normal.size === devices.normalPlates,
      heavy: devices.heavyPlates > 0 && devices.heavy.size === devices.heavyPlates,
      bridge: devices.bridges.size > 0,
      broken: devices.broken,
      fire: state.tiles.includes('f') && !state.tiles.includes('!'),
      power: devices.powered
    };
    const tasks = level.tasks.filter(([, kind]) => kind !== 'exit');
    assert.ok(tasks.length >= 3, level.name);
    for (const [, kind] of tasks) assert.ok(completed[kind], `${level.name} must activate ${kind}`);
    const spent = Object.entries(level.stock).reduce((total, [unit, stock]) => total + stock - state.stock[unit], 0);
    assert.ok(spent >= 4, `${level.name} must show at least four casts in its route`);
  }
});

test('Level 26 needs the player on the far side of the first red plate before weighing it down', () => {
  const route = recordedRoute(LEVELS[25], 25);
  const plate = indexAt(5, 2);
  const firstWeight = route.findIndex(state => mechanisms(state).heavy.has(plate));
  assert.ok(firstWeight > 0);
  const before = route[firstWeight - 1];
  const after = route[firstWeight];
  assert.equal(before.player, indexAt(5, 3));
  assert.equal(boxAt(before, plate).unit, 'mm');
  assert.ok(mechanisms(after).heavy.has(plate));
  assert.equal(mechanisms(after).bridges.size, 0);
  const premature = cast({ ...before, player: indexAt(5, 1), target: boxAt(before, plate).id }, 't');
  assert.ok(premature);
  assert.equal(move(premature, 'down'), null);
  assert.equal(mechanisms(route.at(-1)).heavy.size, 2);
});

test('A voltage crate stays powered inside the gate before it becomes the final weight', () => {
  const level = LEVELS[37];
  const route = recordedRoute(level, 37);
  const inGate = route.find(state => state.boxes.some(box => box.unit === 'v' && state.tiles[box.cell] === 'D'));
  assert.ok(inGate);
  assert.equal(mechanisms(inGate).powered, true);
  assert.equal(mechanisms(route.at(-1)).powered, false);
  assert.match(level.name, /带电过门/);
});

test('The flooded plate becomes load-bearing only after a bridge and a separate crate arrive', () => {
  const route = recordedRoute(LEVELS[46], 46);
  const plate = route[0].tiles.indexOf('P');
  const flooded = route.find(state => mechanisms(state).water.has(plate));
  const bridged = route.find(state => mechanisms(state).bridges.has(plate));
  assert.equal(mechanisms(flooded).normal.size, 0);
  assert.equal(mechanisms(bridged).normal.size, 0);
  assert.ok(mechanisms(route.at(-1)).normal.has(plate));
});
