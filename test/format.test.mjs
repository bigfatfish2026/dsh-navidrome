/**
 * 输出格式的测试：重点就一条——每行都得带 id，play 只吃 id 才接得上。
 *
 * 这里不 import lib/index.js：那边依赖 @deepseek-ai/dsh-tools，纯测试环境装不全。
 * 所以把格式化抽在 lib/format.js，本文件直接测它；
 * API 那一层用假 fetch 喂真形状的响应，跑通 search3 → 行 的完整链路。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { NavidromeClient } from '../lib/nd.js';
import {
  songLine,
  songLines,
  albumLine,
  albumLines,
  artistLine,
  artistLines,
  isMusicId,
  playIdError,
} from '../lib/format.js';

// 2026-11-04 真机抓的字段（id 就是库里那只「鳥の詩」）
const SONG = {
  id: '1CqeqbNyN1oEb4dtPda6YO',
  title: '鳥の詩',
  artist: 'Lia',
  album: 'AIR Original SoundTrack',
  albumId: '1tMiaIRNql6POqNNQFBUJw',
  artistId: '2TuV78S6uniNH1geJUzfzk',
  track: 3,
  year: 2002,
  durationSec: 368,
  format: 'flac',
  bitRateKbps: 977,
  sizeMB: 43,
  genre: 'Soundtrack',
  coverArt: 'mf-1CqeqbNyN1oEb4dtPda6YO_28497910f8c1c34f',
};

const ALBUM = {
  id: '1tMiaIRNql6POqNNQFBUJw',
  name: 'AIR Original SoundTrack',
  artist: 'Lia',
  year: 2002,
  songCount: 1,
  durationMin: 6,
  genre: 'Soundtrack',
};

const ARTIST = { id: '2TuV78S6uniNH1geJUzfzk', name: 'Lia', albumCount: 4 };

test('song 行：类型 + id + 标题 + 括号信息，id 在第二个字段', () => {
  const line = songLine(SONG);
  assert.equal(
    line,
    'song   1CqeqbNyN1oEb4dtPda6YO  鳥の詩 - Lia（AIR Original SoundTrack · 6:08 · flac 977kbps）',
  );
  // 拿行里第二个空格段就是 id —— 模型和人都能这么切
  assert.equal(line.split(/\s+/)[0], 'song');
  assert.equal(line.split(/\s+/)[1], SONG.id);
});

test('song 行缺字段不炸，也不吐 undefined', () => {
  const line = songLine({ id: 'x'.repeat(22), title: '无信息' });
  assert.equal(line, `song   ${'x'.repeat(22)}  无信息`);
  assert.equal(songLine({}).includes('undefined'), false);
  // 专辑详情里不重复专辑名
  assert.equal(songLine(SONG, { noAlbum: true }).includes('AIR Original SoundTrack'), false);
});

test('album 行：曲数 · 时长 · 年，id 在第二个字段', () => {
  const line = albumLine(ALBUM);
  assert.equal(line, 'album  1tMiaIRNql6POqNNQFBUJw  AIR Original SoundTrack - Lia（1 首 · 6 分 · 2002）');
  assert.equal(line.split(/\s+/)[1], ALBUM.id);
  assert.match(albumLine(ALBUM, { genre: true }), /Soundtrack）/);
});

test('artist 行：名字 + 专辑数，id 在第二个字段', () => {
  const line = artistLine(ARTIST);
  assert.equal(line, 'artist 2TuV78S6uniNH1geJUzfzk  Lia（4 张）');
  assert.equal(line.split(/\s+/)[1], ARTIST.id);
  assert.equal(artistLine({ id: 'y'.repeat(22), name: '9Lana' }), `artist ${'y'.repeat(22)}  9Lana`);
});

test('一组行每行都带 id，空数组给空串', () => {
  const lines = songLines([SONG, SONG]).split('\n');
  assert.equal(lines.length, 2);
  for (const l of lines) assert.equal(l.split(/\s+/)[1], SONG.id);
  assert.equal(songLines([]), '');
  assert.ok(albumLines([ALBUM]).startsWith('album '));
  assert.ok(artistLines([ARTIST]).startsWith('artist '));
});

test('search3 的响应 mock 掉之后，输出行里确实有 id', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => ({
    status: 200,
    async text() {
      return JSON.stringify({
        'subsonic-response': {
          status: 'ok',
          version: '1.16.1',
          searchResult3: {
            artist: [{ id: ARTIST.id, name: 'Lia', albumCount: 4 }],
            album: [{ id: ALBUM.id, name: ALBUM.name, artist: 'Lia', year: 2002, songCount: 1 }],
            song: [SONG],
          },
        },
      });
    },
  }));

  const c = new NavidromeClient({ baseUrl: 'https://nd.example', username: 'u', password: 'p' });
  const r = await c.search3('鳥の詩');
  const out = [artistLines(r.artists), albumLines(r.albums), songLines(r.songs)].join('\n');

  assert.match(out, new RegExp(`song\\s+${SONG.id}\\s+鳥の詩 - Lia`));
  assert.match(out, new RegExp(`album\\s+${ALBUM.id}\\s+AIR Original SoundTrack`));
  assert.match(out, new RegExp(`artist\\s+${ARTIST.id}\\s+Lia`));
  // 行数 = 3 类各 1 条，没有空行
  assert.equal(out.split('\n').filter(Boolean).length, 3);
});

test('isMusicId 认 id、挡歌名', () => {
  assert.equal(isMusicId('1CqeqbNyN1oEb4dtPda6YO'), true);
  assert.equal(isMusicId(' 1CqeqbNyN1oEb4dtPda6YO '), true);
  assert.equal(isMusicId('0b3c0d7e-1f4a-4c8b-9d2e-5a6b7c8d9e0f'), true);
  // 这些都不是 id，play 该当场拒绝，而不是去问服务器
  assert.equal(isMusicId(''), false);
  assert.equal(isMusicId('   '), false);
  assert.equal(isMusicId('鳥の詩'), false);
  assert.equal(isMusicId('Lia - 鳥の詩'), false);
  assert.equal(isMusicId('artist:"Lia"'), false);
  assert.equal(isMusicId('abc'), false); // 太短，不像 id
});

test('play 的非 id 报错要说清「先用 search 拿 id」', () => {
  const msg = playIdError('鳥の詩');
  assert.match(msg, /不是 id/);
  assert.match(msg, /navidrome_search/);
  assert.match(msg, /鳥の詩/); // 把收到的原样回显，模型好自查
  assert.match(playIdError(''), /id 是空的/);
  // 长输入截断，别把整段歌词糊进报错
  assert.equal(playIdError('长'.repeat(100)).includes('长'.repeat(60)), false);
});

test('resolve 三种都查不到时，主句是自己的话，服务端原话只进括号', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => ({
    status: 200,
    async text() {
      return JSON.stringify({
        'subsonic-response': { status: 'failed', error: { code: 70, message: 'Artist not found' } },
      });
    },
  }));
  const c = new NavidromeClient({ baseUrl: 'https://nd.example', username: 'u', password: 'p' });
  await assert.rejects(
    () => c.resolve('0000000000000000000000'),
    (err) => {
      assert.equal(err.code, 70);
      // 不能让模型只看到 Artist not found 就去换艺人 id
      assert.match(err.message, /^id 没对上任何歌\/专辑\/艺人/);
      assert.ok(err.message.indexOf('Artist not found') > err.message.indexOf('服务端最后一次'));
      return true;
    },
  );
});
