/**
 * dsh-navidrome — 用普通账号的 Navidrome(Subsonic) 接口，把「搜 / 列 / 取播放地址」做成工具
 *
 * 覆盖：ping、getMusicFolders、getArtists、getArtist、getAlbumList2、getAlbum、
 *       search3、getRandomSongs、getSongsByGenre、getGenres、getLyrics、
 *       stream、getCoverArt
 * 没做的：一切改状态的接口（star/scrobble/歌单/评分/书签），以及要管理员或服务端开关的
 *       startScan / 电台 / 分享 / jukebox —— 要的话单独开开关再加。
 */
import z from '@deepseek-ai/schemastery';
import { defineTool } from '@deepseek-ai/dsh-tools';
import { NavidromeClient, mmss } from './nd.js';

export const name = 'dsh-navidrome';
export const inject = ['tools'];

export const Config = z.object({
  baseUrl: z.string().default('https://nd.cerallin.top'),
  username: z.string().default(''),
  password: z.string().default(''),
  credentialFile: z.string().default(''),
  usernameKey: z.string().default('NAVIDROME_USER'),
  passwordKey: z.string().default('NAVIDROME_PASS'),
  clientName: z.string().default('dsh-navidrome'),
  timeoutMs: z.number().step(500).min(1000).default(12000),
});

const errText = (err) => (err && err.message ? err.message : String(err));

const ALBUM_LIST_TYPES = new Set([
  'newest',
  'recent',
  'recentlyAdded',
  'frequent',
  'random',
  'alphabeticalByName',
  'alphabeticalByArtist',
  'starred',
  'byYear',
  'byGenre',
]);

/** 一行一首歌：曲名 - 艺人（专辑 · 3:07 · flac 4616kbps） */
function songLine(s, n) {
  const bits = [s.title || '(无题)'];
  if (s.artist) bits.push(`- ${s.artist}`);
  const tail = [];
  if (s.album) tail.push(s.album);
  if (s.durationSec) tail.push(mmss(s.durationSec));
  if (s.format) tail.push(`${s.format}${s.bitRateKbps ? ` ${s.bitRateKbps}kbps` : ''}`);
  const line = `${n}. ${bits.join(' ')}`;
  return tail.length ? `${line}（${tail.join(' · ')}）` : line;
}

function albumLine(a, n) {
  const bits = [`${n}. ${a.name}`];
  if (a.artist) bits.push(`- ${a.artist}`);
  const tail = [];
  if (a.year) tail.push(String(a.year));
  if (a.songCount) tail.push(`${a.songCount} 首`);
  if (a.durationMin) tail.push(`${a.durationMin} 分`);
  return tail.length ? `${bits.join(' ')}（${tail.join(' · ')}）` : bits.join(' ');
}

