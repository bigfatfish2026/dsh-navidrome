/**
 * Navidrome / Subsonic 客户端（只用普通账号的只读 + 取流接口）
 *
 * 认证走 Subsonic 的 token 方式，不往 URL 里放明文密码：
 *   u=<用户名>&t=md5(密码 + salt)&s=<salt>
 * 每个请求现算一次 token，salt 随机 6 字节。
 *
 * 实测（Navidrome 0.64.2 / Subsonic 1.16.1）：
 * - /rest/ping.view 和 /rest/ping 都认，路径可以带不带 .view
 * - 认证失败统一回 status=failed + error.code=40
 * - stream / getCoverArt 对不存在的 id 也回 HTTP 200，错误藏在 body 里，
 *   所以这两个不能靠状态码判断，得看 content-type
 */
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';

/** 配置里可以写 ~/...（仓库不留家目录绝对路径），用的时候现展开。 */
function expandHome(p) {
  if (typeof p !== 'string' || !p.startsWith('~')) return p;
  return `${homedir()}${p.slice(1)}`;
}

/**
 * 读凭据文件。统一格式是 ~/.dsh/.env 那种 KEY=VALUE（默认 NAVIDROME_USER / NAVIDROME_PASS）；
 * 也兼容老的两行文件「第一行用户名、第二行密码」。读不到就返回空，回落到配置里的值。
 */
