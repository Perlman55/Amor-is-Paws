import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { act, createGame } from '../game.mjs';

const cards = JSON.parse(await readFile(new URL('../assets/cards/cards.json', import.meta.url), 'utf8'));
const roles = ['flock-manager', 'space-time-bender', 'mr-fluff-bomb', 'golden-retriever-toddler', 'zero-executor'];
const chocolate = 'deadly-chocolate';

// Counts in order for 2, 3, 4 and 5 seats, independently of the production formula.
const counts = {
  'tasty-bone': [8, 10, 12, 14],
  'closed-restaurant': [4, 6, 8, 10],
  'spoiled-meal': [4, 6, 8, 10],
  'kind-humans-tickle-control': [5, 6, 7, 8],
  'picky-eater': [2, 3, 4, 5],
  'house-wrecker': [2, 3, 4, 5],
  nap: [5, 6, 7, 8],
  'blank-adoption-contract': [2, 3, 4, 5],
  dig: [5, 6, 7, 8],
  'horror-fish-bone': [2, 3, 4, 5],
  'adoption-by-a-kind-human': [1, 2, 3, 4],
  'deadly-chocolate': [1, 2, 3, 4],
  'vet-medicine': [2, 3, 4, 5],
};

function checkOpening(game, count) {
  assert.equal(game.phase, 'playing');
  assert.equal(game.players.length, count);
  const all = [...game.deck, ...game.players.flatMap(p => p.hand)];
  assert.equal(game.deck.length, [33, 44, 55, 66][count - 2]);
  assert.equal(all.length, [43, 59, 75, 91][count - 2]);
  assert.equal(new Set(all.map(card => card.uid)).size, all.length);
  assert.equal(game.discard.length, 0);
  for (const [id, sizes] of Object.entries(counts)) {
    assert.equal(all.filter(c => c.id === id).length, sizes[count - 2], id);
  }
  for (const player of game.players) {
    assert.equal(player.status, 'active');
    assert.equal(player.satiety, 3);
    assert.equal(player.hand.filter(card => card.id === 'vet-medicine').length, 1);
    assert.equal(player.hand.length, 5);
    assert.equal(player.hand.filter(card => game.cards[card.id].type === 'item').length, 4);
  }
}

function drawAndPass(game) {
  act(game, game.current, { type: 'draw', side: 'top' });
  while (game.pending) act(game, game.pending.actor, { type: 'pass' });
}

for (const count of [2, 3, 4, 5]) {
  test(`${count} 人每小局放入 ${count - 1} 张致命巧克力，上局出局者重新参加`, () => {
    const players = roles.slice(0, count).map(character => ({ id: character, name: character, character }));
    const game = createGame(players, cards);
    checkOpening(game, count);

    // 边牧摸到巧克力后放弃反制，第二位摸到打烊餐厅，其余玩家同时达标。
    for (const player of game.players.slice(1)) player.satiety = 5;
    for (const id of ['closed-restaurant', 'tasty-bone', chocolate]) {
      const index = game.deck.findIndex(card => card.id === id);
      assert.notEqual(index, -1, id);
      game.deck.unshift(...game.deck.splice(index, 1));
    }
    drawAndPass(game);
    assert.equal(game.players[0].status, 'out');
    drawAndPass(game);
    assert.equal(game.phase, 'round-end');

    act(game, players[0].id, { type: 'next-round' });
    assert.equal(game.round, 2);
    assert.deepEqual(game.players.map(p => p.id), players.map(p => p.id));
    checkOpening(game, count);
  });
}
