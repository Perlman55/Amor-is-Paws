const app = document.querySelector('#app');
const dialog = document.querySelector('#card-dialog');
const dialogContent = document.querySelector('#dialog-content');
const toast = document.querySelector('#toast');
const cards = new Map();
const roomPrefix = 'amor-is-paws:room:';
const lastRoomKey = 'amor-is-paws:last-room';
const query = new URL(location.href);

let roomCode = normalizeCode(query.searchParams.get('room') || '');
let token = roomCode && sessionStorage.getItem(roomPrefix + roomCode);
let state = null;
let stateSignature = '';
let busy = false;
let pollTimer;
let toastTimer;
let activeRequest = 0;
let externalFormError = '';
let roomError = '';
let modalCard = null;
let showPlayers = false;
let largeSkills = true;

function normalizeCode(code) {
  return code.trim().toUpperCase().replace(/[^0-9A-F]/g, '').slice(0, 6);
}

function escape(value) {
  const replacements = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return String(value ?? '').replace(/[&<>"']/g, (symbol) => replacements[symbol]);
}

function cardName(id) {
  return cards.get(id)?.name || id || '';
}

function notify(message) {
  clearTimeout(toastTimer);
  toast.textContent = message;
  toast.hidden = false;
  toastTimer = setTimeout(() => { toast.hidden = true; }, 4500);
}

function sessionURL(code) {
  const url = new URL('/', location.href);
  if (code) url.searchParams.set('room', code);
  return url;
}

async function request(path, { method = 'GET', body, authorized = false } = {}) {
  const headers = {};
  if (body) headers['Content-Type'] = 'application/json';
  if (authorized) headers.Authorization = 'Bearer ' + token;

  let response;
  try {
    response = await fetch(path, { method, headers, body: body && JSON.stringify(body), cache: 'no-store' });
  } catch {
    throw new Error('无法连接游戏服务器，请检查网络后重试。');
  }

  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload) {
    const error = new Error(payload?.error || payload?.message || '请求未完成，请稍后重试。');
    error.status = response.status;
    throw error;
  }
  return payload;
}

function imageOf(id, { eager = false, decorative = false } = {}) {
  const card = cards.get(id);
  if (!card?.image) return '';
  const source = '/' + card.image.replace(/^\/+/, '');
  return `<img class="card-face" src="${escape(source)}" alt="${decorative ? '' : escape(card.name)}" width="570" height="870" loading="${eager ? 'eager' : 'lazy'}">`;
}

function button(label, key, { primary = false, size = '', disabled = false, id = key } = {}) {
  return `<button class="button ${primary ? 'primary' : ''} ${size}" type="button" data-command="${escape(key)}" id="${escape(id)}"${disabled ? ' disabled' : ''}>${escape(label)}</button>`;
}

function landing() {
  const joining = Boolean(roomCode);
  const lastRoom = sessionStorage.getItem(lastRoomKey);
  return `<section class="hero" aria-labelledby="hero-title">
    <div class="hero-copy">
      <p class="hero-meta"><span aria-hidden="true">◆</span> 2–5 人联机桌游</p>
      <h1 id="hero-title">下一张牌，<br><strong>吃饱还是出局？</strong></h1>
      <p class="hero-intro">和朋友加入狗狗牌桌。摸牌觅食，使用角色技能，在一轮轮的较量中抢先拿到 50 分。</p>
      <form class="entry-form" id="entry">
        <div class="switch" aria-label="进入房间方式">
          <button type="button" data-mode="create" aria-pressed="${!joining}">创建房间</button>
          <button type="button" data-mode="join" aria-pressed="${joining}">加入房间</button>
        </div>
        <label class="field" for="nickname">你的昵称
          <input required id="nickname" name="name" maxlength="36" placeholder="输入昵称" autocomplete="nickname">
        </label>
        <label class="field" for="room-code-input"${joining ? '' : ' hidden'}>房间码
          <input id="room-code-input" class="room-code-input" name="code" maxlength="6" autocomplete="off" autocapitalize="characters" spellcheck="false" value="${escape(roomCode)}"${joining ? ' required' : ''} placeholder="输入 6 位房间码">
        </label>
        <button class="button primary" type="submit" id="entry-submit">${joining ? '加入牌桌' : '创建新牌桌'}</button>
        <p class="error" id="entry-error" role="alert">${escape(externalFormError)}</p>
      </form>
      ${lastRoom && sessionStorage.getItem(roomPrefix + lastRoom)
        ? `<div class="resume-area">${button('继续上次牌桌', 'resume', { size: 'small quiet' })}</div>`
        : ''}
    </div>
    <img class="hero-art" src="/assets/cover.png" alt="五只狗狗围着牌桌，准备摸牌" width="1122" height="1402" fetchpriority="high">
  </section>`;
}

function mainHeader(room) {
  const label = room.game?.phase === 'finished' ? '整场已结算' : room.game
    ? `第 ${room.game.round} 小局` : `${room.players.length} / 5 位玩家 · 等待开局`;
  return `<div class="room-top">
    <div>
      <h1>${room.game ? '狗狗牌桌' : '牌桌大厅'} <span class="room-code">${escape(room.code)}</span></h1>
      <p class="subtle">${escape(label)}</p>
    </div>
    <div class="room-tools">${button('复制邀请链接', 'invite', { size: 'small' })}${button('返回首页', 'leave', { size: 'small quiet' })}</div>
  </div>
  <p class="error room-error" id="room-error" role="alert">${escape(roomError)}</p>`;
}

function lobby(room) {
  const heading = room.self === room.host ? '你是房主' : '等待房主开局';
  const allReady = room.players.length >= 2 && room.players.every((player) => player.character);
  const names = room.players.map((player) => `<li class="lobby-player">
    <strong>${escape(player.name)}</strong>
    ${player.id === room.host ? '<span class="tag host">房主</span>' : ''}
    ${player.id === room.self ? '<span class="tag">你</span>' : ''}
    <span class="subtle">${escape(cardName(player.character) || '选择角色中')}</span>
  </li>`).join('');

  const characters = Array.from(cards.values()).filter((card) => card.type === 'character').map((card) => {
    const holder = room.players.find((player) => player.character === card.id);
    const mine = holder?.id === room.self;
    const [title, breed = title] = card.name.replace(/）$/, '').split('（');
    const label = mine ? `已选${breed}` : holder ? `${breed}已被选` : `选择${breed}`;
    return `<div class="character-tile ${mine ? 'selected' : ''}">
      <button type="button" id="profile-${escape(card.id)}" class="character-image" data-card="${escape(card.id)}" aria-label="查看${escape(card.name)}牌面">
        ${imageOf(card.id, { eager: true, decorative: true })}
      </button>
      <div class="character-description">
        <h3 class="character-name">${escape(title)}</h3>
        <div class="skill-list">${cardCopy(card)}</div>
      </div>
      ${button(label, 'character:' + card.id,
        { primary: mine, disabled: Boolean(holder) })}
    </div>`;
  }).join('');

  let start = '';
  if (room.self === room.host) {
    start = `${button('开始游戏', 'start', { primary: true, disabled: !allReady })}
      ${allReady ? '' : '<p class="subtle">至少两位玩家，并且每位玩家都选择角色后即可开局。</p>'}`;
  }

  return `<div class="lobby">
    <section class="panel character-choice${largeSkills ? ' large-skills' : ''}" aria-labelledby="characters-title">
      <div class="hand-header">
        <h2 class="section-title" id="characters-title">选择你的角色</h2>
        ${characters ? `<button type="button" class="button small" id="skills-toggle" data-command="skills"
          aria-expanded="${largeSkills}" aria-controls="roles">${largeSkills ? '仅看牌面' : '显示大字技能'}</button>`
          : '<p class="subtle">暂时无法加载角色卡，请刷新页面。</p>'}
      </div>
      <div class="character-grid" id="roles">${characters}</div>
    </section>
    <section class="panel lobby-info" aria-labelledby="players-title">
      <h2 class="section-title" id="players-title">房间玩家</h2>
      <ul class="lobby-player-list">${names}</ul>
      <div class="start-area"><p class="subtle">${heading}</p>${start}</div>
    </section>
  </div>`;
}

function playerTile(player, room) {
  const focus = (room.game.pending?.actor || room.game.current) === player.id && room.game.phase === 'playing';
  const status = player.status === 'ranked' ? `第 ${player.rank} 名` : player.status === 'out'
    ? '已出局' : focus ? '行动中' : '';
  const filledSlots = player.satiety ?? 0;
  const slots = Array.from({ length: 6 }, (_, i) => `<span class="${i < filledSlots ? 'filled' : ''}" aria-hidden="true"></span>`).join('');
  return `<article class="player-tile${focus ? ' is-current' : ''}">
    <div class="player-data"><strong>${escape(player.name)}${player.id === room.self ? '（你）' : ''}</strong>
    ${status ? `<span class="tag">${escape(status)}</span>` : ''}</div>
    <p class="player-role"><button type="button" data-card="${escape(player.character)}">${escape(cardName(player.character))}</button>
      <span>手牌 ${escape(player.handCount ?? 0)} 张${player.held ? ' · 含住巧克力' : ''}</span></p>
    <div class="satiety" aria-label="饱腹值 ${escape(filledSlots)} / 6">${slots}</div>
    <div class="player-score"><span>饱腹 <strong>${escape(filledSlots)} / 6</strong></span><span><strong>${escape(player.score ?? 0)}</strong> 分</span></div>
  </article>`;
}

function actionIndex(action) {
  return state.game.actions.indexOf(action);
}

function gameAction(action, primary, prefix) {
  const key = 'act:' + actionIndex(action);
  return button(action.label, key, { primary, id: prefix + key });
}

function positionKey(action) {
  const payload = action.action;
  return ['position', 'index'].find((key) => Number.isInteger(payload[key])) || '';
}

function displayActions(actions, primary = false, prefix = '') {
  if (!actions.length) return '';
  const first = actions[0];
  const key = positionKey(first);
  const choiceType = first.action.type;
  const positionActions = key && choiceType && actions.filter((action) =>
    action.action.type === choiceType && positionKey(action) === key &&
    action.action.uid === first.action.uid && action.action.card === first.action.card &&
    action.action.target === first.action.target);
  if (positionActions.length >= 5) {
    const options = positionActions.map((action) => `<option value="${actionIndex(action)}">${escape(action.label)}</option>`);
    const other = actions.filter((action) => !positionActions.includes(action));
    return `<form class="inline-choice" data-position>
      <label for="${prefix}position-choice">选择牌堆位置<select id="${prefix}position-choice" name="action">${options.join('')}</select></label>
      <button type="submit" class="button primary">确定</button>
    </form>${other.map((action) => gameAction(action, false, prefix)).join('')}`;
  }
  const herding = actions.filter((action) => action.action.type === 'herd');
  const regular = actions.filter((action) => action.action.type !== 'herd');
  return regular.map((action, index) =>
    gameAction(action, primary && index === 0 && action.action.type !== 'pass', prefix)).join('')
    + (herding.length ? `<details class="action-menu"><summary>放牧<span>（−1 饱腹值）</span></summary>
      <div>${herding.map((action) => gameAction(action, false, prefix)).join('')}</div>
    </details>` : '');
}

function stateTitle(room, anyHandActions) {
  const game = room.game;
  if (game.phase === 'finished') {
    const winners = game.winners.map((id) => game.players.find((player) => player.id === id)?.name).filter(Boolean);
    return ['整场游戏结束', winners.length ? `${winners.join('、')} 获胜。` : '本场结果已结算。'];
  }
  if (game.phase === 'round-end') return [`第 ${game.round} 小局结束`, '本局名次和积分已经结算。'];
  if (game.pending) {
    const actor = game.players.find((player) => player.id === game.pending.actor);
    if (game.pending.actor === room.self) {
      return ['请处理当前判定', game.pending.label + (anyHandActions ? ' 可点击标出的手牌。' : '')];
    }
    return [`等待 ${actor?.name || '玩家'} 响应`, game.pending.label];
  }
  const current = game.players.find((player) => player.id === game.current);
  return game.current === room.self
    ? ['轮到你了', anyHandActions ? '摸牌、发动角色技能，或点击可使用的手牌。' : '请选择摸牌方式或发动角色技能。']
    : [`轮到 ${current?.name || '下一位玩家'}`, '自己的手牌可以随时查看。'];
}

function handTile(id, uid = null, available = false) {
  return `<article class="hand-card ${available ? 'available' : ''}">
    <button type="button" class="card-art-button" data-card="${escape(id)}"${uid ? ` id="hand-card-${escape(uid)}" data-uid="${escape(uid)}"` : ''}
      aria-label="${available ? '查看可使用手牌' : '查看牌面'} ${escape(cardName(id))}">
      ${imageOf(id, { decorative: true })}
    </button>
    <p>${escape(cardName(id))}</p>
  </article>`;
}

function myCharacter(room) {
  const me = room.game.players.find((player) => player.id === room.self);
  return cards.get(me?.character);
}

function cardCopy(card) {
  return card.skills
    ? card.skills.map((skill) => `<p><strong>${escape(skill.name)}</strong>${escape(skill.effect)}</p>`).join('')
    : `<p>${escape(card.effect)}</p>`;
}

function roleGuide(role, inDialog = false) {
  if (!role?.skills) return '';
  const face = imageOf(role.id, { eager: true, decorative: true });
  const art = inDialog ? face : `<button type="button" class="card-art-button" data-card="${escape(role.id)}"
    aria-label="放大我的角色卡，${escape(role.name)}">${face}</button>`;
  return `<section class="role-guide ${inDialog ? '' : 'panel'}" aria-label="我的角色技能">
    <h2><span>我的角色</span>${escape(role.name)}</h2>
    ${art}
    <div class="skill-list">${cardCopy(role)}</div>
  </section>`;
}

function toggleSkills() {
  largeSkills = !largeSkills;
  const toggle = document.querySelector('#skills-toggle');
  toggle.setAttribute('aria-expanded', String(largeSkills));
  toggle.textContent = largeSkills ? '仅看牌面' : '显示大字技能';
  toggle.closest('.character-choice').classList.toggle('large-skills', largeSkills);
}

function roundSummary(game) {
  const players = [...game.players].sort((left, right) => (left.rank ?? 99) - (right.rank ?? 99));
  return `<section class="panel summary" aria-label="本局结算">
    <h2 class="section-title">本局结算</h2>
    <ul class="summary-list">${players.map((player) => `<li>
      <span>${player.rank ? `第 ${escape(player.rank)} 名` : '出局'}</span>
      <strong>${escape(player.name)}</strong>
      <span>+${escape(player.roundPoints ?? 0)} 分 · 共 ${escape(player.score ?? 0)} 分</span>
    </li>`).join('')}</ul>
  </section>`;
}

function playing(room) {
  const game = room.game;
  const me = game.players.find(player => player.id === room.self);
  const hand = game.hand || [];
  const actions = game.actions || [];
  const isHandAction = (action) => action.uid && hand.some((card) => card.uid === action.uid);
  const anyHandActions = actions.some(isHandAction);
  const reaction = ['chocolate', 'spoiled', 'held-medicine', 'food', 'tickle'].includes(game.pending?.type);
  const usedLabels = new Set();
  const primaryActions = actions.filter((action) => {
    if (!isHandAction(action)) return true;
    if (!reaction || usedLabels.has(action.label)) return false;
    usedLabels.add(action.label);
    return true;
  });
  const [title, hint] = stateTitle(room, anyHandActions);
  const peek = game.peek?.length ? `<section class="panel peek" aria-label="仅你可见的牌">
    <h2 class="section-title">你查看的牌</h2>
    <div class="card-strip">${game.peek.map((id) => handTile(id)).join('')}</div>
  </section>` : '';
  const statusActions = displayActions(primaryActions, true);
  const log = [...(game.log || [])].reverse().map((message) => `<li>${escape(message)}</li>`).join('');
  const traps = game.traps?.length ? `<p class="table-traps">
    公开陷阱 ${game.traps.map((trap) => `<button type="button" data-card="${escape(trap.id)}">
      第 ${escape(trap.position)} 张 · ${escape(cardName(trap.id))}
    </button>`).join('')}
  </p>` : '';
  const roster = game.phase === 'playing' && me ? `<button type="button" class="roster-toggle" id="show-players"
      data-command="players" aria-expanded="${showPlayers}" aria-controls="players">
      <span>玩家状态 · ${game.players.length} 人</span><span>我　饱腹 ${escape(me.satiety)}/6　${escape(me.score)} 分</span>
      <span class="roster-label">${showPlayers ? '收起' : '展开'}</span></button>` : '';
  return `${roster}<section id="players" class="player-grid" aria-label="玩家状态">${game.players.map((player) => playerTile(player, room)).join('')}</section>
  <div class="board-grid">
    <div class="board-main">
      <section class="table panel${!game.pending && game.phase === 'playing' ? ' regular-turn' : ''}" aria-label="摸牌与行动">
        <div class="deck"><div class="deck-stack" aria-hidden="true">🐾</div><p>牌堆 ${escape(game.deckCount)} 张</p></div>
        <div>
          <h2 id="turn-status" aria-live="polite">${escape(title)}</h2>
          <p class="table-hint">${escape(hint)}</p>
          <div class="game-actions">${statusActions}</div>
          ${traps}
        </div>
      </section>
      ${game.phase !== 'playing' ? roundSummary(game) : ''}
      ${peek}
      <section class="panel hand" aria-labelledby="hand-title">
        <div class="hand-header"><h2 class="section-title" id="hand-title">我的手牌 · ${hand.length} 张</h2>
        <span class="subtle">${anyHandActions ? '描边牌可用，点击选择' : '只有你能看见'}</span></div>
        ${hand.length ? `<div class="card-strip" id="hand-strip">${hand.map((card) =>
          handTile(card.id, card.uid, actions.some((action) => action.uid === card.uid))).join('')}</div>`
          : '<p class="subtle">当前没有手牌。</p>'}
      </section>
    </div>
    <div class="board-side">
      ${game.phase === 'playing' ? roleGuide(myCharacter(room)) : ''}
      <aside class="panel log" aria-labelledby="log-title">
        <h2 class="section-title" id="log-title">对局记录</h2>
        ${log ? `<ol id="log-list">${log}</ol>` : '<p class="subtle">出牌和结算会记录在这里。</p>'}
      </aside>
    </div>
  </div>`;
}

function render() {
  const focus = document.activeElement?.id;
  const holdLog = document.querySelector('#log-list')?.scrollTop;
  app.innerHTML = state ? mainHeader(state) + (state.game ? playing(state) : lobby(state)) : landing();
  if (dialog.open && modalCard) renderCardDialog();
  if (focus) document.getElementById(focus)?.focus({ preventScroll: true });
  if (holdLog) document.querySelector('#log-list')?.scrollTo({ top: holdLog });
}

function updateRoomError(message) {
  roomError = message;
  const element = document.querySelector('#room-error');
  if (element) element.textContent = message;
}

function setState(incoming) {
  const signature = JSON.stringify(incoming);
  if (stateSignature === signature) return;
  const starting = !state?.game && incoming.game;
  state = incoming;
  stateSignature = signature;
  if (starting && dialog.open) dialog.close();
  if (starting) showPlayers = false;
  render();
  if (starting) window.scrollTo(0, 0);
}

async function poll() {
  if (!token) return;
  const version = activeRequest;
  if (!busy) {
    try {
      const received = await request('/api/rooms/' + roomCode, { authorized: true });
      if (version === activeRequest) {
        if (roomError === '无法连接游戏服务器，请检查网络后重试。') updateRoomError('');
        setState(received);
      }
    } catch (error) {
      if (version === activeRequest) {
        if (error.status === 404 || error.status === 401) {
          clearRoom({ forget: true, retainCode: true });
          externalFormError = '这个房间已关闭，或会话已失效。请重新加入牌桌。';
          render();
          return;
        }
        updateRoomError(error.message);
        if (!state) {
          app.innerHTML = `<p class="error" role="alert">${escape(error.message)}</p>
            <p><button class="button small" id="leave" type="button" data-command="leave">返回首页</button></p>`;
        }
      }
    }
  }
  clearTimeout(pollTimer);
  if (token) pollTimer = setTimeout(poll, 850);
}

function clearRoom({ forget = false, retainCode = false } = {}) {
  activeRequest += 1;
  clearTimeout(pollTimer);
  if (roomCode && forget) {
    sessionStorage.removeItem(roomPrefix + roomCode);
    if (sessionStorage.getItem(lastRoomKey) === roomCode) sessionStorage.removeItem(lastRoomKey);
  }
  if (!retainCode) roomCode = '';
  history.replaceState(null, '', sessionURL(roomCode));
  token = '';
  state = null;
  stateSignature = '';
  roomError = '';
  externalFormError = '';
  busy = false;
  if (dialog.open) dialog.close();
  render();
}

function setBusy(disabled) {
  busy = disabled;
  // Keep field values and card dialogs in place while the server handles the request.
  for (const element of document.querySelectorAll('#entry-submit, [data-command^="act:"], #start, [data-command^="character:"], [data-position] button')) {
    if (disabled && !element.disabled) {
      element.dataset.waiting = 'true';
      element.disabled = true;
    } else if (!disabled && element.dataset.waiting) {
      delete element.dataset.waiting;
      element.disabled = false;
    }
  }
}

async function enter(form) {
  if (busy) return;
  const fields = new FormData(form);
  const mode = form.querySelector('[data-mode][aria-pressed="true"]').dataset.mode;
  const code = normalizeCode(fields.get('code'));
  const name = String(fields.get('name')).trim();
  const feedback = document.querySelector('#entry-error');
  if (!name || [...name].length > 18 || (mode === 'join' && code.length !== 6)) {
    feedback.textContent = !name || [...name].length > 18 ? '请输入 1 至 18 个字符的昵称。' : '请输入有效的 6 位房间码。';
    return;
  }
  feedback.textContent = '';
  setBusy(true);
  try {
    const session = await request(mode === 'join' ? `/api/rooms/${code}/join` : '/api/rooms', { method: 'POST', body: { name } });
    externalFormError = '';
    setBusy(false);
    await connect(session.code, session.token);
    window.scrollTo(0, 0);
  } catch (error) {
    feedback.textContent = error.message;
    setBusy(false);
  }
}

async function connect(code, credential) {
  clearTimeout(pollTimer);
  activeRequest += 1;
  roomCode = normalizeCode(code);
  token = credential;
  sessionStorage.setItem(roomPrefix + roomCode, token);
  sessionStorage.setItem(lastRoomKey, roomCode);
  history.replaceState(null, '', sessionURL(roomCode));
  await poll();
}

async function submitAction(action) {
  if (!action || busy) return;
  const version = ++activeRequest;
  updateRoomError('');
  document.querySelector('#dialog-error').textContent = '';
  setBusy(true);
  try {
    const incoming = await request(`/api/rooms/${roomCode}/action`, { method: 'POST', body: action, authorized: true });
    if (version === activeRequest) {
      if (dialog.open) dialog.close();
      setState(incoming);
    }
  } catch (error) {
    if (version === activeRequest) {
      if (dialog.open) document.querySelector('#dialog-error').textContent = error.message;
      else updateRoomError(error.message);
    }
  } finally {
    if (version === activeRequest) setBusy(false);
  }
}

function handChoices(moves) {
  if (moves.length < 3) return displayActions(moves, true, 'dialog-');
  const options = moves.map(move => `<option value="${actionIndex(move)}">${escape(move.label)}</option>`);
  return `<form class="inline-choice" data-position>
    <label for="dialog-target">选择操作<select id="dialog-target" name="action" required>
      <option value="" disabled selected>请选择（${moves.length} 项）</option>${options.join('')}
    </select></label>
    <button class="button primary" type="submit">确认</button>
  </form>`;
}

function renderCardDialog() {
  const card = cards.get(modalCard.id);
  if (!card) return;
  const fromHand = modalCard.uid && state?.game?.hand.some((item) => item.uid === modalCard.uid);
  if (modalCard.uid && !fromHand) return dialog.close();
  const moveSet = (state?.game?.actions || []).filter((action) => action.uid && action.uid === modalCard.uid);
  const guide = fromHand && state.game.phase === 'playing' ? roleGuide(myCharacter(state), true) : '';
  dialog.classList.toggle('with-role', Boolean(guide));
  document.querySelector('#dialog-title').textContent = card.name;
  dialogContent.innerHTML = `${imageOf(card.id, { eager: true, decorative: true })}
    <div class="dialog-details">
      <div class="dialog-copy">${cardCopy(card)}</div>
      ${guide}
    </div>
    ${moveSet.length ? `<div class="dialog-actions">${handChoices(moveSet)}</div>` : ''}`;
}

function showCard(id, uid) {
  if (!cards.has(id)) return;
  modalCard = { id, uid };
  document.querySelector('#dialog-error').textContent = '';
  renderCardDialog();
  if (!dialog.open) dialog.showModal();
}

async function copyInvitation() {
  const url = sessionURL(roomCode).href;
  try {
    if (!navigator.clipboard) throw new Error('clipboard unavailable');
    await navigator.clipboard.writeText(url);
    notify('邀请链接已复制');
  } catch {
    window.prompt('复制以下邀请链接并发给朋友', url);
  }
}

function selectMode(mode) {
  const joining = mode === 'join';
  const choices = document.querySelectorAll('#entry [data-mode]');
  for (const choice of choices) choice.setAttribute('aria-pressed', String(choice.dataset.mode === mode));
  const codeField = document.querySelector('#room-code-input');
  codeField.required = joining;
  codeField.closest('label').hidden = !joining;
  document.querySelector('#entry-submit').textContent = joining ? '加入牌桌' : '创建新牌桌';
  document.querySelector('#entry-error').textContent = '';
}

document.addEventListener('click', (event) => {
  const target = event.target.closest('button');
  if (!target) return;
  const { command, card, uid, mode } = target.dataset;
  if (mode) selectMode(mode);
  if (card) showCard(card, uid);
  if (command === 'skills') toggleSkills();
  if (command === 'players') {
    showPlayers = !showPlayers;
    target.setAttribute('aria-expanded', String(showPlayers));
    target.querySelector('.roster-label').textContent = showPlayers ? '收起' : '展开';
  }
  if (command === 'invite') copyInvitation();
  if (command === 'leave') clearRoom();
  if (command === 'resume') {
    const lastRoom = sessionStorage.getItem(lastRoomKey);
    const savedToken = sessionStorage.getItem(roomPrefix + lastRoom);
    if (lastRoom && savedToken) connect(lastRoom, savedToken);
  }
  if (command === 'start') submitAction({ type: 'start' });
  if (command?.startsWith('character:')) submitAction({ type: 'character', character: command.slice(10) });
  if (command?.startsWith('act:')) submitAction(state.game.actions[Number(command.slice(4))]?.action);
});

document.addEventListener('submit', (event) => {
  if (event.target.id === 'entry') {
    event.preventDefault();
    enter(event.target);
  }
  if (event.target.hasAttribute('data-position')) {
    event.preventDefault();
    const index = Number(new FormData(event.target).get('action'));
    submitAction(state.game.actions[index]?.action);
  }
});

dialog.addEventListener('close', () => { modalCard = null; });

async function boot() {
  try {
    const payload = await request('/assets/cards/cards.json');
    for (const card of payload) cards.set(card.id, card);
  } catch {
    externalFormError = '卡牌图片暂时无法加载，请刷新页面。';
  }
  if (token) await poll();
  else render();
}

boot();
