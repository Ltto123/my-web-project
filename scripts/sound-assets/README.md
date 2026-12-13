# 声音库构建工具

这两个 Python 脚本仅供开发者离线准备音频，博客运行时不需要 Python 音频库、ffmpeg 或网络第三方 API。服务器仅提供静态 MP3 文件。

`sources.json` 固定选中的 32 条 Freesound 来源 URL，并记录已有重剪素材的上游原录音、作者和许可；这些字段会保留在生成的清单与署名中。`collect_sources.py` 是选材时用过的搜索辅助脚本；重建现有库不需要重新搜索。不要依赖搜索排名替换现有文件。

构建依赖：Python、NumPy、ffmpeg（含 libmp3lame）。执行：

```powershell
python scripts/sound-assets/build_library.py --ffmpeg C:/path/to/ffmpeg.exe
```

下载前按项目 AGENTS.md 快速检查 Clash 代理，并在运行脚本的同一进程设置 HTTP_PROXY、HTTPS_PROXY、NO_PROXY。脚本每次最多进行 2 个下载/转码任务，网络无进展超时 25 秒；不会无限重试。原始 HQ MP3 与许可页面缓存到系统临时目录下的 `ltto-sound-sources/`；可通过 `--cache` 指定路径。

程序重新核对原页 CC0 链接与已固定的源文件 SHA-256 后，裁剪真实录音并执行固定增益、去除直流偏移、循环交叉淡化或添加自然静默间隔。循环接点有 4 ms 余弦包络，抑制 MP3 文件边缘重建时的咔哒声。本站处理阶段没有人工噪声合成，没有额外硬降噪或动态压缩；上游作者已有的均衡、压缩或重剪处理另见原页及清单中的 `sourceDescription`。只做固定增益，平均电平目标为 -25 dBFS，瞬态峰值限制为 -6 dBFS（两者取较低增益，不进行削波限幅）。MP3 采用 32 kHz / VBR quality 2。

输出到 `frontend/games/sound/`：

- `audio/*.mp3`：供客户端按需加载。
- `sound-catalog.js`：分类和显示元数据。
- `audio-manifest.json`：逐条许可、原始 URL、源文件/输出 SHA-256、时长、大小与处理参数。
- `CREDITS.md`：用户可读来源清单。

原始录音本身的雨声、风声、虫声等宽频环境声不等于录音噪点。选材和听感验收需要独立审听；峰值与文件完整性检查不能证明主观听感。
