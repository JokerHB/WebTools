# WebTools

WebTools 是一个面向日常办公场景的网页工具箱。当前第一版提供工作台首页、快速访问入口，以及视频工具模块的任务配置界面。

## 运行

在项目根目录运行：

```bash
npm run dev
```

然后打开 <http://127.0.0.1:5050>。

项目当前不依赖外部 npm 包，`npm run dev` 使用 Node.js 启动本地服务。这个服务同时负责：

- 提供前端页面。
- 保存本地设置。
- 接收视频文件上传。
- 调用配置好的 `ffmpeg` / `ffprobe` 执行任务。
- 提供处理结果下载。

如果不想通过 npm，也可以直接运行：

```bash
node server.mjs
```

不要直接双击打开 `index.html`。当前前端使用了浏览器原生 ES Module，例如 `src/main.js` 会继续 `import` 其他模块文件；多数浏览器在 `file://` 协议下会限制模块加载，路径解析和跨文件导入也会与本地 HTTP 服务不同，所以页面可能空白。

也不要用普通静态服务来运行需要一键执行的视频任务。浏览器没有权限直接调用本机 `ffmpeg`，必须通过 `npm run dev` 启动的本地服务来执行。

## 设置 FFmpeg

进入页面后打开“设置”，配置：

- `FFmpeg 路径`：可以填 `ffmpeg`，也可以填绝对路径，例如 `/opt/homebrew/bin/ffmpeg`。
- `输出目录`：默认是项目内 `.webtools/outputs`，也可以改成其它本地目录。
- `任务完成后保留上传的原始文件`：默认关闭，避免重复占用空间。

保存设置后，视频工具页的按钮会从“加入任务”变为“开始执行”。任务完成后，右侧“最近任务”会出现下载入口。

## 当前功能

- 工作台首页：功能模块、快速访问、最近任务和 FFmpeg 状态区。
- 视频工具：视频转换、截取片段、提取音频、压缩视频、格式检测。
- 任务配置：选择媒体文件、设置参数、预览 FFmpeg/ffprobe 命令，或通过本地服务直接执行。
- 输出格式：视频转换支持 MP4、MOV、MKV、WebM、AVI、M4V、FLV、MPEG-TS、GIF，也支持自定义扩展名。
- 最近任务：使用浏览器 `localStorage` 保存生成过的任务记录。
- 设置：配置本地 `ffmpeg` 路径、输出目录和上传文件保留策略。

## 目录结构

```text
.
├── index.html
├── package.json
├── server.mjs
├── docs/design/
│   └── webtools-home-concept.png
└── src/
    ├── app/
    │   └── storage.js
    ├── data/
    │   └── tools.js
    ├── features/
    │   └── video/
    │       └── ffmpegCommands.js
    ├── shared/
    │   └── icons.js
    ├── main.js
    └── styles.css
```

## 后续架构方向

视频执行层保持为独立适配器。当前已经提供本机端基础实现：

- 本机端：`server.mjs` 调用系统 `ffmpeg`，适合大文件和长任务。
- 浏览器端：后续可再接入 `@ffmpeg/ffmpeg`，用 Web Worker 执行轻量任务。

前端模块可以继续按 `src/features/<tool-name>/` 增加，公共数据、图标、存储能力放在 `src/shared` 或 `src/app`。
