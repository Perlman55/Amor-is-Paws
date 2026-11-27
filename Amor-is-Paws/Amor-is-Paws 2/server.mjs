import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { basename, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { act, createGame, view } from './game.mjs';

const root = fileURLToPath(new URL('.', import.meta.url));
const cards = JSON.parse(await readFile(new URL('./assets/cards/cards.json', import.meta.url), 'utf8'));
const roles = cards.filter(card => card.type === 'character');
const rooms = new Map();
const mimeTypes = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
  ['.md', 'text/plain; charset=utf-8'],
  ['.png', 'image/png'],
]);
const publicFiles = new Map([
  ['/', 'public/index.html'],
  ['/app.js', 'public/app.js'],
  ['/styles.css', 'public/styles.css'],
  ['/rules', 'public/rules.html'],
]);

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function sendJson(response, status, body) {
  response.writeHead(status, {'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store'});
  response.end(JSON.stringify(body));
}

async function readJson(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 8192) throw new RequestError(413, '提交的内容太长。');
    chunks.push(chunk);
  }
  try {
    const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (data && typeof data === 'object' && !Array.isArray(data)) return data;
  } catch {
    // Malformed requests share the same response.
  }
  throw new RequestError(400, '请提交有效的游戏操作。');
}

function makePlayer(body) {
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (!name || [...name].length > 18 || /[\p{Cc}\p{Cf}]/u.test(name)) {
    throw new RequestError(400, '请输入 1 至 18 个字符的昵称。');
  }
  return {id: randomBytes(8).toString('hex'), token: randomBytes(24).toString('base64url'), name, character: null};
}

function publicState(room, player) {
  return {
    code: room.code,
    host: room.host,
    self: player.id,
    players: room.players.map(({id, name, character}) => ({id, name, character})),
    game: room.game ? view(room.game, player.id) : null,
  };
}

function applyAction(room, player, action) {
  if (room.game) {
    // Commit a complete legal action before making it visible to other players.
    const candidate = structuredClone(room.game);
    try {
      act(candidate, player.id, action);
      room.game = candidate;
    } catch (error) {
      throw new RequestError(409, error.message || '当前不能执行这个操作。');
    }
    return;
  }
  if (action.type === 'character') {
    if (!roles.some(role => role.id === action.character)) throw new RequestError(400, '请选择一名角色。');
    if (room.players.some(other => other !== player && other.character === action.character)) {
      throw new RequestError(409, '这个角色已被选走。');
    }
    player.character = action.character;
    return;
  }
  if (action.type !== 'start') throw new RequestError(409, '游戏还未开始。');
  if (player.id !== room.host) throw new RequestError(403, '只有房主可以开始对局。');
  if (room.players.length < 2 || room.players.some(member => !member.character)) {
    throw new RequestError(409, '至少需要 2 人，且所有玩家都要选好角色。');
  }
  room.game = createGame(room.players.map(({id, name, character}) => ({id, name, character})), cards);
}

async function handleApi(request, response, path) {
  if (path === '/api/rooms' && request.method === 'POST') {
    const player = makePlayer(await readJson(request));
    let code;
    do {
      code = randomBytes(3).toString('hex').toUpperCase();
    } while (rooms.has(code));
    rooms.set(code, {code, host: player.id, players: [player], game: null});
    return sendJson(response, 201, {code, token: player.token});
  }

  const match = /^\/api\/rooms\/([0-9a-f]{6})(?:\/(join|action))?$/i.exec(path);
  if (!match) throw new RequestError(404, '找不到这个页面。');
  const [, code, operation] = match;
  const room = rooms.get(code.toUpperCase());
  if (!room) throw new RequestError(404, '这个房间不存在。请核对房间号。');

  if (operation === 'join' && request.method === 'POST') {
    const player = makePlayer(await readJson(request));
    if (room.game) throw new RequestError(409, '这场游戏已经开始。');
    if (room.players.length >= roles.length) throw new RequestError(409, '房间已满。');
    room.players.push(player);
    return sendJson(response, 201, {code: room.code, token: player.token});
  }

  const header = request.headers.authorization;
  const player = room.players.find(member => header === `Bearer ${member.token}`);
  if (!player) throw new RequestError(401, '请先加入房间。');
  if (!operation && request.method === 'GET') return sendJson(response, 200, publicState(room, player));
  if (operation === 'action' && request.method === 'POST') {
    const action = await readJson(request);
    applyAction(room, player, action);
    return sendJson(response, 200, publicState(room, player));
  }
  throw new RequestError(405, '这个操作不受支持。');
}

async function serveFile(request, response, path) {
  if (!['GET', 'HEAD'].includes(request.method)) throw new RequestError(405, '这个操作不受支持。');
  const frontend = publicFiles.get(path);
  if (!frontend && !path.startsWith('/assets/') && !path.startsWith('/docs/')) {
    throw new RequestError(404, '找不到这个页面。');
  }
  const directory = frontend ? 'public' : path.split('/')[1];
  const base = resolve(root, directory);
  const file = resolve(root, frontend || path.slice(1));
  const type = mimeTypes.get(path === '/rules' ? '.html' : extname(file));
  if (!file.startsWith(base + sep) || basename(file).startsWith('.') || !type) {
    throw new RequestError(404, '找不到这个文件。');
  }
  let data;
  try {
    data = await readFile(file);
  } catch {
    throw new RequestError(404, '找不到这个文件。');
  }
  response.writeHead(200, {
    'Content-Type': type,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': type === 'image/png' ? 'public, max-age=3600' : 'no-cache',
    'Content-Length': data.length,
  });
  response.end(request.method === 'HEAD' ? undefined : data);
}

const server = createServer(async (request, response) => {
  try {
    const path = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    if (path.startsWith('/api/')) await handleApi(request, response, path);
    else await serveFile(request, response, path);
  } catch (error) {
    if (!error.status && !(error instanceof URIError)) console.error(error);
    if (!response.headersSent) {
      sendJson(response, error.status ?? (error instanceof URIError ? 400 : 500), {
        error: error.status ? error.message : '暂时无法完成请求。',
      });
    }
  }
});

const host = process.env.HOST || '127.0.0.1';
const port = Number(process.env.PORT || 4173);
server.listen(port, host, () => console.log(`Amor-is-Paws · http://${host}:${server.address().port}`));
