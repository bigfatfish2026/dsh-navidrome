/**
 * 工具输出格式化：一行一条，类型 + id + 标题。
 *
 * 为什么不用纯 JSON：这些文本要在 QQ / 浏览器里直接看，大括号和引号糊一眼。
 * 为什么必须有 id：navidrome_play 只吃 id，search 不给 id 就等于搜到也点不了。
 * 所以每行开头固定 `song|album|artist` 三选一，后面紧跟 id，模型按空格切就能取。
 *
 *   song   1CqeqbNyN1oEb4dtPda6YO  鳥の詩 - Lia（AIR Original SoundTrack · 6:08 · flac 977kbps）
 *   album  1tMiaIRNql6POqNNQFBUJw  AIR Original SoundTrack - Lia（1 首 · 6 分 · 2002）
 *   artist 2TuV78S6uniNH1geJUzfzk  Lia（4 张）
 *
 * 类型列宽 7：song 后面 3 个空格、album 2 个、artist 1 个，所以 id 那列是齐的。
 */
import { mmss } from './nd.js';

const KIND_WIDTH = 7; // 'artist' 正好 6 个字母，再留一列当分隔，三种类型的 id 就能对齐

/** 每行统一的前半截：类型补到 6 列，再跟 id 和正文 */
function row(kind, id, body) {
  return `${kind.padEnd(KIND_WIDTH)}${id || '(无 id)'}  ${body}`;
}

const tail = (parts) => (parts.length ? `（${parts.join(' · ')}）` : '');

/** 一行一首歌；opts.noAlbum 给专辑详情用（专辑名已经在标题行了，别每首都重复） */
export function songLine(s = {}, opts = {}) {
  const title = `${s.title || '(无题)'}${s.artist ? ` - ${s.artist}` : ''}`;
  const meta = [];
  if (s.album && !opts.noAlbum) meta.push(s.album);
  if (s.durationSec) meta.push(mmss(s.durationSec));
  if (s.format) meta.push(`${s.format}${s.bitRateKbps ? ` ${s.bitRateKbps}kbps` : ''}`);
  return row('song', s.id, title + tail(meta));
}

/** 一行一张专辑：曲数 · 时长 · 年；opts.genre 时末尾再补流派 */
export function albumLine(a = {}, opts = {}) {
  const name = `${a.name || '(无名)'}${a.artist ? ` - ${a.artist}` : ''}`;
  const meta = [];
  if (a.songCount) meta.push(`${a.songCount} 首`);
  if (a.durationMin) meta.push(`${a.durationMin} 分`);
  if (a.year) meta.push(String(a.year));
  if (opts.genre && a.genre) meta.push(a.genre);
  return row('album', a.id, name + tail(meta));
}

/** 一行一个艺人：专辑数 */
export function artistLine(a = {}) {
  const meta = a.albumCount != null ? `（${a.albumCount} 张）` : '';
  return row('artist', a.id, `${a.name || '(无名)'}${meta}`);
}

/** 一组对象 → 多行文本；空数组给空串，交给调用方决定说什么 */
export const songLines = (list = [], opts) => list.map((s) => songLine(s, opts)).join('\n');
export const albumLines = (list = []) => list.map(albumLine).join('\n');
export const artistLines = (list = []) => list.map(artistLine).join('\n');

/**
 * 长得像不像一个 Subsonic id。
 * Navidrome 的 id 是 22 位 base62 或 UUID，实测都是 ASCII 字母数字；
 * 这里只挡明显不是 id 的输入（歌名、带空格的中文、`artist:"xx"` 这种），
 * 别挡太死——id 的具体形状将来可能变。
 */
const ID_RE = /^[0-9A-Za-z][0-9A-Za-z_-]{5,}$/;

export function isMusicId(id) {
  return ID_RE.test(String(id ?? '').trim());
}

/** 非 id 入参的报错文案：直接说该干什么，别把服务端的 Artist not found 原样丢给模型 */
export function playIdError(id) {
  const shown = String(id ?? '').trim();
  const what = shown ? `收到的是「${shown.length > 40 ? `${shown.slice(0, 40)}…` : shown}」，这不是 id。` : 'id 是空的。';
  return (
    `${what}navidrome_play 只吃 id，不吃歌名。` +
    '先用 navidrome_search 搜一下，拿到形如「song   1CqeqbNyN1oEb4dtPda6YO  鳥の詩 - Lia」那一行，把里面的 id 传进来；' +
    '列专辑/艺人的工具也一样，每行第二个字段就是 id。'
  );
}

/** resolve() 走完三条路都没对上时的补充说明（主句在 nd.js 里给，这里只说下一步） */
export function resolveHint() {
  return '先用 navidrome_search 拿到准确的 id，别自己拼。';
}
