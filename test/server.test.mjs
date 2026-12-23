import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { request } from 'node:http';
import { after, before, describe, test } from 'node:test';

let server;
let base;
const controller = new AbortController();

before(async () => {
  server = spawn(process.execPath, ['server.mjs'], {
    cwd: new URL('..', import.meta.url),
    env: { ...process.env, HOST: '127.0.0.1', PORT: '0' },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const [line] = await once(server.stdout, 'data');
  base = String(line).match(/http:\S+/)[0];
});

after(() => {
  controller.abort();
  server.kill();
});

async function post(path, body, token) {
  const response = await fetch(base + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
  const result = await response.json();
  assert.ok(response.ok, result.error);
  return result;
}

async function connect({ code, token }, answers = true) {
  const own = new AbortController();
  const response = await fetch(`${base}/api/rooms/${code}/stream`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.any([own.signal, controller.signal]),
  });
  assert.equal(response.status, 200);
  const stream = { text: '', ended: false, close: () => own.abort() };
  stream.state = () => JSON.parse(stream.text.split('\n\n').findLast((frame) => frame.startsWith('data: ')).slice(6));
  (async () => {
    try {
      for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
        stream.text += chunk;
        if (answers && chunk.includes(': heartbeat')) await post(`/api/rooms/${code}/action`, { type: 'alive' }, token);
      }
    } catch {
      // The test closed this connection.
    }
    stream.ended = true;
  })();
  return stream;
}

async function until(check, timeout = 3000) {
  const limit = Date.now() + timeout;
  while (!check()) {
    assert.ok(Date.now() < limit, `等不到：${check}`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

describe('伺服器', { concurrency: true }, () => {
  test('無法解析的網址回傳 400', async () => {
    const outgoing = request(base, { path: '//' }).end();
    const [response] = await once(outgoing, 'response');
    response.resume();
    assert.equal(response.statusCode, 400);
  });

  test('座位連線滿額時由新連線取代最舊的連線，座位保持在線', async () => {
    const seat = await post('/api/rooms', { name: '甲' });
    const streams = [];
    for (let index = 0; index < 4; index++) streams.push(await connect(seat));
    await until(() => streams[0].ended);
    assert.match(streams[0].text, /event: replaced/);
    await until(() => streams[3].text.includes('data: '));
    assert.deepEqual(streams.slice(1).map(({ ended }) => ended), [false, false, false]);
    assert.equal(streams[3].state().players[0].connected, true);
  });

  test('主機當天神的房間不需暱稱，開局後主機仍在，主機離開會關閉房間', async () => {
    const table = await post('/api/rooms', { table: true });
    const screen = await connect(table);
    for (const name of ['甲', '乙', '丙', '丁']) await connect(await post(`/api/rooms/${table.code}/join`, { name }));
    await until(() => screen.text.includes('data: ') && screen.state().players.filter(({ connected }) => connected).length === 4);
    const { narratorId, hostId, phaseId } = screen.state();
    assert.equal(hostId, narratorId);
    await post(`/api/rooms/${table.code}/action`, { type: 'start', phaseId }, table.token);
    await until(() => screen.state().phase === 'deal');
    await post(`/api/rooms/${table.code}/action`, { type: 'advance', phaseId: screen.state().phaseId }, table.token);
    await until(() => screen.state().nightStep === 'close');
    await post(`/api/rooms/${table.code}/action`, { type: 'leave' }, table.token);
    await until(() => screen.ended);
    await assert.rejects(post(`/api/rooms/${table.code}/join`, { name: '甲' }), /找不到這個房間/);
  });

  test('對局中房主短暫斷線保留身分，離線滿 15 秒才移交', async () => {
    const host = await post('/api/rooms', { name: '房主' });
    const seats = [host];
    for (const name of ['乙', '丙', '丁']) seats.push(await post(`/api/rooms/${host.code}/join`, { name }));
    const streams = [];
    for (const seat of seats) streams.push(await connect(seat));
    const guest = streams[1];
    await until(() => guest.text.includes('data: ') && guest.state().players.every(({ connected }) => connected));
    const hostId = host.state.you.id;
    const hostOnline = () => guest.state().players.find(({ id }) => id === hostId).connected;
    await post(`/api/rooms/${host.code}/action`, { type: 'start', phaseId: guest.state().phaseId }, host.token);

    streams[0].close();
    await until(() => !hostOnline());
    assert.equal(guest.state().hostId, hostId);
    const returned = await connect(host);
    await until(hostOnline);
    assert.equal(guest.state().hostId, hostId);

    returned.close();
    await until(() => !hostOnline());
    await until(() => guest.state().hostId !== hostId, 17_000);
  });

  test('對局中可用原暱稱取回離線座位，在線座位和舊憑證不能使用', async () => {
    const host = await post('/api/rooms', { name: '房主' });
    const seats = [host];
    for (const name of ['Amy', '丙', '丁']) seats.push(await post(`/api/rooms/${host.code}/join`, { name }));
    const join = (name) => post(`/api/rooms/${host.code}/join`, { name });
    await assert.rejects(join('Amy'), /已有人使用/);

    const streams = [];
    for (const seat of seats) streams.push(await connect(seat));
    await until(() => streams[0].text.includes('data: ') && streams[0].state().players.every(({ connected }) => connected));
    await post(`/api/rooms/${host.code}/action`, { type: 'start', phaseId: streams[0].state().phaseId }, host.token);
    await assert.rejects(join('Amy'), /仍在線/);
    await assert.rejects(join('陌生人'), /已經開局/);

    streams[1].close();
    await until(() => !streams[0].state().players[1].connected);
    const back = await join('amy');
    assert.equal(back.state.you.id, seats[1].state.you.id);
    await connect(back);
    await until(() => streams[0].state().players[1].connected);
    await assert.rejects(post(`/api/rooms/${host.code}/action`, { type: 'pause' }, seats[1].token), /座位已失效/);
  });

  test('沒有回應心跳的座位會離線並可用暱稱取回，有回應的座位保持在線', async () => {
    const host = await post('/api/rooms', { name: '房主' });
    const lost = await post(`/api/rooms/${host.code}/join`, { name: '失聯' });
    const stream = await connect(host);
    const silent = await connect(lost, false);
    const online = () => stream.state().players.map(({ connected }) => connected);
    await until(() => stream.text.includes('data: ') && online().every(Boolean));
    await until(() => silent.ended, 28_000);
    await until(() => !online()[1]);
    assert.equal(online()[0], true);
    assert.equal(stream.ended, false);
    const back = await post(`/api/rooms/${host.code}/join`, { name: '失聯' });
    assert.equal(back.state.you.id, lost.state.you.id);
  });
});
