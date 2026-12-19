import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { act, createGame, view } from '../game.mjs';

const cards = JSON.parse(await readFile(new URL('../assets/cards/cards.json', import.meta.url), 'utf8'));
const chocolate = 'deadly-chocolate';
const adoption = 'adoption-by-a-kind-human';
const medicine = 'vet-medicine';
const meal = 'spoiled-meal';
const bone = 'tasty-bone';
const collie = 'flock-manager';
const dachshund = 'space-time-bender';
const poodle = 'mr-fluff-bomb';
const golden = 'golden-retriever-toddler';
const doberman = 'zero-executor';

// 只固定待判定的牌序和手牌，所有选择都通过玩家实际可见的动作执行。
function setup(top, roles = [collie, dachshund]) {
  const game = createGame(roles.map(character => ({ id: character, name: character, character })), cards, () => 0.5);
  for (const p of game.players) p.hand = p.hand.filter(c => c.id === medicine);
  const first = top.map(id => {
    const index = game.deck.findIndex(c => c.id === id);
    assert.notEqual(index, -1, id);
    return game.deck.splice(index, 1)[0];
  });
  game.deck.unshift(...first);
  return game;
}

function choose(game, type, fields = {}) {
  const actor = game.pending?.actor ?? game.current;
  const move = view(game, actor).actions.find(({ action }) => action.type === type &&
    Object.entries(fields).every(([k, v]) => action[k] === v));
  assert.ok(move, `当前应允许 ${type}，实际判定为 ${game.pending?.type ?? '常规回合'}`);
  act(game, actor, move.action, () => 0.5);
}

test('兽药反制先放回原巧克力，再结算补摸的骨头，成功达标按名次计分', () => {
  const game = setup([chocolate, bone, bone]);
  const [a, b] = game.players;
  a.satiety = b.satiety = 5;
  const original = game.deck[0];
  const initial = game.deck.length;
  choose(game, 'draw');
  assert.equal(game.deck.length, initial - 2);
  assert.equal(game.pending.type, 'chocolate');
  choose(game, 'medicine');
  assert.equal(a.hand.length, 0);
  assert.equal(a.satiety, 5);
  assert.equal(a.status, 'active');
  assert.equal(game.pending.type, 'insert');
  assert.deepEqual(view(game, a.id).actions.map(m => m.action.position),
    Array.from({ length: game.deck.length + 1 }, (_, i) => i));
  choose(game, 'insert', { position: 2 });
  assert.equal(game.deck[2].uid, original.uid);
  assert.equal(a.satiety, 6);
  assert.equal(a.rank, 1);
  assert.equal(a.score, 0);
  choose(game, 'draw', { side: 'top' });
  assert.equal(game.phase, 'round-end');
  assert.deepEqual([a.score, b.score], [15, 13]);
});

test('无兽药也能用补摸的腹泻套餐解巧克力，放回后才扣饱腹值', () => {
  const game = setup([chocolate, meal]);
  const [a] = game.players;
  a.hand = [];
  choose(game, 'draw');
  assert.equal(game.pending.type, 'insert');
  assert.equal(a.satiety, 3);
  choose(game, 'insert', { position: 0 });
  assert.equal(game.deck[0].id, chocolate);
  assert.equal(a.satiety, 2);
  assert.equal(a.status, 'active');
  assert.deepEqual(game.discard.map(c => c.id), [meal]);
});

test('腹泻套餐解巧克力不消耗兽药，仍可选择用兽药抵消减饱腹效果', () => {
  const game = setup([chocolate, meal]);
  const [a] = game.players;
  a.satiety = 1;
  choose(game, 'draw');
  choose(game, 'insert', { position: game.deck.length });
  assert.equal(game.deck.at(-1).id, chocolate);
  assert.equal(a.hand.length, 1);
  assert.equal(game.pending.type, 'spoiled');
  choose(game, 'medicine');
  assert.equal(a.satiety, 1);
  assert.equal(a.hand.length, 0);
});

test('反制失败时巧克力随玩家出局，不进弃牌堆，补摸好食物也不能让该玩家得分', () => {
  const game = setup([chocolate, bone, bone]);
  const [a, b] = game.players;
  a.satiety = b.satiety = 5;
  a.hand = [];
  choose(game, 'draw');
  assert.equal(a.status, 'out');
  assert.equal(a.rank, null);
  assert.ok(![...game.deck, ...game.discard].some(c => c.id === chocolate));
  choose(game, 'draw', { side: 'top' });
  assert.equal(game.phase, 'round-end');
  assert.deepEqual([a.score, b.score], [0, 15]);
});