export function readCredentialFile(file, userKey = 'NAVIDROME_USER', passKey = 'NAVIDROME_PASS') {
  let raw = '';
  try {
    raw = readFileSync(file, 'utf8');
  } catch {
    return {};
  }
  const pick = (k) => {
    const m = raw.match(new RegExp('^' + k + '=(.*)$', 'm'));
    return m ? m[1].trim().replace(/^["']|["']$/g, '') : '';
  };
  const username = pick(userKey);
  const password = pick(passKey);
  if (username && password) return { username, password };
  const lines = raw.split(/\r?\n/).map((x) => x.trim()).filter((x) => x !== '');
  if (lines.length >= 2) return { username: lines[0], password: lines[1] };
  return {};
}

const API_VERSION = '1.16.1';
const CLIENT_NAME = 'dsh-navidrome';

/** Subsonic 错误码 → 人话 */
const SUB_ERRORS = {
  0: '服务端一般性错误',
  10: '缺必填参数',
  20: '客户端版本太旧',
  30: '客户端升级中',
  40: '用户名或密码不对',
  41: '账号未授权',
  42: '没登入',
  43: '不允许下载',
  44: '播放器太旧',
  50: '没权限',
  60: '转码不支持',
  70: '服务端错误',
};

export class NavidromeError extends Error {
  constructor(message, code = 0) {
    super(message);
    this.name = 'NavidromeError';
    this.code = code;
  }
}

export class NavidromeClient {
  constructor(cfg = {}) {
    this.baseUrl = String(cfg.baseUrl || 'http://localhost:4533').replace(/\/+$/, '');
    const credFile =
      expandHome(cfg.credentialFile) || `${homedir()}/.dsh/credentials/navidrome.env`;
    const creds = readCredentialFile(credFile, cfg.usernameKey || 'NAVIDROME_USER', cfg.passwordKey || 'NAVIDROME_PASS');
    this.username = cfg.username || creds.username || '';
    this.password = cfg.password || creds.password || '';
    this.clientName = cfg.clientName || CLIENT_NAME;
    this.timeoutMs = Number(cfg.timeoutMs || 12000);
  }

  /** 当前时刻要用的认证参数：u / t / s */
  #authParams() {
    if (!this.username || !this.password) {
      throw new NavidromeError('没配账号密码（username / password）', 40);
    }
    const salt = randomBytes(6).toString('hex');
    const token = createHash('md5').update(this.password + salt).digest('hex');
    return { u: this.username, t: token, s: salt };
  }

  /** 拼一个带认证的完整 URL（取流/封面这种要交给外部播放器时用） */
  buildUrl(endpoint, params = {}) {
    const qs = new URLSearchParams({
      ...this.#authParams(),
      v: API_VERSION,
      c: this.clientName,
      ...Object.fromEntries(
        Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== ''),
      ),
    });
    return `${this.baseUrl}/rest/${endpoint}?${qs.toString()}`;
  }

  /** 调一个返回 JSON 的端点，失败抛 NavidromeError */
  async request(endpoint, params = {}) {
    const url = this.buildUrl(endpoint, { f: 'json', ...params });
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), this.timeoutMs);
    let resp;
    try {
      resp = await fetch(url, { headers: { Accept: 'application/json' }, signal: ac.signal });
    } catch (err) {
      clearTimeout(timer);
      const msg =
        err?.name === 'AbortError' ? `请求超时（${this.timeoutMs}ms）` : `连不上 Navidrome：${err?.message || err}`;
      throw new NavidromeError(msg, 0);
    }
    clearTimeout(timer);

    const text = await resp.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      throw new NavidromeError(`${endpoint} 返回的不是 JSON（HTTP ${resp.status}）`, 0);
    }
    const body = data?.['subsonic-response'];
    if (!body) throw new NavidromeError(`${endpoint} 返回结构不对`, 0);
    if (body.status !== 'ok') {
      const code = Number(body.error?.code ?? 0);
      const raw = body.error?.message || '';
      throw new NavidromeError(`Navidrome 拒绝：${SUB_ERRORS[code] || raw || `错误码 ${code}`}${raw && SUB_ERRORS[code] ? `（${raw}）` : ''}`, code);
    }
    return body;
  }

  /** 服务器版本与能力，也当作连通性探针 */
  async ping() {
    const b = await this.request('ping');
    return {
      version: String(b.version || ''),
      type: String(b.type || ''),
      serverVersion: String(b.serverVersion || ''),
      openSubsonic: b.openSubsonic === true,
    };
  }

  async getMusicFolders() {
    const b = await this.request('getMusicFolders');
    return (b.musicFolders?.musicFolder || []).map((f) => ({
      id: String(f.id ?? ''),
      name: String(f.name ?? ''),
    }));
  }

  async search3(query, { songCount = 20, albumCount = 10, artistCount = 10 } = {}) {
    const b = await this.request('search3', {
      query,
      songCount: String(songCount),
      albumCount: String(albumCount),
      artistCount: String(artistCount),
    });
    const r = b.searchResult3 || {};
    return {
      artists: (r.artist || []).map(artistSummary),
      albums: (r.album || []).map(albumSummary),
      songs: (r.song || []).map(songSummary),
    };
  }

  async getArtists() {
    const b = await this.request('getArtists');
    const idx = b.artists?.index || [];
    return idx.flatMap((i) => (i.artist || []).map(artistSummary));
  }

  async getArtist(id) {
    const b = await this.request('getArtist', { id });
    return {
      artist: artistSummary(b.artist || {}),
      albums: (b.artist?.album || []).map(albumSummary),
    };
  }

  async getAlbumList2(type = 'newest', { size = 20, offset = 0, genre, fromYear, toYear } = {}) {
    const b = await this.request('getAlbumList2', {
      type,
      size: String(size),
      offset: String(offset),
      genre,
      fromYear: fromYear ? String(fromYear) : undefined,
      toYear: toYear ? String(toYear) : undefined,
    });
    return (b.albumList2?.album || []).map(albumSummary);
  }

  async getAlbum(id) {
    const b = await this.request('getAlbum', { id });
    return {
      album: albumSummary(b.album || {}),
      songs: (b.album?.song || []).map(songSummary),
    };
  }

  async getRandomSongs({ size = 20, genre, fromYear, toYear } = {}) {
    const b = await this.request('getRandomSongs', {
      size: String(size),
      genre,
      fromYear: fromYear ? String(fromYear) : undefined,
      toYear: toYear ? String(toYear) : undefined,
    });
    return (b.randomSongs?.song || []).map(songSummary);
  }

  async getSongsByGenre(genre, { count = 20, offset = 0 } = {}) {
    const b = await this.request('getSongsByGenre', {
      genre,
      count: String(count),
      offset: String(offset),
    });
    return (b.songsByGenre?.song || []).map(songSummary);
  }

  async getGenres() {
    const b = await this.request('getGenres');
    return (b.genres?.genre || []).map((g) => ({
      name: String(g.value || g.name || ''),
      songCount: Number(g.songCount || 0),
      albumCount: Number(g.albumCount || 0),
    }));
  }

  async getLyrics({ id, artist, title } = {}) {
    const b = await this.request('getLyrics', { id, artist, title });
    const l = b.lyrics || {};
    return { artist: String(l.artist || ''), title: String(l.title || ''), text: String(l.value || '') };
  }

  async getSong(id) {
    const b = await this.request('getSong', { id });
    return songSummary(b.song || {});
  }

  /** 先搞清楚这个 id 是歌、专辑还是艺人（stream 三类都收） */
  async resolve(id) {
    const tries = [
      ['song', () => this.getSong(id)],
      ['album', async () => (await this.getAlbum(id)).album],
      ['artist', async () => (await this.getArtist(id)).artist],
    ];
    let lastErr = null;
    for (const [kind, fn] of tries) {
      try {
        const item = await fn();
        return { kind, item };
      } catch (err) {
        lastErr = err;
        // 40/50 这种认证/权限错误没必要再试下一类
        if (err?.code === 40 || err?.code === 50) break;
      }
    }
    // 三种都试过：主句用我们自己的话，服务端原话放括号里备查，
    // 免得模型只看到 Artist not found 以为要换个艺人 id 再试
    throw new NavidromeError(
      `id 没对上任何歌/专辑/艺人（服务端最后一次：${lastErr?.message || '没返回错误信息'}）`,
      70,
    );
  }
}

