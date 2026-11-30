const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const { runInNewContext } = require('node:vm');

const html = readFileSync(join(__dirname, '..', 'dist', 'index.html'), 'utf8');
const gameScript = html.match(/<script>([\s\S]*?)<\/script>/)[1];
const engine = gameScript.slice(0, gameScript.indexOf('const $ ='));
const { LEVELS, createState, move, cast, boxAt, indexAt, mechanisms, cleared } = runInNewContext(
  engine + '\n({ LEVELS, createState, move, cast, boxAt, indexAt, mechanisms, cleared })'
);

const level = LEVELS[3];
const middleCrate = indexAt(4, 3);
const waterCrate = indexAt(6, 3);
const boxUnit = (state, cell) => boxAt(state, cell)?.unit;

function walk(state, ...directions) {
  for (const direction of directions) {
    const next = move(state, direction);
    assert.ok(next, `Movement ${direction} should work from cell ${state.player}`);
    state = next;
  }
  return state;
}

test('Level 4 keeps the water when casting the second cm with automatic selection', () => {
  const first = cast(walk(createState(level), 'right'), 'cm');
  const between = walk(first, 'up', 'up', 'right', 'right', 'right', 'down', 'down');
  assert.equal(between.player, indexAt(5, 3));
  assert.equal(between.target, boxAt(between, waterCrate).id);

  const water = cast(between, 'L');
  assert.equal(water.target, boxAt(water, middleCrate).id);
  const bothCm = cast(water, 'cm');
  assert.equal(boxUnit(bothCm, indexAt(3, 3)), 'cm');
  assert.equal(boxUnit(bothCm, middleCrate), 'cm');
  assert.equal(boxUnit(bothCm, waterCrate), 'L');
  assert.equal(bothCm.stock.cm, 0);
  assert.equal(water.stock.cm, 1);
  assert.equal(boxUnit(water, middleCrate), 'kg');

  const bridge = walk(bothCm, 'up', 'up', 'left', 'left', 'left', 'down', 'down', 'right', 'right');
  assert.equal(boxAt(bridge, waterCrate).bridge, true);
  assert.ok(mechanisms(bridge).water.has(waterCrate));

  const beforePlate = walk(bridge, 'left', 'up', 'up', 'right', 'right', 'right',
    'down', 'down', 'down', 'down', 'down', 'right', 'right', 'up');
  const plate = cast(beforePlate, 't');
  assert.ok(mechanisms(plate).heavy.has(indexAt(8, 4)));
  const exit = walk(plate, 'down', 'left', 'left', 'up', 'up', 'up', 'right', 'right', 'right', 'right');
  assert.ok(cleared(level, exit));
});

test('Level 4 initially selects the untouched crate after approaching from above a water tile', () => {
  const aboveWater = walk(createState(level), 'up', 'up', 'right', 'right', 'right', 'right', 'right', 'down');
  const water = cast(aboveWater, 'L');
  assert.equal(boxUnit(water, waterCrate), 'L');
  const between = walk(water, 'left', 'down');
  assert.equal(between.target, boxAt(between, middleCrate).id);
  assert.equal(boxUnit(cast(between, 'cm'), middleCrate), 'cm');
});
