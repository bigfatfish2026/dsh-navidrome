# dsh-navidrome

给 DeepSeek Harness 用的 Navidrome 插件，走 Subsonic API，**只读 + 取流**，不改任何服务器状态。

## 工具

| 工具 | 干什么 |
| --- | --- |
| `navidrome_libraries` | 列能看到的音乐库，顺带报服务器版本 |
| `navidrome_search` | 一次搜歌 / 专辑 / 艺人（search3） |
| `navidrome_artists` | 列库里所有艺人，带专辑数，可按名字过滤 |
| `navidrome_artist` | 一个艺人名下的所有专辑 |
| `navidrome_albums` | 按类别列专辑：newest / recent / frequent / random / alphabetical… |
| `navidrome_album` | 专辑曲目单，带时长、格式、码率 |
| `navidrome_songs` | 随机抽几首，或按流派取 |
| `navidrome_play` | 取 stream 直链和封面直链，可选歌词、转码码率与格式 |

## 输出格式

所有列举类工具都是**一行一条：类型 + id + 标题**。不是 JSON——这些文本要在 QQ 和浏览器里直接看；
但 id 必须在，因为 `navidrome_play` 只吃 id，没有 id 就等于「搜到了也点不了」。

类型列宽 7（`song` 补 3 个空格、`album` 2 个、`artist` 1 个），所以 id 那一列是齐的；
要取 id，按空格切开取**第二个字段**就行。

```
song   1CqeqbNyN1oEb4dtPda6YO  鳥の詩 - Lia（AIR Original SoundTrack · 6:08 · flac 977kbps）
album  1tMiaIRNql6POqNNQFBUJw  AIR Original SoundTrack - Various Artists（37 首 · 108 分 · 2000 · Soundtrack）
artist 2TuV78S6uniNH1geJUzfzk  Lia（1 张）
```

2026-11-04 真机抓的原文（Navidrome 0.64.2）：

`navidrome_search({ query: "鳥の詩" })`

```
搜「鳥の詩」：5 首歌 · 0 张专辑 · 0 个艺人
song   1CqeqbNyN1oEb4dtPda6YO  鳥の詩 - Lia（AIR Original SoundTrack · 6:08 · flac 977kbps）
song   5Oia6v1rLMJ6Jd3BcVQW8w  鳥の詩 - Lia（KSL Live World 2008 ~Way to the Little Busters! EX~ · 6:20 · flac 973kbps）
song   0MA6lrXktDVxBncdizQlVq  鳥の詩 - KIYO（Kanon AIR Piano Arrange Album Re-feel · 4:11 · flac 425kbps）
song   6qTbgqvNDx7qtZm2ilFWn9  鳥の詩 - 髙梨泰輔（AIR 16bit Arrangements · 5:55 · flac 711kbps）
song   2Y6qkKNf2lRzKxD4FFJTsb  鳥の詩 (off vocal) - 折戸伸治（AIR Original SoundTrack · 6:09 · flac 915kbps）
```

`navidrome_album({ albumId: "1tMiaIRNql6POqNNQFBUJw" })`（每首不再重复专辑名，只留时长和格式）

```
album  1tMiaIRNql6POqNNQFBUJw  AIR Original SoundTrack - Various Artists（37 首 · 108 分 · 2000 · Soundtrack）
song   6dpyxbJS1zOaPUoE6s7Tx9  回想録 - 戸越まごめ（1:28 · flac 514kbps）
song   14JvhQwzIugS31ehYiVQYz  野道 - 折戸伸治（3:20 · flac 796kbps）
song   1CqeqbNyN1oEb4dtPda6YO  鳥の詩 - Lia（6:08 · flac 977kbps）
```

`navidrome_albums({ type: "newest" })`

```
newest，3 张：
album  2Y9odEaOvRuTtftc8VB4tn  ぴ - ナナヲアカリ（1 首 · 4 分 · 2026）
album  0V5Sor7gZomvy7eFxBYa2n  RAY - BUMP OF CHICKEN（15 首 · 78 分 · 2014）
album  6QqR7hQ4yxSgpWFgcj0Iq6  螺旋 - 9Lana（6 首 · 19 分 · 2026）
```

`navidrome_play` **只吃 id**，不吃歌名。传歌名进来会当场被挡，不会去问服务器：

```
取不到播放地址：收到的是「鳥の詩」，这不是 id。navidrome_play 只吃 id，不吃歌名。
先用 navidrome_search 搜一下，拿到形如「song   1CqeqbNyN1oEb4dtPda6YO  鳥の詩 - Lia」那一行，
把里面的 id 传进来；列专辑/艺人的工具也一样，每行第二个字段就是 id。
```

形状像 id 但库里查不到时，主句是自己的话，服务端原话只放括号里备查：

```
取不到播放地址：id 没对上任何歌/专辑/艺人（服务端最后一次：Navidrome 拒绝：服务端错误（Artist not found））
先用 navidrome_search 拿到准确的 id，别自己拼。
```

## 认证

走 Subsonic 的 token 方式，**明文密码不上链**：

```
u=<用户名>&t=md5(密码 + salt)&s=<salt>&v=1.16.1&c=dsh-navidrome&f=json
```

每个请求现算一次，salt 随机 6 字节。`navidrome_play` 给出的直链里也带着这套 token
（播放器要能自己认证），所以那两个地址等于短期凭证，别外发、别贴群。

## 实测环境

Navidrome 0.64.2（10114574）/ Subsonic 1.16.1 / openSubsonic=true，本机地址 `http://localhost:4533`

实测能过的：ping、getMusicFolders、getArtists、getArtist、getAlbumList2、getAlbum、search3、
getRandomSongs、getSongsByGenre、getGenres、getLyrics、stream、getCoverArt。

没用、也没打算默认开的：star/unstar、setRating、scrobble、reportPlayback、歌单增删改、
书签、savePlayQueue（都是改账号状态的）；startScan、电台增删改（要管理员）；
分享（要 `EnableSharing`）、jukeboxControl（要 `Jukebox.Enabled`）。

## 踩过的坑

- `stream` / `getCoverArt` 对不存在的 id 也回 **HTTP 200**，错误藏在 body 里，判断不能只看状态码。
- 认证失败一律是 XML `status="failed"` + `error.code=40`，和「端点不存在」不好区分；想看端点是否实现，
  直接翻 `server/subsonic/api.go` 的路由表比瞎试快。
- 无损库（flac 1000kbps 以上、单曲上百 MB）直接给 `stream` 是原文件，带 Range 能断点续传；
  加了 `maxBitRate` 会自动转码，但**不带 `format` 时转成 ogg**，想要 mp3 得显式给 `format=mp3`。
  转码后是 200 不分段，原文件是 206 可 Range。
- `search2/search3` 只吃普通关键词，Lucene 语法（`artist:"xx"` 之类）不认。
- `getLyrics` 对没有内嵌歌词的歌回空对象，不是错误。
- id 一律是字符串（MD5/UUID），别当数字处理。

## 配置

```yaml
- insert:
    - id: dsh-navidrome
      name: 'dsh-navidrome'
      config:
        baseUrl: http://localhost:4533
        username: ''
        password: ''
        timeoutMs: 12000
```

## 凭据

放在 `~/.dsh/credentials/navidrome.env`（目录 0700、文件 0600，KEY=VALUE），只此一份。
本插件用的键：`NAVIDROME_USER` / `NAVIDROME_PASS`（`NAVIDROME_URL` 可选）。

插件配置里只写 `credentialFile` 指过去，仓库和 patch 都不留明文。
老的两行格式与纯文本令牌仍然兼容，配置指向的文件失效时回退到上面这份。