/** 曲目摘要：删掉 path/size 这类又长又没用的字段，保留能判断音质和归属的 */
export function songSummary(s = {}) {
  const out = {
    id: String(s.id ?? ''),
    title: String(s.title ?? ''),
    artist: String(s.artist ?? ''),
    album: String(s.album ?? ''),
  };
  if (s.artistId) out.artistId = String(s.artistId);
  if (s.albumId) out.albumId = String(s.albumId);
  if (s.track) out.track = Number(s.track);
  if (s.year) out.year = Number(s.year);
  if (s.duration) out.durationSec = Number(s.duration);
  if (s.suffix) out.format = String(s.suffix);
  if (s.bitRate) out.bitRateKbps = Number(s.bitRate);
  if (s.size) out.sizeMB = Math.round(Number(s.size) / 1048576);
  if (s.genre) out.genre = String(s.genre);
  if (s.coverArt) out.coverArt = String(s.coverArt);
  if (s.userRating) out.rating = Number(s.userRating);
  if (s.starred) out.starred = true;
  return out;
}

export function albumSummary(a = {}) {
  const out = {
    id: String(a.id ?? ''),
    name: String(a.name ?? ''),
    artist: String(a.artist ?? a.displayArtist ?? ''),
  };
  if (a.artistId) out.artistId = String(a.artistId);
  if (a.year) out.year = Number(a.year);
  if (a.songCount) out.songCount = Number(a.songCount);
  if (a.duration) out.durationMin = Math.round(Number(a.duration) / 60);
  if (a.genre) out.genre = String(a.genre);
  if (a.coverArt) out.coverArt = String(a.coverArt);
  if (a.created) out.created = String(a.created).slice(0, 10);
  if (a.userRating) out.rating = Number(a.userRating);
  if (a.starred) out.starred = true;
  return out;
}

export function artistSummary(a = {}) {
  const out = {
    id: String(a.id ?? ''),
    name: String(a.name ?? ''),
  };
  if (a.albumCount != null) out.albumCount = Number(a.albumCount);
  if (a.coverArt) out.coverArt = String(a.coverArt);
  if (a.starred) out.starred = true;
  return out;
}

/** 秒 → "3:07"，给播报用 */
export function mmss(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