export function apply(ctx, config) {
  const cfg = { ...config };
  let client = null;
  const nd = () => (client ??= new NavidromeClient(cfg));

  // ── 1. 库列表 ────────────────────────────────────────────────
  ctx.tools.register(
    defineTool({
      name: 'navidrome_libraries',
      description:
        '列 Navidrome 上这个账号能看到的音乐库，顺带报服务器版本。问「音乐库在哪 / 有几个库 / 服务器什么版本」时用。',
      parameters: {},
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ok: { type: 'boolean', required: true },
            server: { type: 'object', additionalProperties: true },
            libraries: { type: 'array' },
            error: { type: 'string' },
          },
        },
        render: (_a, v) =>
          v.ok
            ? [
                {
                  type: 'text',
                  text:
                    `Navidrome ${v.server.serverVersion || ''}（Subsonic ${v.server.version}），` +
                    `${v.libraries.length} 个库：` +
                    v.libraries.map((l) => l.name || `#${l.id}`).join('、'),
                },
              ]
            : [{ type: 'text', text: `没读到库：${v.error}` }],
      },
      async execute() {
        try {
          const c = nd();
          const [server, libraries] = await Promise.all([c.ping(), c.getMusicFolders()]);
          return { ok: true, server, libraries };
        } catch (err) {
          return { ok: false, server: {}, libraries: [], error: errText(err) };
        }
      },
    }),
  );

  // ── 2. 搜索 ──────────────────────────────────────────────────
  ctx.tools.register(
    defineTool({
      name: 'navidrome_search',
      description:
        '在 Navidrome 里搜歌、专辑、艺人，一次全给。问「有没有 xx 这首 / 搜一下 xx」时用。只支持普通关键词，不吃 Lucene 语法。',
      parameters: {
        query: { type: 'string', required: true, description: '关键词：歌名、专辑名、艺人名都行' },
        songCount: { type: 'number', description: '最多几首歌，默认 15' },
        albumCount: { type: 'number', description: '最多几张专辑，默认 8' },
        artistCount: { type: 'number', description: '最多几个艺人，默认 5' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ok: { type: 'boolean', required: true },
            query: { type: 'string' },
            artists: { type: 'array' },
            albums: { type: 'array' },
            songs: { type: 'array' },
            error: { type: 'string' },
          },
        },
        render: (_a, v) => {
          if (!v.ok) return [{ type: 'text', text: `搜索失败：${v.error}` }];
          if (!v.songs.length && !v.albums.length && !v.artists.length) {
            return [{ type: 'text', text: `「${v.query}」一首都没搜到。` }];
          }
          const lines = [];
          if (v.artists.length) {
            lines.push('艺人：' + v.artists.map((a) => `${a.name}（${a.albumCount ?? 0} 张）`).join('、'));
          }
          if (v.albums.length) lines.push('专辑：\n' + v.albums.map((a, n) => albumLine(a, n + 1)).join('\n'));
          if (v.songs.length) lines.push('歌曲：\n' + v.songs.map((s, n) => songLine(s, n + 1)).join('\n'));
          return [{ type: 'text', text: lines.join('\n') }];
        },
      },
      async execute(args = {}) {
        const query = String(args.query || '').trim();
        if (!query) {
          return { ok: false, query, artists: [], albums: [], songs: [], error: 'query 不能是空的' };
        }
        try {
          const r = await nd().search3(query, {
            songCount: Math.max(0, Math.min(50, Number(args.songCount) || 15)),
            albumCount: Math.max(0, Math.min(30, Number(args.albumCount) || 8)),
            artistCount: Math.max(0, Math.min(20, Number(args.artistCount) || 5)),
          });
          return { ok: true, query, ...r };
        } catch (err) {
          return { ok: false, query, artists: [], albums: [], songs: [], error: errText(err) };
        }
      },
    }),
  );

  // ── 3. 艺人清单 ──────────────────────────────────────────────
  ctx.tools.register(
    defineTool({
      name: 'navidrome_artists',
      description: '列出音乐库里所有艺人（带专辑数）。问「库里都有谁 / 有哪些歌手」时用。',
      parameters: {
        limit: { type: 'number', description: '最多返回几个，默认 100；填 0 表示全给' },
        contains: { type: 'string', description: '只留名字里含这个词的艺人' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ok: { type: 'boolean', required: true },
            total: { type: 'number' },
            artists: { type: 'array' },
            error: { type: 'string' },
          },
        },
        render: (_a, v) => {
          if (!v.ok) return [{ type: 'text', text: `读不到艺人：${v.error}` }];
          if (!v.artists.length) return [{ type: 'text', text: '一个艺人都没有。' }];
          return [
            {
              type: 'text',
              text:
                `共 ${v.total} 个艺人，这里列 ${v.artists.length} 个：\n` +
                v.artists.map((a, n) => `${n + 1}. ${a.name}${a.albumCount ? `（${a.albumCount} 张）` : ''}`).join('\n'),
            },
          ];
        },
      },
      async execute(args = {}) {
        try {
          let list = await nd().getArtists();
          const total = list.length;
          const kw = String(args.contains || '').trim().toLowerCase();
          if (kw) list = list.filter((a) => a.name.toLowerCase().includes(kw));
          const limit = Number(args.limit);
          const n = Number.isFinite(limit) ? Math.max(0, limit) : 100;
          if (n > 0) list = list.slice(0, n);
          return { ok: true, total, artists: list };
        } catch (err) {
          return { ok: false, total: 0, artists: [], error: errText(err) };
        }
      },
    }),
  );

  // ── 4. 艺人详情 ──────────────────────────────────────────────
  ctx.tools.register(
    defineTool({
      name: 'navidrome_artist',
      description: '看一个艺人名下的所有专辑。id 从 navidrome_search 或 navidrome_artists 拿。',
      parameters: {
        artistId: { type: 'string', required: true, description: '艺人 id' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ok: { type: 'boolean', required: true },
            artist: { type: 'object', additionalProperties: true },
            albums: { type: 'array' },
            error: { type: 'string' },
          },
        },
        render: (_a, v) => {
          if (!v.ok) return [{ type: 'text', text: `读不到艺人：${v.error}` }];
          if (!v.albums.length) return [{ type: 'text', text: `${v.artist.name} 名下没有专辑。` }];
          return [
            {
              type: 'text',
              text:
                `${v.artist.name}（${v.albums.length} 张）：\n` +
                v.albums.map((a, n) => albumLine(a, n + 1)).join('\n'),
            },
          ];
        },
      },
      async execute(args = {}) {
        try {
          const r = await nd().getArtist(String(args.artistId || ''));
          return { ok: true, ...r };
        } catch (err) {
          return { ok: false, artist: {}, albums: [], error: errText(err) };
        }
      },
    }),
  );

  // ── 5. 专辑列表 ──────────────────────────────────────────────
  ctx.tools.register(
    defineTool({
      name: 'navidrome_albums',
      description:
        '按类别列专辑：newest 最新入库、recent 最近播放、frequent 最常播放、random 随机、alphabeticalByName 按名、starred 收藏。问了「最近加了什么专辑 / 随便来几张」时用。',
      parameters: {
        type: {
          type: 'string',
          description: 'newest / recent / recentlyAdded / frequent / random / alphabeticalByName / alphabeticalByArtist / starred / byYear / byGenre，默认 newest',
        },
        size: { type: 'number', description: '返回几张，默认 20，最多 100' },
        offset: { type: 'number', description: '跳过前面几张，翻页用，默认 0' },
        genre: { type: 'string', description: '限定流派，配 byGenre 或当额外过滤' },
        fromYear: { type: 'number', description: '起始年份，配 byYear' },
        toYear: { type: 'number', description: '结束年份，配 byYear' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ok: { type: 'boolean', required: true },
            type: { type: 'string' },
            albums: { type: 'array' },
            error: { type: 'string' },
          },
        },
        render: (_a, v) => {
          if (!v.ok) return [{ type: 'text', text: `列不出来：${v.error}` }];
          if (!v.albums.length) return [{ type: 'text', text: '这一类下面没有专辑。' }];
          return [
            {
              type: 'text',
              text: `${v.type}，${v.albums.length} 张：\n` + v.albums.map((a, n) => albumLine(a, n + 1)).join('\n'),
            },
          ];
        },
      },
      async execute(args = {}) {
        const type = String(args.type || 'newest');
        if (!ALBUM_LIST_TYPES.has(type)) {
          return { ok: false, type, albums: [], error: `type 不认识：${type}` };
        }
        try {
          const albums = await nd().getAlbumList2(type, {
            size: Math.max(1, Math.min(100, Number(args.size) || 20)),
            offset: Math.max(0, Number(args.offset) || 0),
            genre: args.genre,
            fromYear: args.fromYear,
            toYear: args.toYear,
          });
          return { ok: true, type, albums };
        } catch (err) {
          return { ok: false, type, albums: [], error: errText(err) };
        }
      },
    }),
  );

  // ── 6. 专辑详情 ──────────────────────────────────────────────
  ctx.tools.register(
    defineTool({
      name: 'navidrome_album',
      description: '看一张专辑的曲目单（带时长、格式、码率）。问「这张专辑有几首 / 曲目是什么」时用。',
      parameters: {
        albumId: { type: 'string', required: true, description: '专辑 id' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ok: { type: 'boolean', required: true },
            album: { type: 'object', additionalProperties: true },
            songs: { type: 'array' },
            error: { type: 'string' },
          },
        },
        render: (_a, v) => {
          if (!v.ok) return [{ type: 'text', text: `读不到专辑：${v.error}` }];
          const head = `${v.album.name}${v.album.artist ? ` - ${v.album.artist}` : ''}`;
          const meta = [v.album.year ? String(v.album.year) : '', `${v.songs.length} 首`, v.album.genre || '']
            .filter(Boolean)
            .join(' · ');
          return [
            {
              type: 'text',
              text: `${head}${meta ? `（${meta}）` : ''}\n` + v.songs.map((s, n) => songLine(s, n + 1)).join('\n'),
            },
          ];
        },
      },
      async execute(args = {}) {
        try {
          const r = await nd().getAlbum(String(args.albumId || ''));
          return { ok: true, ...r };
        } catch (err) {
          return { ok: false, album: {}, songs: [], error: errText(err) };
        }
      },
    }),
  );

  // ── 7. 随机 / 按流派取歌 ────────────────────────────────────
  ctx.tools.register(
    defineTool({
      name: 'navidrome_songs',
      description:
        '随手取几首歌：不给流派就随机，给了流派就按流派取。问「随便放几首 / 来点摇滚 / 有什么爵士」时用。',
      parameters: {
        genre: { type: 'string', description: '流派名；不填就随机抽' },
        size: { type: 'number', description: '取几首，默认 10，最多 50' },
        fromYear: { type: 'number', description: '只要这年之后的（随机模式有效）' },
        toYear: { type: 'number', description: '只要这年之前的（随机模式有效）' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ok: { type: 'boolean', required: true },
            genre: { type: 'string' },
            songs: { type: 'array' },
            error: { type: 'string' },
          },
        },
        render: (_a, v) => {
          if (!v.ok) return [{ type: 'text', text: `取不到歌：${v.error}` }];
          if (!v.songs.length) return [{ type: 'text', text: v.genre ? `「${v.genre}」下面没有歌。` : '库是空的。' }];
          const head = v.genre ? `「${v.genre}」${v.songs.length} 首：` : `随机 ${v.songs.length} 首：`;
          return [{ type: 'text', text: `${head}\n` + v.songs.map((s, n) => songLine(s, n + 1)).join('\n') }];
        },
      },
      async execute(args = {}) {
        const genre = String(args.genre || '').trim();
        const size = Math.max(1, Math.min(50, Number(args.size) || 10));
        try {
          const c = nd();
          const songs = genre
            ? await c.getSongsByGenre(genre, { count: size })
            : await c.getRandomSongs({ size, fromYear: args.fromYear, toYear: args.toYear });
          return { ok: true, genre, songs };
        } catch (err) {
          return { ok: false, genre, songs: [], error: errText(err) };
        }
      },
    }),
  );

  // ── 8. 取播放地址 ───────────────────────────────────────────
  ctx.tools.register(
    defineTool({
      name: 'navidrome_play',
      description:
        '拿到可以直接播的直链：歌、专辑、艺人、歌单的 id 都收。返回 stream 地址和封面地址，需要时一并附上歌词。要说「放这首 / 给我播放链接」时用。',
      parameters: {
        id: { type: 'string', required: true, description: '歌曲 / 专辑 / 艺人 id' },
        maxBitRate: {
          type: 'number',
          description: '转码上限 kbps，比如 320；不填就原样给原文件（无损会很大）',
        },
        format: {
          type: 'string',
          description: '转码格式：mp3 / aac / opus。不填时给原文件；实测 flac 库不带 format 会转成 ogg',
        },
        wantLyrics: { type: 'boolean', description: 'true 时顺带取歌词，默认 false' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ok: { type: 'boolean', required: true },
            kind: { type: 'string' },
            title: { type: 'string' },
            subtitle: { type: 'string' },
            format: { type: 'string' },
            streamFormat: { type: 'string' },
            bitRateKbps: { type: 'number' },
            sizeMB: { type: 'number' },
            streamUrl: { type: 'string' },
            coverUrl: { type: 'string' },
            lyrics: { type: 'string' },
            error: { type: 'string' },
          },
        },
        render: (_a, v) => {
          if (!v.ok) return [{ type: 'text', text: `取不到播放地址：${v.error}` }];
          const head = `【${v.kind}】${v.title}${v.subtitle ? ` - ${v.subtitle}` : ''}`;
          const q = [
            v.format ? `原格式 ${v.format}` : '',
            v.streamFormat ? `转 ${v.streamFormat}` : '',
            v.bitRateKbps ? `${v.bitRateKbps}kbps` : '',
            v.sizeMB ? `${v.sizeMB}MB` : '',
          ]
            .filter(Boolean)
            .join(' · ');
          const lines = [head, q].filter(Boolean);
          lines.push(`直链：${v.streamUrl}`);
          if (v.coverUrl) lines.push(`封面：${v.coverUrl}`);
          if (v.lyrics) lines.push(`歌词：\n${v.lyrics.slice(0, 800)}`);
          lines.push('这两个链接里带着账号的认证 token，别贴群里也别外发。');
          return [{ type: 'text', text: lines.join('\n') }];
        },
      },
      async execute(args = {}) {
        const id = String(args.id || '').trim();
        const base = {
          ok: false,
          kind: '',
          title: '',
          subtitle: '',
          format: '',
          streamFormat: '',
          bitRateKbps: 0,
          sizeMB: 0,
          streamUrl: '',
          coverUrl: '',
          lyrics: '',
        };
        if (!id) return { ...base, error: 'id 不能是空的' };
        try {
          const c = nd();
          const { kind, item } = await c.resolve(id);
          const bitrate = Number(args.maxBitRate) ? Math.max(32, Math.min(1024, Number(args.maxBitRate))) : undefined;
          const format = ['mp3', 'aac', 'opus'].includes(String(args.format || '').toLowerCase())
            ? String(args.format).toLowerCase()
            : undefined;

          const streamUrl = c.buildUrl('stream', {
            id,
            maxBitRate: bitrate ? String(bitrate) : undefined,
            format,
          });
          const coverId = item.coverArt || '';
          const coverUrl = coverId ? c.buildUrl('getCoverArt', { id: coverId, size: '600' }) : '';

          let lyrics = '';
          if (args.wantLyrics) {
            try {
              const l = await c.getLyrics(kind === 'song' ? { id } : { artist: item.artist, title: item.album });
              // 没歌词时 Navidrome 回空对象，不算错误
              if (l.text) lyrics = l.text.slice(0, 2000);
            } catch {
              lyrics = '';
            }
          }

          return {
            ok: true,
            kind,
            title: kind === 'song' ? item.title : item.name || item.title || '',
            subtitle: kind === 'song' ? item.album || '' : item.artist || '',
            format: item.format || '',
            streamFormat: format || '',
            bitRateKbps: bitrate || item.bitRateKbps || 0,
            sizeMB: item.sizeMB || 0,
            streamUrl,
            coverUrl,
            lyrics,
          };
        } catch (err) {
          return { ...base, error: errText(err) };
        }
      },
    }),
  );

  ctx.logger?.info?.('[dsh-navidrome] 已注册 8 个工具，目标 %s', cfg.baseUrl);
}
