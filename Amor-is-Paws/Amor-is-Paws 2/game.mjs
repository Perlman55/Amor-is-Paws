const chocolate = 'deadly-chocolate';
const adoption = 'adoption-by-a-kind-human';
const medicine = 'vet-medicine';
const spoiled = 'spoiled-meal';
const tickle = 'kind-humans-tickle-control';
const fishBone = 'horror-fish-bone';
const golden = 'golden-retriever-toddler';
const poodle = 'mr-fluff-bomb';
const flock = 'flock-manager';
const burrow = 'space-time-bender';
const executor = 'zero-executor';
const rankPoints = [15, 13, 10, 7, 5];

const advance = { kind: 'advance' };
const finishTurn = { kind: 'finish-turn' };
const continueTurn = { kind: 'continue' };

function shuffle(cards, rng) {
  for (let i = cards.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  return cards;
}

function player(game, id) {
  return game.players.find((entry) => entry.id === id);
}

function activePlayers(game, start = game.current) {
  const index = Math.max(0, game.players.findIndex((entry) => entry.id === start));
  return [...game.players.slice(index), ...game.players.slice(0, index)]
    .filter((entry) => entry.status === 'active');
}

function note(game, text) {
  game.log.push(text);
}

function addCard(game, id) {
  return { id, uid: String(++game.lastUid) };
}

function takeCard(owner, uid) {
  const index = owner.hand.findIndex((card) => card.uid === uid);
  if (index < 0) throw new Error('手牌已变化，请重新选择。');
  return owner.hand.splice(index, 1)[0];
}

function discard(game, ...cards) {
  game.discard.push(...cards.filter(Boolean));
}

function fillDeck(game, rng, count = 1) {
  if (game.deck.length < count && game.discard.length) {
    game.deck.push(...shuffle(game.discard.splice(0), rng));
    note(game, '抽牌堆不足，弃牌洗混补入牌堆。');
  }
}

// Numeric quantities in cards.json are the five-player set, before dealing.
function roundCopies(card, count) {
  const fewer = 5 - count;
  if (card.id === chocolate || card.id === adoption) return count - 1;
  if (card.type === 'item') return card.quantity - fewer;
  if (card.type === 'food' || card.id === spoiled) return card.quantity - 2 * fewer;
  throw new Error(`未配置「${card.name}」的组牌规则。`);
}

function startRound(game, rng) {
  game.round++;
  game.phase = 'playing';
  game.pending = null;
  game.deck = [];
  game.discard = [];
  game.ranking = [];
  game.roundResults = [];
  const items = [];
  for (const definition of Object.values(game.cards)) {
    if (definition.type === 'character' || definition.id === medicine) continue;
    const count = roundCopies(definition, game.players.length);
    for (let i = 0; i < count; i++) {
      const card = addCard(game, definition.id);
      (definition.type === 'item' ? items : game.deck).push(card);
    }
  }
  shuffle(items, rng);
  for (const owner of game.players) {
    owner.satiety = 3;
    owner.status = 'active';
    owner.rank = null;
    owner.roundPoints = 0;
    owner.reason = null;
    owner.hand = [addCard(game, medicine), ...items.splice(0, 4)];
    owner.turns = 0;
    owner.held = null;
    owner.shield = false;
    owner.deathmatch = false;
    owner.peek = [];
    owner.usedForesight = false;
    owner.usedTrap = false;
  }
  game.deck.push(...items);
  shuffle(game.deck, rng);
  const first = game.players[(game.round - 1) % game.players.length];
  beginTurn(game, first);
  note(game, `第 ${game.round} 小局共 ${game.players.length} 人，${first.name} 先行动。每人起手 5 张，含 1 张兽药。摸牌堆剩 ${game.deck.length} 张，其中致命巧克力和收养各 ${game.players.length - 1} 张。`);
}

function beginTurn(game, owner) {
  game.current = owner.id;
  owner.turns++;
  owner.usedForesight = false;
  owner.usedTrap = false;
  owner.usedRetrieve = false;
  owner.peek = [];
}

function out(game, owner, reason) {
  if (owner.status !== 'active') return;
  owner.status = 'out';
  owner.reason = reason;
  note(game, `${owner.name}因${reason}出局，本局 0 分。`);
  owner.held = null;
}

function spendSatiety(game, owner, amount, reason) {
  if (owner.status !== 'active') return;
  owner.satiety = Math.max(0, owner.satiety - amount);
  if (owner.satiety !== 0) return;
  if (owner.character === poodle && !owner.shield) {
    owner.shield = true;
    owner.satiety = 1;
    note(game, `${owner.name}触发卷毛护盾，保留 1 点饱腹值。`);
  } else {
    out(game, owner, reason);
  }
}

function rank(game, owner, reason, place = game.ranking.length + 1) {
  if (owner.status !== 'active') return;
  owner.rank = place;
  owner.roundPoints = rankPoints[owner.rank - 1];
  owner.status = 'ranked';
  owner.reason = reason;
  game.ranking.push(owner.id);
  note(game, `${owner.name}因${reason}取得第 ${owner.rank} 名，本局 ${owner.roundPoints} 分。`);
}

function settle(game) {
  if (game.players.some((owner) => owner.status === 'active')) return false;
  game.pending = null;
  game.current = null;
  game.roundResults = game.players.map((owner) => {
    owner.score += owner.roundPoints;
    return { id: owner.id, rank: owner.rank, roundPoints: owner.roundPoints, score: owner.score };
  });
  game.winners = game.players.filter((owner) => owner.score >= 50).map((owner) => owner.id);
  game.phase = game.winners.length ? 'finished' : 'round-end';
  note(game, `第 ${game.round} 小局结算完毕。`);
  if (game.winners.length) {
    note(game, `${game.winners.map((id) => player(game, id).name).join('、')}累计达到 50 分，赢得整场。`);
  }
  return true;
}

export function createGame(players, cards, rng = Math.random) {
  if (players.length < 2 || players.length > 5 || new Set(players.map((owner) => owner.id)).size !== players.length) {
    throw new Error('需要 2–5 名不同的玩家。');
  }
  const game = {
    players: players.map(({ id, name, character }) => ({ id, name, character, score: 0 })),
    cards: Object.fromEntries(cards.map((card) => [card.id, card])),
    round: 0,
    lastUid: 0,
    winners: [],
    log: [],
  };
  startRound(game, rng);
  return game;
}

function ask(game, type, actor, label, data) {
  game.pending = { type, actor, label, ...data };
}

function chooseInsert(game, owner, card, next, trap = false) {
  ask(game, 'insert', owner.id,
    trap ? '选择陷阱放在牌堆中的位置。' : `选择将「${game.cards[card.id].name}」放回牌堆的位置。`,
    { card, next, trap });
}

function draw(game, side, rng) {
  fillDeck(game, rng, side === 'skip' ? 2 : 1);
  if (!game.deck.length) return null;
  if (side === 'bottom') return game.deck.pop();
  if (side === 'skip' && game.deck.length > 1) return game.deck.splice(1, 1)[0];
  if (side === 'skip') return null;
  return game.deck.shift();
}

function requestDraw(game, owner, side, next, rng, immediate = false) {
  const card = draw(game, side, rng);
  if (card) {
    run(game, { kind: 'drawn', owner: owner.id, card, next, immediate }, rng);
    return;
  }
  note(game, side === 'skip' ? '牌堆没有下一张牌。' : '牌堆已空。');
  if (!game.deck.length) {
    for (const entry of activePlayers(game)) out(game, entry, '牌堆耗尽未达标');
    settle(game);
    return;
  }
  run(game, next, rng);
}

function surprise(game, step, rng) {
  const actor = activePlayers(game).find((owner) =>
    owner.character === executor && !owner.deathmatch && owner.satiety >= 2);
  if (actor) {
    ask(game, 'deathmatch', actor.id, `${player(game, step.owner).name}摸到「${game.cards[step.card.id].name}」。是否发动死斗？`, { step });
    return;
  }
  resolveRisk(game, step, rng);
}

function resolveRisk(game, step, rng) {
  const owner = player(game, step.owner);
  const { card, next } = step;
  if (card.id === adoption) {
    if (owner.hand.length > 3) {
      note(game, `${owner.name}手牌超过 3 张，未被收养。`);
      chooseInsert(game, owner, card, next);
    } else {
      discard(game, card);
      rank(game, owner, '成功被收养');
      run(game, next, rng);
    }
    return;
  }
  if (owner.held) {
    note(game, `${owner.name}含住巧克力时又摸到一张。`);
    out(game, owner, '致命巧克力');
    run(game, next, rng);
    return;
  }
  if (owner.character === burrow && game.deck.length > 1) {
    ask(game, 'chocolate-draw', owner.id, '致命巧克力判定：选择再摸一张。', { step });
    return;
  }
  chocolateCheck(game, step, 'top', rng);
}

function chocolateCheck(game, step, side, rng) {
  const owner = player(game, step.owner);
  const extra = draw(game, side, rng);
  if (extra?.id === spoiled) {
    note(game, `${owner.name}摸到腹泻套餐，成功反制致命巧克力。`);
    getPastChocolate(game, owner, step, extra);
    return;
  }
  if (owner.hand.some((card) => card.id === medicine)) {
    ask(game, 'chocolate', owner.id, extra
      ? '补摸的牌没有解除危险。是否打出兽药反制致命巧克力？'
      : '没有可补摸的牌。是否打出兽药反制致命巧克力？', { step, extra });
    return;
  }
  sufferChocolate(game, step, extra, rng);
}

function getPastChocolate(game, owner, step, extra) {
  const next = extra
    ? { kind: 'drawn', owner: owner.id, card: extra, next: step.next, immediate: step.immediate }
    : step.next;
  chooseInsert(game, owner, step.card, next);
}

function sufferChocolate(game, step, extra, rng) {
  const owner = player(game, step.owner);
  if (owner.character === poodle && !owner.shield) {
    owner.shield = true;
    note(game, `${owner.name}触发卷毛护盾，免于出局。`);
    getPastChocolate(game, owner, step, extra);
    return;
  }
  if (owner.character === golden) {
    owner.held = { card: step.card, deadline: owner.turns + 1 };
    note(game, `${owner.name}触发软嘴，暂时含住巧克力。`);
    run(game, extra
      ? { kind: 'drawn', owner: owner.id, card: extra, next: step.next, immediate: step.immediate }
      : step.next, rng);
    return;
  }
  discard(game, extra);
  out(game, owner, '致命巧克力');
  run(game, step.next, rng);
}

function finishFood(game, food, rng) {
  const reached = [];
  for (const id of food.recipients) {
    const owner = player(game, id);
    if (owner.status !== 'active' || food.blocked.includes(id)) continue;
    owner.satiety++;
    note(game, `${owner.name}获得 1 点饱腹值。`);
    if (owner.satiety === 6) reached.push(owner);
  }
  // A restaurant resolves all eating reactions before awarding simultaneous ranks.
  const place = game.ranking.length + 1;
  for (const owner of reached) rank(game, owner, '饱腹值达到 6 点', place);
  run(game, food.next, rng);
}

function foodWindow(game, food, rng) {
  for (let index = food.index; index < food.recipients.length; index++) {
    const recipient = food.recipients[index];
    if (food.blocked.includes(recipient)) continue;
    const actor = activePlayers(game, recipient).find((owner) =>
      owner.id !== recipient && !food.passed.includes(owner.id) && owner.hand.some((card) => card.id === fishBone));
    if (actor) {
      ask(game, 'food', actor.id, `是否用恐怖鱼骨阻止${player(game, recipient).name}获得饱腹值？`,
        { food: { ...food, index }, recipient });
      return;
    }
    food = { ...food, index: index + 1, passed: [] };
  }
  finishFood(game, food, rng);
}

function itemWindow(game, effect, rng, count = 0, previous = effect.owner, passed = []) {
  const actor = activePlayers(game, previous).find((owner) =>
    owner.id !== previous && !passed.includes(owner.id) && owner.hand.some((card) => card.id === tickle));
  if (actor) {
    const name = count ? game.cards[tickle].name : game.cards[effect.card.id].name;
    ask(game, 'tickle', actor.id, `是否用挠痒控制反制「${name}」？`, { effect, count, previous, passed });
  } else if (count % 2 === 0) {
    applyItem(game, effect, rng);
  } else {
    note(game, `「${game.cards[effect.card.id].name}」被反制。`);
    run(game, effect.canceled ?? effect.next, rng);
  }
}

function randomTake(receiver, source, count, rng) {
  for (let i = 0; i < count && source.hand.length; i++) {
    const index = Math.floor(rng() * source.hand.length);
    receiver.hand.push(source.hand.splice(index, 1)[0]);
  }
}

function reflect(game, owner, attack, next, rng) {
  if (!owner || owner.character !== executor || owner.status !== 'active'
    || owner.id === attack.owner || attack.reflected || (!owner.hand.length && !owner.satiety)) {
    run(game, next, rng);
    return;
  }
  const targets = activePlayers(game, owner.id).filter((target) => target.id !== owner.id &&
    (attack.kind !== 'dig' || target.hand.length) &&
    (attack.kind !== 'swap' || target.hand.length) &&
    (attack.kind !== 'fish' || attack.food.recipients.includes(target.id)));
  if (!targets.length) {
    run(game, next, rng);
    return;
  }
  ask(game, 'reflect', owner.id, '是否发动反击并选择效果目标？', { attack, next, targets: targets.map((target) => target.id) });
}

function applyAttack(game, attack, next, rng) {
  const target = player(game, attack.target);
  const owner = player(game, attack.owner);
  if (attack.kind === 'dig') {
    const before = owner.hand.length;
    randomTake(owner, target, 1, rng);
    if (owner.hand.length > before) note(game, `${owner.name}从${target.name}的手牌中抽了 1 张牌。`);
    reflect(game, target, attack, next, rng);
  } else if (attack.kind === 'herd') {
    const receiver = player(game, attack.receiver);
    randomTake(receiver, target, 2, rng);
    note(game, `${receiver.name}因放牧从${target.name}的手牌中抽牌。`);
    reflect(game, target, attack, next, rng);
  } else if (attack.kind === 'swap') {
    fillDeck(game, rng);
    if (target.hand.length && game.deck.length) {
      ask(game, 'swap', target.id, '选择一张手牌，与牌堆顶牌交换。', { next, attack });
    } else {
      run(game, next, rng);
    }
  } else if (attack.kind === 'fish') {
    const food = { ...attack.food, blocked: [...attack.food.blocked, target.id] };
    note(game, `${target.name}的饱腹值增长被恐怖鱼骨阻止。`);
    reflect(game, target, { ...attack, food }, { kind: 'food-window', food }, rng);
  }
}

function applyItem(game, effect, rng) {
  const { card, owner: id, target, next } = effect;
  const owner = player(game, id);
  switch (card.id) {
    case 'picky-eater':
      requestDraw(game, owner, 'skip', finishTurn, rng);
      return;
    case 'house-wrecker':
      shuffle(game.deck, rng);
      note(game, `${owner.name}洗混牌堆。`);
      break;
    case 'nap':
      note(game, `${owner.name}跳过本回合的摸牌。`);
      run(game, finishTurn, rng);
      return;
    case 'blank-adoption-contract':
      owner.peek = game.deck.slice(0, 3).map((held) => held.id);
      note(game, `${owner.name}查看牌堆顶牌。`);
      break;
    case 'dig':
      applyAttack(game, { kind: 'dig', owner: id, target }, next, rng);
      return;
    case fishBone:
      applyAttack(game, { kind: 'fish', owner: id, target, food: effect.food }, next, rng);
      return;
  }
  run(game, next, rng);
}

function playItem(game, owner, card, target, next, rng) {
  discard(game, card);
  note(game, `${owner.name}打出「${game.cards[card.id].name}」。`);
  if (card.id === 'dig' && !target) {
    const targets = activePlayers(game, owner.id).filter((entry) => entry.hand.length);
    if (targets.length) {
      ask(game, 'dig-target', owner.id, '选择挖洞的目标。', { card, next, targets: targets.map((entry) => entry.id) });
      return;
    }
    run(game, next, rng);
    return;
  }
  itemWindow(game, { owner: owner.id, card, target, next }, rng);
}

function resolveDrawn(game, step, rng) {
  const owner = player(game, step.owner);
  const { card, next, immediate } = step;
  if (owner.status !== 'active') {
    discard(game, card);
    run(game, next, rng);
    return;
  }
  if (card.trapOwner) {
    const trapper = player(game, card.trapOwner);
    delete card.trapOwner;
    if (trapper.status === 'active' && owner.id !== trapper.id && owner.hand.length) {
      note(game, `${owner.name}抽到${trapper.name}放置的洞穴陷阱。`);
      ask(game, 'trap-payment', owner.id, `选择交给${trapper.name}的手牌。`,
        { step, trapper: trapper.id, left: Math.min(2, owner.hand.length) });
      return;
    }
  }
  if (card.id === chocolate || card.id === adoption) {
    note(game, `${owner.name}摸到「${game.cards[card.id].name}」。`);
    if ((card.id === adoption && owner.hand.length > 3) || (card.id === chocolate && owner.held)) {
      resolveRisk(game, step, rng);
    } else {
      surprise(game, step, rng);
    }
    return;
  }
  if (card.id === 'tasty-bone' || card.id === 'closed-restaurant') {
    note(game, `${owner.name}摸到「${game.cards[card.id].name}」。`);
    discard(game, card);
    const recipients = card.id === 'tasty-bone'
      ? [owner.id] : activePlayers(game, owner.id).map((entry) => entry.id);
    foodWindow(game, { recipients, blocked: [], passed: [], index: 0, next }, rng);
    return;
  }
  if (card.id === spoiled) {
    note(game, `${owner.name}摸到「${game.cards[card.id].name}」。`);
    if (owner.hand.some((held) => held.id === medicine)) {
      ask(game, 'spoiled', owner.id, '是否用兽药反制腹泻套餐？', { step });
    } else {
      discard(game, card);
      spendSatiety(game, owner, 1, '饱腹值归零');
      run(game, next, rng);
    }
    return;
  }
  if (!immediate) {
    owner.hand.push(card);
    note(game, `${owner.name}摸到一张可保留的手牌。`);
    run(game, next, rng);
    return;
  }
  if (card.id === medicine && owner.held) {
    discard(game, card);
    const { card: heldChocolate } = owner.held;
    owner.held = null;
    note(game, `${owner.name}用兽药反制软嘴中的巧克力。`);
    chooseInsert(game, owner, heldChocolate, next);
    return;
  }
  if ([tickle, fishBone, medicine].includes(card.id)) {
    discard(game, card);
    note(game, `${owner.name}摸到「${game.cards[card.id].name}」，当前没有可用的触发条件。`);
    run(game, next, rng);
    return;
  }
  playItem(game, owner, card, null, next, rng);
}

function run(game, step, rng) {
  switch (step.kind) {
    case 'continue':
      if (player(game, game.current).status !== 'active') run(game, advance, rng);
      return;
    case 'finish-turn': {
      const owner = player(game, game.current);
      if (owner.status === 'active' && owner.character === golden && !owner.usedRetrieve) {
        ask(game, 'retrieve', owner.id, '是否发动巡回猎犬，洗牌后再摸一张并立即结算？', {});
      } else {
        run(game, advance, rng);
      }
      return;
    }
    case 'advance': {
      const owner = player(game, game.current);
      if (owner.status === 'active' && owner.held && owner.held.deadline <= owner.turns) {
        if (!step.declinedMedicine && owner.hand.some((card) => card.id === medicine)) {
          ask(game, 'held-medicine', owner.id, '软嘴的保留时间到期。是否用兽药反制巧克力？', {});
          return;
        }
        out(game, owner, '软嘴中的巧克力未能反制');
      }
      if (settle(game)) return;
      const currentIndex = game.players.indexOf(owner);
      for (let offset = 1; offset <= game.players.length; offset++) {
        const next = game.players[(currentIndex + offset) % game.players.length];
        if (next.status === 'active') {
          beginTurn(game, next);
          return;
        }
      }
      return;
    }
    case 'drawn':
      resolveDrawn(game, step, rng);
      return;
    case 'after-swap':
      reflect(game, player(game, step.owner), step.attack, step.next, rng);
      return;
    case 'food-window':
      foodWindow(game, step.food, rng);
      return;
  }
}

function choice(label, type, details = {}) {
  return { label, action: { type, ...details }, ...details };
}

function cardChoices(game, owner, id, type, verb) {
  return owner.hand.filter((card) => card.id === id).map((card) =>
    choice(verb ?? `打出「${game.cards[id].name}」`, type, { uid: card.uid, cardId: id }));
}

function pendingChoices(game, owner, pending) {
  const pass = choice('跳过', 'pass');
  switch (pending.type) {
    case 'insert':
      return Array.from({ length: game.deck.length + 1 }, (_, position) => choice(
        position === 0 ? '放到牌堆顶' : position === game.deck.length ? '放到牌堆底' : `放在第 ${position + 1} 张`,
        'insert', { position },
      ));
    case 'deathmatch':
      return [choice('发动死斗（−2 饱腹值）', 'deathmatch'), pass];
    case 'chocolate-draw':
      return [choice('摸牌堆顶', 'draw', { side: 'top' }), choice('摸牌堆底', 'draw', { side: 'bottom' })];
    case 'chocolate':
    case 'spoiled':
    case 'held-medicine':
      return [...cardChoices(game, owner, medicine, 'medicine'), pass];
    case 'food':
      return [...cardChoices(game, owner, fishBone, 'fish', `阻止${player(game, pending.recipient).name}进食`), pass];
    case 'tickle':
      return [...cardChoices(game, owner, tickle, 'tickle'), pass];
    case 'retrieve':
      return [choice('发动巡回猎犬', 'retrieve'), pass];
    case 'dig-target':
      return pending.targets.map((target) => choice(`对${player(game, target).name}挖洞`, 'target', { target }));
    case 'swap':
    case 'trap-payment':
      return owner.hand.map((card) => choice(
        `${pending.type === 'swap' ? '交换' : '交出'}「${game.cards[card.id].name}」`,
        'select-card', { uid: card.uid, cardId: card.id },
      ));
    case 'reflect': {
      const options = [pass];
      for (const target of pending.targets) {
        if (owner.satiety) options.push(choice(`−1 饱腹值反击${player(game, target).name}`, 'reflect', { target }));
        for (const card of owner.hand) {
          options.push(choice(`弃「${game.cards[card.id].name}」反击${player(game, target).name}`,
            'reflect', { target, uid: card.uid, cardId: card.id }));
        }
      }
      return options;
    }
  }
  return [];
}

function actionsFor(game, owner) {
  if (!owner) return [];
  if (game.phase === 'round-end') return [choice('开始下一小局', 'next-round')];
  if (game.phase !== 'playing') return [];
  if (game.pending) return game.pending.actor === owner.id ? pendingChoices(game, owner, game.pending) : [];
  if (game.current !== owner.id || owner.status !== 'active') return [];
  const options = [choice('摸 1 张牌', 'draw', { side: 'top' })];
  if (owner.character === burrow) options.push(choice('从牌堆底摸 1 张', 'draw', { side: 'bottom' }));
  if (owner.held) options.push(...cardChoices(game, owner, medicine, 'defuse-held', '用兽药反制含住的巧克力'));
  for (const card of owner.hand) {
    const details = { uid: card.uid, cardId: card.id };
    if (card.id === 'dig') {
      for (const target of activePlayers(game, owner.id).filter((entry) =>
        entry.hand.length > (entry.id === owner.id ? 1 : 0))) {
        options.push(choice(`对${target.name}打出「挖洞」`, 'play', { ...details, target: target.id }));
      }
    } else if (game.cards[card.id].type === 'item' && ![tickle, fishBone].includes(card.id)) {
      options.push(choice(`打出「${game.cards[card.id].name}」`, 'play', details));
    }
    if (owner.character === burrow && !owner.usedTrap) {
      options.push(choice(`把「${game.cards[card.id].name}」设为洞穴陷阱`, 'trap', details));
    }
    if (owner.character === poodle && (game.deck.length || game.discard.length)) {
      for (const target of activePlayers(game, owner.id).filter((entry) =>
        entry.hand.length > (entry.id === owner.id ? 1 : 0))) {
        options.push(choice(`消耗「${game.cards[card.id].name}」，对${target.name}使坏`,
          'mischief', { ...details, target: target.id }));
      }
    }
  }
  if (owner.character === flock) {
    if (!owner.usedForesight && game.deck.length) options.push(choice('前瞻：查看牌堆顶牌', 'foresight'));
    for (const receiver of activePlayers(game, owner.id)) {
      for (const target of activePlayers(game, owner.id).filter((entry) =>
        entry.id !== receiver.id && entry.hand.length)) {
        options.push(choice(`放牧：让${receiver.name}从${target.name}抽取手牌（−1 饱腹值）`,
          'herd', { target: target.id, receiver: receiver.id }));
      }
    }
  }
  return options;
}

function respond(game, owner, pending, action, rng) {
  switch (pending.type) {
    case 'insert': {
      if (pending.trap) pending.card.trapOwner = owner.id;
      game.deck.splice(action.position, 0, pending.card);
      note(game, pending.trap ? `${owner.name}放置了一处洞穴陷阱。` : `${owner.name}把牌放回牌堆。`);
      run(game, pending.next, rng);
      return;
    }
    case 'deathmatch':
      if (action.type === 'pass') {
        resolveRisk(game, pending.step, rng);
      } else {
        owner.deathmatch = true;
        spendSatiety(game, owner, 2, '饱腹值归零');
        const countered = pending.step.card;
        note(game, `${owner.name}发动死斗，「${game.cards[countered.id].name}」失效。`);
        if (countered.id === chocolate) {
          const survivor = player(game, pending.step.owner);
          if (survivor.status === 'active') {
            chooseInsert(game, survivor, countered, pending.step.next);
            return;
          }
          game.deck.splice(Math.floor(rng() * (game.deck.length + 1)), 0, countered);
        } else {
          discard(game, countered);
        }
        run(game, pending.step.next, rng);
      }
      return;
    case 'chocolate-draw':
      chocolateCheck(game, pending.step, action.side, rng);
      return;
    case 'chocolate':
      if (action.type === 'pass') {
        sufferChocolate(game, pending.step, pending.extra, rng);
      } else {
        discard(game, takeCard(owner, action.uid));
        note(game, `${owner.name}用兽药反制致命巧克力。`);
        getPastChocolate(game, owner, pending.step, pending.extra);
      }
      return;
    case 'held-medicine':
      if (action.type === 'pass') {
        run(game, { ...advance, declinedMedicine: true }, rng);
      } else {
        defuseHeld(game, owner, action.uid, advance);
      }
      return;
    case 'spoiled':
      discard(game, pending.step.card);
      if (action.type === 'pass') {
        spendSatiety(game, owner, 1, '饱腹值归零');
        note(game, `${owner.name}损失 1 点饱腹值。`);
      } else {
        discard(game, takeCard(owner, action.uid));
        note(game, `${owner.name}用兽药反制腹泻套餐。`);
      }
      run(game, pending.step.next, rng);
      return;
    case 'food': {
      const food = { ...pending.food, passed: [...pending.food.passed, owner.id] };
      if (action.type === 'pass') {
        foodWindow(game, food, rng);
      } else {
        const card = takeCard(owner, action.uid);
        discard(game, card);
        note(game, `${owner.name}打出「恐怖鱼骨」。`);
        const next = { kind: 'food-window', food };
        itemWindow(game, { owner: owner.id, target: pending.recipient, card, food, next }, rng);
      }
      return;
    }
    case 'tickle':
      if (action.type === 'pass') {
        itemWindow(game, pending.effect, rng, pending.count, pending.previous, [...pending.passed, owner.id]);
      } else {
        discard(game, takeCard(owner, action.uid));
        note(game, `${owner.name}打出「善良人类的挠痒控制」。`);
        itemWindow(game, pending.effect, rng, pending.count + 1, owner.id);
      }
      return;
    case 'retrieve':
      owner.usedRetrieve = true;
      if (action.type === 'pass') {
        run(game, advance, rng);
      } else {
        shuffle(game.deck, rng);
        note(game, `${owner.name}发动巡回猎犬，洗混牌堆后摸牌。`);
        requestDraw(game, owner, 'top', advance, rng, true);
      }
      return;
    case 'dig-target':
      itemWindow(game, { owner: owner.id, card: pending.card, target: action.target, next: pending.next }, rng);
      return;
    case 'swap': {
      const handCard = takeCard(owner, action.uid);
      const topCard = game.deck.shift();
      game.deck.unshift(handCard);
      note(game, `${owner.name}交换了一张手牌和牌堆顶牌。`);
      // Only retainable cards can stay in hand. Resolve the swapped card before any counterattack.
      run(game, {
        kind: 'drawn', owner: owner.id, card: topCard,
        next: { kind: 'after-swap', owner: owner.id, attack: pending.attack, next: pending.next },
      }, rng);
      return;
    }
    case 'trap-payment':
      player(game, pending.trapper).hand.push(takeCard(owner, action.uid));
      if (pending.left > 1) {
        game.pending = { ...pending, left: pending.left - 1 };
      } else {
        run(game, pending.step, rng);
      }
      return;
    case 'reflect':
      if (action.type === 'pass') {
        run(game, pending.next, rng);
      } else {
        if (action.uid) discard(game, takeCard(owner, action.uid));
        else spendSatiety(game, owner, 1, '饱腹值归零');
        note(game, `${owner.name}发动反击。`);
        const attack = { ...pending.attack, owner: owner.id, target: action.target, reflected: true };
        if (attack.kind === 'herd') attack.receiver = owner.id;
        applyAttack(game, attack, pending.next, rng);
      }
      return;
  }
}

function defuseHeld(game, owner, uid, next) {
  discard(game, takeCard(owner, uid));
  const { card } = owner.held;
  owner.held = null;
  note(game, `${owner.name}用兽药反制软嘴中的巧克力。`);
  chooseInsert(game, owner, card, next);
}

function takeTurnAction(game, owner, action, rng) {
  switch (action.type) {
    case 'draw':
      requestDraw(game, owner, action.side, finishTurn, rng);
      return;
    case 'play':
      playItem(game, owner, takeCard(owner, action.uid), action.target, continueTurn, rng);
      return;
    case 'defuse-held':
      defuseHeld(game, owner, action.uid, continueTurn);
      return;
    case 'foresight':
      owner.usedForesight = true;
      owner.peek = game.deck.slice(0, 1).map((card) => card.id);
      note(game, `${owner.name}发动前瞻。`);
      return;
    case 'trap':
      owner.usedTrap = true;
      chooseInsert(game, owner, takeCard(owner, action.uid), continueTurn, true);
      return;
    case 'mischief':
      discard(game, takeCard(owner, action.uid));
      note(game, `${owner.name}发动使坏。`);
      applyAttack(game, { kind: 'swap', owner: owner.id, target: action.target }, continueTurn, rng);
      return;
    case 'herd':
      spendSatiety(game, owner, 1, '饱腹值归零');
      applyAttack(game, { kind: 'herd', owner: owner.id, target: action.target, receiver: action.receiver }, continueTurn, rng);
      return;
  }
}

export function act(game, playerId, action, rng = Math.random) {
  const owner = player(game, playerId);
  const wanted = Object.keys(action ?? {});
  const match = actionsFor(game, owner).find(({ action: available }) =>
    Object.keys(available).length === wanted.length && wanted.every((key) => action[key] === available[key]));
  if (!match) throw new Error('当前不能执行该操作。');
  if (action.type === 'next-round') {
    startRound(game, rng);
  } else if (game.pending) {
    const pending = game.pending;
    game.pending = null;
    respond(game, owner, pending, match.action, rng);
  } else {
    takeTurnAction(game, owner, match.action, rng);
  }
  return game;
}

export function view(game, playerId) {
  const owner = player(game, playerId);
  const pending = game.pending;
  return {
    round: game.round,
    phase: game.phase,
    current: game.current,
    players: game.players.map((entry) => ({
      id: entry.id,
      name: entry.name,
      character: entry.character,
      satiety: entry.satiety,
      score: entry.score,
      status: entry.status,
      rank: entry.rank,
      roundPoints: entry.roundPoints,
      reason: entry.reason,
      handCount: entry.hand.length,
      held: Boolean(entry.held),
    })),
    hand: owner?.hand.map(({ uid, id }) => ({ uid, id })) ?? [],
    log: game.log.slice(-80),
    winners: [...game.winners],
    pending: pending ? { type: pending.type, label: pending.label, actor: pending.actor } : null,
    actions: actionsFor(game, owner),
    deckCount: game.deck.length,
    traps: game.deck.flatMap(({ id, trapOwner }, index) =>
      trapOwner ? [{ id, owner: trapOwner, position: index + 1 }] : []),
    peek: [...(owner?.peek ?? [])],
    ranking: [...game.ranking],
  };
}
