import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  NavidromeClient,
  NavidromeError,
  readCredentialFile,
  songSummary,
  albumSummary,
  artistSummary,
  mmss,
} from '../lib/nd.js';

test('songSummary 压出能播能认的字段', () => {
  const s = songSummary({
    id: '0zC19S19g8N7czYewUslCU',
    title: 'Lament',
    artist: '藍井艾露',
    album: 'BEST -E-',
    albumId: 'Aa1',
    artistId: 'Bb2',
    track: 11,
    year: 2016,
    duration: 319,
    suffix: 'flac',
    bitRate: 4616,
    size: 185569295,
    coverArt: 'mf-0zC1',
    userRating: 4,
    path: '藍井艾露/BEST -E-/01-11 - Lament.flac',
    isDir: false,
  });
  assert.equal(s.title, 'Lament');
  assert.equal(s.artist, '藍井艾露');
  assert.equal(s.durationSec, 319);
  assert.equal(s.format, 'flac');
  assert.equal(s.bitRateKbps, 4616);
  assert.equal(s.sizeMB, 177);
  assert.equal(s.rating, 4);
  // path / isDir 这种又长又没用的不该带出来
  assert.equal(s.path, undefined);
  assert.equal(s.isDir, undefined);
  assert.equal(mmss(s.durationSec), '5:19');
});

test('albumSummary / artistSummary 兜住缺字段', () => {
  const a = albumSummary({ id: 'x', name: 'RAY', artist: 'BUMP OF CHICKEN', year: 2014, duration: 4654 });
  assert.equal(a.durationMin, 78);
  assert.equal(a.songCount, undefined);
  const ar = artistSummary({ id: 'y', name: '9Lana', albumCount: 3 });
  assert.equal(ar.albumCount, 3);
  assert.equal(artistSummary({}).name, '');
});

test('buildUrl 用 token 认证，不出现明文密码', () => {
  const c = new NavidromeClient({ baseUrl: 'https://nd.example', username: 'u1', password: 'p@ss word' });
  const url = new URL(c.buildUrl('stream', { id: 'abc' }));
  assert.equal(url.origin + url.pathname, 'https://nd.example/rest/stream');
  assert.equal(url.searchParams.get('u'), 'u1');
  assert.equal(url.searchParams.get('v'), '1.16.1');
  assert.equal(url.searchParams.get('c'), 'dsh-navidrome');
  assert.equal(url.searchParams.get('id'), 'abc');
  assert.ok(url.searchParams.get('t'));
  assert.ok(url.searchParams.get('s'));
  assert.equal(url.href.includes('p@ss'), false);
  assert.equal(url.href.includes('p%40ss'), false);
});

test('baseUrl 结尾斜杠会被吃掉', () => {
  const c = new NavidromeClient({ baseUrl: 'https://nd.example///', username: 'u', password: 'p' });
  assert.equal(c.baseUrl, 'https://nd.example');
});

test('没配账号密码时取 URL 要明确报错', () => {
  // 必须指到不存在的凭据文件：默认路径在本机会读到真凭据，那样这条永远不触发
  const c = new NavidromeClient({
    baseUrl: 'https://nd.example',
    username: '',
    password: '',
    credentialFile: join(tmpdir(), 'nd-no-such-cred.env'),
  });
  assert.throws(() => c.buildUrl('ping'), (err) => err instanceof NavidromeError && /没配账号密码/.test(err.message));
});

test('连不上时给的是人话', async () => {
  const c = new NavidromeClient({ baseUrl: 'http://127.0.0.1:1', username: 'u', password: 'p', timeoutMs: 2000 });
  await assert.rejects(() => c.request('ping'), /连不上 Navidrome/);
});

test('readCredentialFile 读两行，缺文件不炸', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ndcred-'));
  const f = join(dir, 'cred.txt');
  writeFileSync(f, 'myuser\nmy pass\r\n');
  const c = new NavidromeClient({ baseUrl: 'https://nd.example', credentialFile: f });
  assert.equal(c.username, 'myuser');
  assert.equal(c.password, 'my pass');
  assert.equal(readCredentialFile(join(dir, 'nope.txt')).username, undefined);
  rmSync(dir, { recursive: true, force: true });
});

test('配置里显式给的账号优先于凭据文件', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ndcred2-'));
  const f = join(dir, 'cred.txt');
  writeFileSync(f, 'fileuser\nfilepass\n');
  const c = new NavidromeClient({ username: 'cfguser', credentialFile: f });
  assert.equal(c.username, 'cfguser');
  assert.equal(c.password, 'filepass');
  rmSync(dir, { recursive: true, force: true });
});
