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

## 认证

走 Subsonic 的 token 方式，**明文密码不上链**：

```
u=<用户名>&t=md5(密码 + salt)&s=<salt>&v=1.16.1&c=dsh-navidrome&f=json
```

每个请求现算一次，salt 随机 6 字节。`navidrome_play` 给出的直链里也带着这套 token
（播放器要能自己认证），所以那两个地址等于短期凭证，别外发、别贴群。

## 实测环境

Navidrome 0.64.2（10114574）/ Subsonic 1.16.1 / openSubsonic=true，地址 https://nd.cerallin.top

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
        baseUrl: https://nd.cerallin.top
        username: ''
        password: ''
        timeoutMs: 12000
```

## 凭据

放在 `~/.dsh/credentials/navidrome.env`（目录 0700、文件 0600，KEY=VALUE），只此一份。
本插件用的键：`NAVIDROME_USER` / `NAVIDROME_PASS`（`NAVIDROME_URL` 可选）。

插件配置里只写 `credentialFile` 指过去，仓库和 patch 都不留明文。
老的两行格式与纯文本令牌仍然兼容，配置指向的文件失效时回退到上面这份。