for (const size of [3, 4]) {
  test(`手牌 ${size} 张时${size === 3 ? '可被收养' : '须把收养牌放回'}`, () => {
    const game = setup([adoption]);
    const [a] = game.players;
    const items = game.deck.filter(c => game.cards[c.id].type === 'item').slice(0, size - 1);
    a.hand.push(...items);
    game.deck = game.deck.filter(c => !items.includes(c));
    choose(game, 'draw');
    if (size === 3) {
      assert.equal(a.rank, 1);
      assert.equal(a.roundPoints, 15);
    } else {
      assert.equal(game.pending.type, 'insert');
      choose(game, 'insert', { position: 1 });
      assert.equal(game.deck[1].id, adoption);
      assert.equal(a.status, 'active');
    }
    assert.equal(a.hand.length, size);
  });
}

test('金毛含住巧克力后，到下个自身回合结束仍未反制才出局', () => {
  const game = setup([chocolate, bone, bone, bone], [golden, collie]);
  const [a] = game.players;
  a.hand = [];
  choose(game, 'draw');
  assert.equal(view(game, a.id).players[0].held, true);
  choose(game, 'pass'); // 放弃巡回猎犬
  choose(game, 'draw'); // 边牧
  assert.equal(game.current, a.id);
  assert.equal(a.status, 'active');
  choose(game, 'draw');
  choose(game, 'pass');
  assert.equal(a.status, 'out');
  assert.equal(a.roundPoints, 0);
});

test('金毛含住第一张巧克力后又摸到第二张，立即出局', () => {
  const game = setup([chocolate, chocolate], [golden, collie, dachshund]);
  game.players[0].hand = [];
  choose(game, 'draw');
  assert.equal(game.players[0].status, 'out');
  assert.equal(game.current, collie);
});

test('泰迪首张巧克力可用护盾，下一次不能重复免死', () => {
  const game = setup([chocolate, bone, bone, bone], [poodle, collie]);
  const [a] = game.players;
  a.hand = [];
  choose(game, 'draw');
  choose(game, 'insert', { position: 1 });
  assert.equal(a.status, 'active');
  assert.equal(a.shield, true);
  choose(game, 'draw'); // 边牧
  choose(game, 'draw'); // 泰迪再次摸到同一张巧克力
  assert.equal(a.status, 'out');
});

test('杜宾死斗优先使巧克力失效，摸牌者不消耗兽药也不额外摸牌', () => {
  const game = setup([chocolate, bone], [collie, doberman]);
  const [a, b] = game.players;
  choose(game, 'draw');
  assert.equal(game.pending.actor, b.id);
  choose(game, 'deathmatch');
  assert.equal(b.satiety, 1);
  assert.equal(game.pending.actor, a.id);
  choose(game, 'insert', { position: 1 });
  assert.equal(a.hand[0].id, medicine);
  assert.equal(a.satiety, 3);
  assert.deepEqual(game.deck.slice(0, 2).map(c => c.id), [bone, chocolate]);
});

test('使坏换到巧克力也要判定，反制放回后才收下补摸牌', () => {
  const game = setup([chocolate], [poodle, collie]);
  const [attacker, target] = game.players;
  const original = game.deck[0];
  const exchange = game.deck.splice(game.deck.findIndex(c => game.cards[c.id].type === 'item'), 1)[0];
  target.hand.push(exchange);
  choose(game, 'mischief', { target: target.id });
  choose(game, 'select-card', { uid: exchange.uid });
  assert.equal(game.pending.type, 'chocolate');
  assert.equal(game.pending.actor, target.id);
  assert.equal(game.pending.extra.uid, exchange.uid);
  assert.deepEqual(target.hand.map(c => c.id), [medicine]);
  choose(game, 'medicine');
  assert.equal(game.pending.type, 'insert');
  assert.deepEqual(target.hand, []);
  choose(game, 'insert', { position: 0 });
  assert.equal(game.deck[0].uid, original.uid);
  assert.deepEqual(target.hand, [exchange]);
  assert.equal(game.current, attacker.id);
  assert.equal(game.pending, null);
});

test('使坏换到收养牌时用交出手牌后的张数判定', () => {
  const game = setup([adoption], [poodle, collie]);
  const [, target] = game.players;
  const items = game.deck.filter(c => game.cards[c.id].type === 'item').slice(0, 3);
  target.hand.push(...items);
  game.deck = game.deck.filter(c => !items.includes(c));
  choose(game, 'mischief', { target: target.id });
  choose(game, 'select-card', { uid: items[0].uid });
  assert.equal(target.hand.length, 3);
  assert.equal(target.rank, 1);
  assert.equal(game.deck[0].uid, items[0].uid);
});

test('补摸腹泻套餐救回后仍可能因饱腹值耗尽出局，巧克力已放回', () => {
  const game = setup([chocolate, meal]);
  const [a] = game.players;
  a.hand = [];
  a.satiety = 1;
  choose(game, 'draw');
  assert.equal(a.status, 'active');
  choose(game, 'insert', { position: 1 });
  assert.equal(game.deck[1].id, chocolate);
  assert.equal(a.satiety, 0);
  assert.equal(a.reason, '饱腹值归零');
  assert.equal(a.roundPoints, 0);
});
