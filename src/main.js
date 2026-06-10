import { loadJson, saveJson } from "./app/storage.js";
import {
  defaultRecentTasks,
  plannedModules,
  toolModules,
  videoActions,
} from "./data/tools.js";
import {
  buildVideoCommand,
  getActionOutputName,
  getProcessingModeLabel,
  getVideoOutputFormat,
} from "./features/video/ffmpegCommands.js?v=local-exec";
import { icon } from "./shared/icons.js";

const RECENT_TASKS_KEY = "webtools.recentTasks.v1";
const API_TIMEOUT_MS = 6000;

const app = document.querySelector("#app");

const videoOutputFormats = [
  { value: "mp4", label: "MP4" },
  { value: "mov", label: "MOV" },
  { value: "mkv", label: "MKV" },
  { value: "webm", label: "WebM" },
  { value: "avi", label: "AVI" },
  { value: "m4v", label: "M4V" },
  { value: "flv", label: "FLV" },
  { value: "ts", label: "MPEG-TS" },
  { value: "gif", label: "GIF" },
  { value: "custom", label: "自定义格式" },
];

const defaultVideoOptions = {
  audioBitrate: "192k",
  audioFormat: "mp3",
  compression: "balanced",
  customFormat: "",
  endTime: "00:00:20",
  format: "mp4",
  gifFps: "12",
  gifWidth: "720",
  quality: "balanced",
  resolution: "source",
  startTime: "00:00:00",
  trimFormat: "mp4",
  trimMode: "copy",
  videoCodec: "libx264",
};

const state = {
  activeView: "workbench",
  activeVideoAction: "convert",
  dragActive: false,
  focusOption: null,
  focusSearch: false,
  query: "",
  recentTasks: loadJson(RECENT_TASKS_KEY, defaultRecentTasks),
  runtime: {
    ffmpeg: null,
    ffprobe: null,
    loading: true,
    outputDirectory: "",
    serverAvailable: false,
  },
  settingsDraft: {
    ffmpegPath: "ffmpeg",
    keepUploads: false,
    outputDirectory: "",
  },
  selectedFile: null,
  toast: null,
  videoOptions: { ...defaultVideoOptions },
};

const htmlEscapeMap = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#039;",
};

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => htmlEscapeMap[char]);
}

async function apiFetch(path, options = {}) {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), options.timeout ?? API_TIMEOUT_MS);

  try {
    const response = await fetch(path, {
      ...options,
      signal: controller.signal,
    });
    const payload = await response.json().catch(() => ({}));

    if (!response.ok) {
      throw new Error(payload.error || `请求失败：${response.status}`);
    }

    return payload;
  } finally {
    window.clearTimeout(timer);
  }
}

function syncRuntimeFromPayload(payload) {
  const settings = payload.settings ?? payload;

  state.runtime = {
    ffmpeg: settings.ffmpeg ?? null,
    ffprobe: settings.ffprobe ?? null,
    loading: false,
    outputDirectory: settings.outputDirectory ?? "",
    serverAvailable: true,
  };
  state.settingsDraft = {
    ffmpegPath: settings.ffmpegPath ?? "ffmpeg",
    keepUploads: Boolean(settings.keepUploads),
    outputDirectory: settings.outputDirectory ?? "",
  };
}

async function refreshRuntimeStatus({ silent = true } = {}) {
  try {
    const payload = await apiFetch("/api/settings");
    syncRuntimeFromPayload(payload);
  } catch {
    state.runtime = {
      ffmpeg: null,
      ffprobe: null,
      loading: false,
      outputDirectory: "",
      serverAvailable: false,
    };

    if (!silent) {
      showToast("本地执行服务不可用，请使用 npm run dev 启动");
      return;
    }
  }

  render();
}

function isExecutorReady() {
  return Boolean(state.runtime.serverAvailable && state.runtime.ffmpeg?.ok);
}

function parseHash() {
  const parts = window.location.hash.replace(/^#\/?/, "").split("/").filter(Boolean);

  if (parts[0] === "video") {
    state.activeView = "video";
    state.activeVideoAction = videoActions.some((action) => action.id === parts[1])
      ? parts[1]
      : "convert";
    return;
  }

  if (parts[0] === "settings") {
    state.activeView = "settings";
    return;
  }

  state.activeView = "workbench";
}

function navigate(view, actionId = state.activeVideoAction) {
  if (view !== "workbench" && view !== "video" && view !== "settings") {
    showToast("该工具模块正在规划中");
    return;
  }

  const nextHash =
    view === "video" ? `#/video/${actionId}` : view === "settings" ? "#/settings" : "#/";

  if (window.location.hash === nextHash) {
    parseHash();
    render();
    return;
  }

  window.location.hash = nextHash;
}

function getActiveVideoAction() {
  return videoActions.find((action) => action.id === state.activeVideoAction) ?? videoActions[0];
}

function getFilteredActions() {
  const query = state.query.trim().toLowerCase();

  if (!query) {
    return videoActions;
  }

  return videoActions.filter((action) =>
    `${action.label} ${action.description} ${action.shortLabel}`.toLowerCase().includes(query),
  );
}

function optionSelected(value, expected) {
  return value === expected ? "selected" : "";
}

function optionChecked(value) {
  return value ? "checked" : "";
}

function formatBytes(value) {
  if (!Number.isFinite(value) || value <= 0) {
    return "0 B";
  }

  const units = ["B", "KB", "MB", "GB"];
  const index = Math.min(Math.floor(Math.log(value) / Math.log(1024)), units.length - 1);
  return `${(value / 1024 ** index).toFixed(index === 0 ? 0 : 1)} ${units[index]}`;
}

function formatDate(value) {
  if (!value) {
    return "-";
  }

  return new Intl.DateTimeFormat("zh-CN", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

function saveRecentTasks() {
  saveJson(RECENT_TASKS_KEY, state.recentTasks);
}

function showToast(message, tone = "info") {
  const id = Date.now();
  state.toast = { id, message, tone };
  render();

  window.setTimeout(() => {
    if (state.toast?.id === id) {
      state.toast = null;
      render();
    }
  }, 2600);
}

function renderBrand() {
  return `
    <button class="brand" type="button" data-nav="workbench" aria-label="返回工作台">
      <span class="brand-mark">${icon("play", "brand-mark-icon")}</span>
      <span class="brand-text">WebTools</span>
    </button>
  `;
}

function renderTopbar() {
  return `
    <header class="topbar">
      <button class="icon-button ghost mobile-menu" type="button" aria-label="打开导航">
        ${icon("menu")}
      </button>
      ${renderBrand()}
      <label class="command-search" for="commandSearch">
        ${icon("search", "search-icon")}
        <input
          id="commandSearch"
          type="search"
          autocomplete="off"
          placeholder="搜索工具或输入命令"
          value="${escapeHtml(state.query)}"
        />
        <span class="key-hint">${icon("command", "key-icon")} K</span>
      </label>
      <div class="topbar-actions">
        <button class="icon-button" type="button" aria-label="添加工具" data-intent="add-tool">
          ${icon("folderPlus")}
        </button>
        <button class="icon-button" type="button" aria-label="设置" data-nav="settings">
          ${icon("settings")}
        </button>
      </div>
    </header>
  `;
}

function renderSidebar() {
  const navItems = toolModules
    .map((item) => {
      const active = item.id === state.activeView || (state.activeView === "workbench" && item.id === "workbench");
      const planned = item.status === "planned";

      return `
        <button
          class="nav-item ${active ? "is-active" : ""}"
          type="button"
          data-nav="${item.id}"
          ${planned ? 'data-planned="true"' : ""}
        >
          ${icon(item.icon, "nav-icon")}
          <span>${item.label}</span>
          ${planned ? '<span class="nav-status">规划中</span>' : ""}
        </button>
      `;
    })
    .join("");

  return `
    <aside class="sidebar">
      <nav class="nav-list" aria-label="主导航">${navItems}</nav>
      <div class="sidebar-footer">
        <button class="nav-item" type="button" data-intent="add-tool">
          ${icon("plus", "nav-icon")}
          <span>添加工具</span>
        </button>
        <button class="nav-item" type="button" data-nav="settings">
          ${icon("settings", "nav-icon")}
          <span>设置</span>
        </button>
      </div>
    </aside>
  `;
}

function renderStatusRail() {
  const executorReady = isExecutorReady();
  const runtimeLabel = state.runtime.serverAvailable
    ? executorReady
      ? "已连接"
      : "待配置"
    : "命令模式";
  const runtimeTone = executorReady ? "ready" : state.runtime.serverAvailable ? "pending" : "offline";
  const executionLayer = state.runtime.serverAvailable ? "本地服务" : "命令预览";
  const dataLocation = state.runtime.outputDirectory || "浏览器本地";
  const recentRows = state.recentTasks.length
    ? state.recentTasks
        .slice(0, 5)
        .map(
          (task) => `
            <article class="task-row">
              <span class="task-icon">${icon(task.icon ?? "fileVideo")}</span>
              <span class="task-copy">
                <strong>${escapeHtml(task.fileName)}</strong>
                <span>${escapeHtml(task.action)}</span>
                ${
                  task.downloadUrl
                    ? `<a class="task-download" href="${escapeHtml(task.downloadUrl)}">${icon("download")} 下载结果</a>`
                    : ""
                }
                ${
                  task.error
                    ? `<span class="task-error">${escapeHtml(task.error)}</span>`
                    : ""
                }
              </span>
              <span class="task-meta">
                <span class="task-status">${escapeHtml(task.status)}</span>
                <span>${escapeHtml(task.time)}</span>
              </span>
            </article>
          `,
        )
        .join("")
    : `<div class="empty-state">${icon("clipboard")}<span>最近任务为空</span></div>`;

  return `
    <aside class="status-rail">
      <section class="status-panel">
        <div class="panel-title-row">
          <h2>FFmpeg 状态</h2>
          <span class="runtime-state ${runtimeTone}"><i></i> ${runtimeLabel}</span>
        </div>
        <dl class="status-list">
          <div><dt>执行层</dt><dd>${executionLayer}</dd></div>
          <div><dt>任务队列</dt><dd>${state.recentTasks.length}</dd></div>
          <div><dt>处理模式</dt><dd>${escapeHtml(getProcessingModeLabel(state.videoOptions))}</dd></div>
          <div><dt>数据位置</dt><dd>${escapeHtml(dataLocation)}</dd></div>
        </dl>
      </section>
      <section class="status-panel recent-panel">
        <div class="panel-title-row">
          <h2>最近任务</h2>
          <button class="text-button" type="button" data-intent="clear-recent">清空记录</button>
        </div>
        <div class="task-list">${recentRows}</div>
      </section>
      <button class="add-module-card" type="button" data-intent="add-tool">
        ${icon("plus", "add-icon")}
        <span>
          <strong>添加工具</strong>
          <small>记录新的办公需求</small>
        </span>
        ${icon("chevronRight")}
      </button>
    </aside>
  `;
}

function renderCapabilityStrip() {
  return videoActions
    .map(
      (action) => `
        <button class="capability-item" type="button" data-video-action="${action.id}">
          ${icon(action.icon, "capability-icon")}
          <span>
            <strong>${action.label}</strong>
            <small>${action.description}</small>
          </span>
        </button>
      `,
    )
    .join("");
}

function renderPlannedModules() {
  return `
    <div class="planned-grid" aria-label="规划中的功能模块">
      ${plannedModules
        .map(
          (module) => `
            <button class="planned-module" type="button" data-nav="${module.id}" data-planned="true">
              ${icon(module.icon)}
              <span>
                <strong>${module.label}</strong>
                <small>${module.description}</small>
              </span>
            </button>
          `,
        )
        .join("")}
    </div>
  `;
}

function renderQuickAccess() {
  const actions = getFilteredActions();
  const quickCards = actions
    .map(
      (action) => `
        <button class="quick-card" type="button" data-video-action="${action.id}">
          <span class="quick-icon">${icon(action.icon)}</span>
          <span class="quick-copy">
            <strong>${action.label}</strong>
            <small>${action.description}</small>
          </span>
          <kbd>${action.shortcut}</kbd>
        </button>
      `,
    )
    .join("");

  return `
    <section class="content-section">
      <div class="section-heading">
        <h2>快速访问</h2>
      </div>
      <div class="quick-grid">
        ${
          quickCards ||
          `<div class="empty-state wide">${icon("search")}<span>没有匹配的工具</span></div>`
        }
        <button class="quick-card dashed" type="button" data-intent="add-tool">
          <span class="quick-icon">${icon("plus")}</span>
          <span class="quick-copy">
            <strong>添加工具</strong>
            <small>发现更多工具</small>
          </span>
        </button>
      </div>
    </section>
  `;
}

function renderWorkbench() {
  return `
    <div class="page-stack">
      <section class="page-heading">
        <h1>工作台</h1>
        <p>欢迎使用 WebTools，常用办公工具集中在这里。</p>
      </section>

      <section class="content-section">
        <div class="section-heading">
          <h2>功能模块</h2>
        </div>
        <article class="hero-module">
          <div class="hero-module-header">
            <div class="module-title">
              <span class="module-illustration">${icon("film")}</span>
              <span>
                <strong>视频工具</strong>
                <small>基于 FFmpeg 的视频处理工具集</small>
              </span>
            </div>
            <button class="primary-button" type="button" data-nav="video">
              ${icon("play")}
              <span>打开视频工具</span>
              ${icon("chevronRight")}
            </button>
          </div>
          <div class="module-tags" aria-label="视频工具能力标签">
            <span>${icon("check")} 本地处理</span>
            <span>${icon("check")} 数据安全</span>
            <span>${icon("check")} 多格式支持</span>
            <span>${icon("check")} 高效稳定</span>
          </div>
          <div class="capability-strip">${renderCapabilityStrip()}</div>
        </article>
        ${renderPlannedModules()}
      </section>

      ${renderQuickAccess()}

      <section class="tip-bar">
        ${icon("spark")}
        <span>提示：命令搜索与快速入口会随着工具模块增加自动扩展。</span>
        <button class="icon-button ghost" type="button" data-intent="dismiss-tip" aria-label="关闭提示">
          ${icon("chevronRight")}
        </button>
      </section>
    </div>
  `;
}

function renderSettings() {
  const serverState = state.runtime.serverAvailable ? "本地执行服务已启动" : "本地执行服务未连接";
  const ffmpegState = state.runtime.ffmpeg?.ok ? "FFmpeg 可用" : "FFmpeg 未配置";
  const ffprobeState = state.runtime.ffprobe?.ok ? "FFprobe 可用" : "FFprobe 未检测到";
  const ffmpegVersion = state.runtime.ffmpeg?.version || "尚未检测";
  const ffprobeVersion = state.runtime.ffprobe?.version || "格式检测需要 ffprobe";

  return `
    <div class="page-stack settings-workspace">
      <section class="page-heading compact">
        <button class="back-button" type="button" data-nav="workbench">
          ${icon("chevronRight")}
          工作台
        </button>
        <h1>设置</h1>
        <p>配置本地执行环境后，视频任务可以直接在本机完成，不需要手动复制命令。</p>
      </section>

      <section class="settings-grid">
        <article class="settings-panel">
          <div class="panel-title-row">
            <h2>本地 FFmpeg</h2>
            <span class="section-chip">${state.runtime.serverAvailable ? "本地服务" : "静态模式"}</span>
          </div>
          <div class="settings-state-grid">
            <div>
              <span class="state-dot ${state.runtime.serverAvailable ? "ready" : "offline"}"></span>
              <strong>${serverState}</strong>
              <small>${state.runtime.serverAvailable ? "可以执行本机任务" : "请使用 npm run dev 启动"}</small>
            </div>
            <div>
              <span class="state-dot ${state.runtime.ffmpeg?.ok ? "ready" : "pending"}"></span>
              <strong>${ffmpegState}</strong>
              <small>${escapeHtml(ffmpegVersion)}</small>
            </div>
            <div>
              <span class="state-dot ${state.runtime.ffprobe?.ok ? "ready" : "pending"}"></span>
              <strong>${ffprobeState}</strong>
              <small>${escapeHtml(ffprobeVersion)}</small>
            </div>
          </div>
        </article>

        <article class="settings-panel">
          <div class="panel-title-row">
            <h2>执行配置</h2>
            <button class="text-button" type="button" data-intent="refresh-runtime">刷新状态</button>
          </div>
          <div class="settings-form">
            <label class="field">
              <span>FFmpeg 路径</span>
              <input
                type="text"
                data-setting="ffmpegPath"
                value="${escapeHtml(state.settingsDraft.ffmpegPath)}"
                placeholder="例如 /opt/homebrew/bin/ffmpeg 或 ffmpeg"
                spellcheck="false"
              />
              <small class="field-hint">如果填写 ffmpeg，会从当前终端 PATH 中查找。</small>
            </label>
            <label class="field">
              <span>输出目录</span>
              <input
                type="text"
                data-setting="outputDirectory"
                value="${escapeHtml(state.settingsDraft.outputDirectory)}"
                placeholder=".webtools/outputs"
                spellcheck="false"
              />
              <small class="field-hint">支持绝对路径；相对路径会按项目根目录解析。</small>
            </label>
            <label class="toggle-field settings-toggle">
              <input type="checkbox" data-setting="keepUploads" ${optionChecked(state.settingsDraft.keepUploads)} />
              <span>任务完成后保留上传的原始文件</span>
            </label>
            <div class="settings-actions">
              <button class="secondary-button" type="button" data-intent="probe-ffmpeg">
                ${icon("search")}
                检测路径
              </button>
              <button class="primary-button" type="button" data-intent="save-settings">
                ${icon("check")}
                保存设置
              </button>
            </div>
          </div>
        </article>

        <article class="settings-panel settings-note">
          <h2>运行方式</h2>
          <p>一键执行需要本地服务代替浏览器调用系统程序。直接打开 <code>index.html</code> 时，浏览器没有权限访问本机可执行文件，只能预览命令。</p>
          <pre><code>npm run dev</code></pre>
        </article>
      </section>
    </div>
  `;
}

function renderFileSummary() {
  if (!state.selectedFile) {
    return `
      <div class="dropzone-empty">
        ${icon("upload", "dropzone-icon")}
        <strong>选择媒体文件</strong>
        <span>支持视频或音频文件</span>
      </div>
    `;
  }

  return `
    <div class="file-summary">
      <span class="file-icon">${icon("fileVideo")}</span>
      <span class="file-copy">
        <strong>${escapeHtml(state.selectedFile.name)}</strong>
        <small>${formatBytes(state.selectedFile.size)} · ${escapeHtml(state.selectedFile.type || "未知格式")} · ${formatDate(state.selectedFile.lastModified)}</small>
      </span>
      <button class="icon-button ghost" type="button" data-intent="remove-file" aria-label="移除文件">
        ${icon("trash")}
      </button>
    </div>
  `;
}

function renderVideoTabs() {
  return `
    <div class="video-tabs" role="tablist" aria-label="视频工具操作">
      ${videoActions
        .map(
          (action) => `
            <button
              class="video-tab ${action.id === state.activeVideoAction ? "is-active" : ""}"
              type="button"
              data-video-action="${action.id}"
              role="tab"
              aria-selected="${action.id === state.activeVideoAction}"
            >
              ${icon(action.icon)}
              <span>${action.label}</span>
            </button>
          `,
        )
        .join("")}
    </div>
  `;
}

function renderVideoOptions() {
  const options = state.videoOptions;

  if (state.activeVideoAction === "trim") {
    return `
      <label class="field">
        <span>开始时间</span>
        <input type="text" inputmode="numeric" data-option="startTime" value="${escapeHtml(options.startTime)}" />
      </label>
      <label class="field">
        <span>结束时间</span>
        <input type="text" inputmode="numeric" data-option="endTime" value="${escapeHtml(options.endTime)}" />
      </label>
      <label class="field">
        <span>输出格式</span>
        <select data-option="trimFormat">
          <option value="mp4" ${optionSelected(options.trimFormat, "mp4")}>MP4</option>
          <option value="mov" ${optionSelected(options.trimFormat, "mov")}>MOV</option>
          <option value="mkv" ${optionSelected(options.trimFormat, "mkv")}>MKV</option>
        </select>
      </label>
      <label class="field">
        <span>截取模式</span>
        <select data-option="trimMode">
          <option value="copy" ${optionSelected(options.trimMode, "copy")}>快速复制</option>
          <option value="reencode" ${optionSelected(options.trimMode, "reencode")}>重新编码</option>
        </select>
      </label>
    `;
  }

  if (state.activeVideoAction === "audio") {
    return `
      <label class="field">
        <span>音频格式</span>
        <select data-option="audioFormat">
          <option value="mp3" ${optionSelected(options.audioFormat, "mp3")}>MP3</option>
          <option value="aac" ${optionSelected(options.audioFormat, "aac")}>AAC</option>
          <option value="m4a" ${optionSelected(options.audioFormat, "m4a")}>M4A</option>
        </select>
      </label>
      <label class="field">
        <span>音频码率</span>
        <select data-option="audioBitrate">
          <option value="128k" ${optionSelected(options.audioBitrate, "128k")}>128k</option>
          <option value="192k" ${optionSelected(options.audioBitrate, "192k")}>192k</option>
          <option value="256k" ${optionSelected(options.audioBitrate, "256k")}>256k</option>
          <option value="320k" ${optionSelected(options.audioBitrate, "320k")}>320k</option>
        </select>
      </label>
      <label class="toggle-field">
        <input type="checkbox" data-option="normalizeAudio" ${optionChecked(options.normalizeAudio)} />
        <span>标准化音量</span>
      </label>
    `;
  }

  if (state.activeVideoAction === "compress") {
    return `
      <label class="field">
        <span>压缩强度</span>
        <select data-option="compression">
          <option value="light" ${optionSelected(options.compression, "light")}>轻量压缩</option>
          <option value="balanced" ${optionSelected(options.compression, "balanced")}>均衡压缩</option>
          <option value="strong" ${optionSelected(options.compression, "strong")}>强力压缩</option>
        </select>
      </label>
      <label class="field">
        <span>分辨率</span>
        <select data-option="resolution">
          <option value="source" ${optionSelected(options.resolution, "source")}>保持原始</option>
          <option value="1920:-2" ${optionSelected(options.resolution, "1920:-2")}>1080p 宽度</option>
          <option value="1280:-2" ${optionSelected(options.resolution, "1280:-2")}>720p 宽度</option>
          <option value="854:-2" ${optionSelected(options.resolution, "854:-2")}>480p 宽度</option>
        </select>
      </label>
      <label class="toggle-field">
        <input type="checkbox" data-option="stripMetadata" ${optionChecked(options.stripMetadata)} />
        <span>移除元数据</span>
      </label>
    `;
  }

  if (state.activeVideoAction === "inspect") {
    return `
      <label class="toggle-field">
        <input type="checkbox" data-option="showStreams" checked />
        <span>读取流信息</span>
      </label>
      <label class="toggle-field">
        <input type="checkbox" data-option="showFormat" checked />
        <span>读取容器信息</span>
      </label>
      <label class="toggle-field">
        <input type="checkbox" data-option="exportMetadata" ${optionChecked(options.exportMetadata)} />
        <span>导出检测结果</span>
      </label>
    `;
  }

  const resolvedOutputFormat = getVideoOutputFormat(options);
  const formatOptions = videoOutputFormats
    .map(
      (format) =>
        `<option value="${format.value}" ${optionSelected(options.format, format.value)}>${format.label}</option>`,
    )
    .join("");
  const customFormatField =
    options.format === "custom"
      ? `
        <label class="field">
          <span>自定义扩展名</span>
          <input
            type="text"
            data-option="customFormat"
            value="${escapeHtml(options.customFormat)}"
            placeholder="例如 gif、3gp、ogv"
            maxlength="16"
            spellcheck="false"
          />
          <small class="field-hint">只填写扩展名，不需要写点号。</small>
        </label>
      `
      : "";
  const gifOptions =
    resolvedOutputFormat === "gif"
      ? `
        <label class="field">
          <span>GIF 帧率</span>
          <select data-option="gifFps">
            <option value="8" ${optionSelected(options.gifFps, "8")}>8 fps</option>
            <option value="10" ${optionSelected(options.gifFps, "10")}>10 fps</option>
            <option value="12" ${optionSelected(options.gifFps, "12")}>12 fps</option>
            <option value="15" ${optionSelected(options.gifFps, "15")}>15 fps</option>
            <option value="24" ${optionSelected(options.gifFps, "24")}>24 fps</option>
          </select>
        </label>
        <label class="field">
          <span>GIF 宽度</span>
          <select data-option="gifWidth">
            <option value="480" ${optionSelected(options.gifWidth, "480")}>480 px</option>
            <option value="720" ${optionSelected(options.gifWidth, "720")}>720 px</option>
            <option value="960" ${optionSelected(options.gifWidth, "960")}>960 px</option>
            <option value="source" ${optionSelected(options.gifWidth, "source")}>保持原始</option>
          </select>
        </label>
      `
      : "";
  const commonConversionFields =
    resolvedOutputFormat === "gif"
      ? ""
      : `
        <label class="field">
          <span>视频编码</span>
          <select data-option="videoCodec">
            <option value="libx264" ${optionSelected(options.videoCodec, "libx264")}>H.264</option>
            <option value="libx265" ${optionSelected(options.videoCodec, "libx265")}>H.265</option>
            <option value="libvpx-vp9" ${optionSelected(options.videoCodec, "libvpx-vp9")}>VP9</option>
          </select>
        </label>
        <label class="field">
          <span>质量</span>
          <select data-option="quality">
            <option value="high" ${optionSelected(options.quality, "high")}>高质量</option>
            <option value="balanced" ${optionSelected(options.quality, "balanced")}>均衡</option>
            <option value="small" ${optionSelected(options.quality, "small")}>小体积</option>
          </select>
        </label>
        <label class="field">
          <span>分辨率</span>
          <select data-option="resolution">
            <option value="source" ${optionSelected(options.resolution, "source")}>保持原始</option>
            <option value="1920:-2" ${optionSelected(options.resolution, "1920:-2")}>1080p 宽度</option>
            <option value="1280:-2" ${optionSelected(options.resolution, "1280:-2")}>720p 宽度</option>
            <option value="854:-2" ${optionSelected(options.resolution, "854:-2")}>480p 宽度</option>
          </select>
        </label>
      `;

  return `
    <label class="field">
      <span>输出格式</span>
      <select data-option="format">
        ${formatOptions}
      </select>
    </label>
    ${customFormatField}
    ${gifOptions}
    ${commonConversionFields}
  `;
}

function renderCommandPanel() {
  const command = buildVideoCommand(state.activeVideoAction, state.selectedFile, state.videoOptions);
  const outputName = getActionOutputName(state.activeVideoAction, state.selectedFile, state.videoOptions);
  const executorReady = isExecutorReady();
  const runLabel = executorReady ? "开始执行" : "加入任务";
  const modeHint = executorReady
    ? "本地服务会上传当前文件并直接执行任务。"
    : "未配置本地执行服务时，可先复制命令手动运行。";

  return `
    <section class="command-panel">
      <div class="panel-title-row">
        <h2>命令预览</h2>
        <button class="text-button" type="button" data-intent="copy-command">
          ${icon("copy")}
          复制命令
        </button>
      </div>
      <pre class="command-preview"><code>${escapeHtml(command)}</code></pre>
      <dl class="output-summary">
        <div><dt>输出文件</dt><dd>${escapeHtml(outputName)}</dd></div>
        <div><dt>当前动作</dt><dd>${escapeHtml(getActiveVideoAction().label)}</dd></div>
      </dl>
      <p class="execution-hint">${escapeHtml(modeHint)}</p>
      <div class="command-actions">
        <button class="primary-button" type="button" data-intent="add-task">
          ${icon("clipboard")}
          <span>${runLabel}</span>
        </button>
        <button class="secondary-button" type="button" data-nav="settings">
          ${icon("settings")}
          执行设置
        </button>
        <button class="secondary-button" type="button" data-intent="reset-options">
          重置参数
        </button>
      </div>
    </section>
  `;
}

function renderVideoWorkspace() {
  const activeAction = getActiveVideoAction();

  return `
    <div class="page-stack video-workspace">
      <section class="page-heading compact">
        <button class="back-button" type="button" data-nav="workbench">
          ${icon("chevronRight")}
          工作台
        </button>
        <h1>视频工具</h1>
        <p>${activeAction.label} · FFmpeg 任务配置</p>
      </section>

      ${renderVideoTabs()}

      <section class="video-config-grid">
        <article class="dropzone ${state.dragActive ? "is-dragging" : ""} ${state.selectedFile ? "has-file" : ""}" data-dropzone>
          ${renderFileSummary()}
          <label class="secondary-button file-picker">
            ${icon("upload")}
            <span>选择文件</span>
            <input id="fileInput" type="file" accept="video/*,audio/*,.mkv,.mov,.mp4,.webm,.avi,.mp3,.m4a,.wav" />
          </label>
        </article>

        <section class="options-panel">
          <div class="panel-title-row">
            <h2>${activeAction.label}</h2>
            <span class="section-chip">${activeAction.shortLabel}</span>
          </div>
          <div class="options-grid">${renderVideoOptions()}</div>
        </section>

        ${renderCommandPanel()}
      </section>
    </div>
  `;
}

function renderToast() {
  if (!state.toast) {
    return "";
  }

  return `
    <div class="toast ${state.toast.tone}" role="status">
      ${icon(state.toast.tone === "success" ? "check" : "info")}
      <span>${escapeHtml(state.toast.message)}</span>
    </div>
  `;
}

function render() {
  const content =
    state.activeView === "video"
      ? renderVideoWorkspace()
      : state.activeView === "settings"
        ? renderSettings()
        : renderWorkbench();

  app.innerHTML = `
    <div class="app-shell">
      ${renderTopbar()}
      <div class="app-body">
        ${renderSidebar()}
        <main class="main-content">${content}</main>
        ${renderStatusRail()}
      </div>
      ${renderToast()}
    </div>
  `;

  if (state.focusSearch) {
    const input = document.querySelector("#commandSearch");
    input?.focus();
    input?.setSelectionRange(input.value.length, input.value.length);
    state.focusSearch = false;
  }

  if (state.focusOption) {
    const input = document.querySelector(`[data-option="${state.focusOption}"]`);

    if (input instanceof HTMLInputElement) {
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    }

    state.focusOption = null;
  }
}

function addTaskFromCurrentConfig() {
  if (!state.selectedFile) {
    showToast("请先选择媒体文件");
    return;
  }

  if (isExecutorReady()) {
    executeVideoTask();
    return;
  }

  const activeAction = getActiveVideoAction();
  const task = {
    id: `task-${Date.now()}`,
    action: activeAction.label,
    command: buildVideoCommand(state.activeVideoAction, state.selectedFile, state.videoOptions),
    fileName: getActionOutputName(state.activeVideoAction, state.selectedFile, state.videoOptions),
    icon: activeAction.icon,
    status: "已生成",
    time: "刚刚",
  };

  state.recentTasks = [task, ...state.recentTasks.filter((item) => !String(item.id).startsWith("sample-"))].slice(0, 8);
  saveRecentTasks();
  showToast("任务已加入最近任务", "success");
}

function mapServerTaskStatus(status) {
  if (status === "completed") {
    return "完成";
  }

  if (status === "failed") {
    return "失败";
  }

  return "处理中";
}

function upsertRecentTaskFromServer(serverTask) {
  const action = videoActions.find((item) => item.id === serverTask.actionId) ?? getActiveVideoAction();
  const task = {
    id: serverTask.id,
    action: serverTask.action || action.label,
    downloadUrl: serverTask.downloadUrl,
    error: serverTask.error ? String(serverTask.error).slice(0, 180) : "",
    fileName: serverTask.fileName || serverTask.outputName,
    icon: action.icon,
    status: mapServerTaskStatus(serverTask.status),
    time: serverTask.status === "processing" ? "执行中" : "刚刚",
  };

  state.recentTasks = [
    task,
    ...state.recentTasks.filter((item) => item.id !== task.id && !String(item.id).startsWith("sample-")),
  ].slice(0, 8);
  saveRecentTasks();
}

async function pollTask(taskId) {
  try {
    const payload = await apiFetch(`/api/tasks/${encodeURIComponent(taskId)}`, {
      timeout: 8000,
    });
    upsertRecentTaskFromServer(payload.task);
    render();

    if (payload.task.status === "processing" || payload.task.status === "queued") {
      window.setTimeout(() => pollTask(taskId), 1000);
      return;
    }

    showToast(payload.task.status === "completed" ? "任务已完成" : "任务执行失败", payload.task.status === "completed" ? "success" : "error");
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    state.recentTasks = state.recentTasks.map((task) =>
      task.id === taskId
        ? { ...task, error: message, status: "失败", time: "刚刚" }
        : task,
    );
    saveRecentTasks();
    showToast("任务状态获取失败", "error");
    render();
  }
}

async function executeVideoTask() {
  if (!state.selectedFile) {
    showToast("请先选择媒体文件");
    return;
  }

  const activeAction = getActiveVideoAction();
  const formData = new FormData();
  formData.append("file", state.selectedFile);
  formData.append("actionId", state.activeVideoAction);
  formData.append("action", activeAction.label);
  formData.append("options", JSON.stringify(state.videoOptions));

  try {
    const payload = await apiFetch("/api/video/tasks", {
      body: formData,
      method: "POST",
      timeout: 30000,
    });
    upsertRecentTaskFromServer(payload.task);
    showToast("任务已开始执行", "success");
    render();
    pollTask(payload.task.id);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    showToast(message, "error");
    await refreshRuntimeStatus({ silent: true });
  }
}

async function copyCurrentCommand() {
  const command = buildVideoCommand(state.activeVideoAction, state.selectedFile, state.videoOptions);

  try {
    await navigator.clipboard.writeText(command);
    showToast("命令已复制", "success");
  } catch {
    showToast("当前浏览器不支持直接复制");
  }
}

async function saveExecutionSettings() {
  try {
    const payload = await apiFetch("/api/settings", {
      body: JSON.stringify(state.settingsDraft),
      headers: {
        "content-type": "application/json",
      },
      method: "POST",
    });
    syncRuntimeFromPayload(payload);
    showToast(
      payload.ffmpeg?.ok ? "设置已保存，FFmpeg 可用" : "设置已保存，但 FFmpeg 检测失败",
      payload.ffmpeg?.ok ? "success" : "error",
    );
    render();
  } catch (error) {
    showToast(error instanceof Error ? error.message : "保存设置失败", "error");
  }
}

async function probeExecutionSettings() {
  try {
    const payload = await apiFetch("/api/settings/probe", {
      body: JSON.stringify({ ffmpegPath: state.settingsDraft.ffmpegPath }),
      headers: {
        "content-type": "application/json",
      },
      method: "POST",
    });
    state.runtime = {
      ...state.runtime,
      ffmpeg: payload.ffmpeg,
      ffprobe: payload.ffprobe,
      loading: false,
      serverAvailable: true,
    };
    showToast(
      payload.ffmpeg?.ok ? "FFmpeg 路径可用" : "FFmpeg 路径不可用",
      payload.ffmpeg?.ok ? "success" : "error",
    );
    render();
  } catch (error) {
    showToast(error instanceof Error ? error.message : "检测失败，请确认本地服务已启动", "error");
  }
}

async function handleClick(event) {
  const plannedButton = event.target.closest("[data-planned='true']");
  if (plannedButton) {
    showToast("该工具模块正在规划中");
    return;
  }

  const navButton = event.target.closest("[data-nav]");
  if (navButton) {
    navigate(navButton.dataset.nav);
    return;
  }

  const videoButton = event.target.closest("[data-video-action]");
  if (videoButton) {
    navigate("video", videoButton.dataset.videoAction);
    return;
  }

  const intentButton = event.target.closest("[data-intent]");
  if (!intentButton) {
    return;
  }

  const intent = intentButton.dataset.intent;

  if (intent === "add-task") {
    addTaskFromCurrentConfig();
  }

  if (intent === "copy-command") {
    copyCurrentCommand();
  }

  if (intent === "clear-recent") {
    state.recentTasks = [];
    saveRecentTasks();
    showToast("最近任务已清空", "success");
  }

  if (intent === "reset-options") {
    state.videoOptions = { ...defaultVideoOptions };
    showToast("参数已重置", "success");
  }

  if (intent === "remove-file") {
    state.selectedFile = null;
    render();
  }

  if (intent === "add-tool") {
    showToast("工具收集入口已预留");
  }

  if (intent === "refresh-runtime") {
    await refreshRuntimeStatus({ silent: false });
  }

  if (intent === "probe-ffmpeg") {
    await probeExecutionSettings();
  }

  if (intent === "save-settings") {
    await saveExecutionSettings();
  }

  if (intent === "dismiss-tip") {
    intentButton.closest(".tip-bar")?.remove();
  }
}

function handleInput(event) {
  if (event.target.id !== "commandSearch") {
    const optionName = event.target.dataset.option;
    const settingName = event.target.dataset.setting;

    if (optionName && event.target instanceof HTMLInputElement && event.target.type === "text") {
      state.videoOptions[optionName] = event.target.value;
      state.focusOption = optionName;
      render();
    }

    if (settingName && event.target instanceof HTMLInputElement && event.target.type === "text") {
      state.settingsDraft[settingName] = event.target.value;
    }

    return;
  }

  state.query = event.target.value;
  state.focusSearch = true;
  render();
}

function handleChange(event) {
  if (event.target.id === "fileInput") {
    const [file] = event.target.files;
    state.selectedFile = file ?? null;
    render();
    return;
  }

  const optionName = event.target.dataset.option;
  const settingName = event.target.dataset.setting;

  if (settingName) {
    state.settingsDraft[settingName] =
      event.target.type === "checkbox" ? event.target.checked : event.target.value;
    return;
  }

  if (!optionName) {
    return;
  }

  state.videoOptions[optionName] =
    event.target.type === "checkbox" ? event.target.checked : event.target.value;
  render();
}

function handleDrop(event) {
  const dropzone = event.target.closest("[data-dropzone]");
  if (!dropzone) {
    return;
  }

  event.preventDefault();
  state.dragActive = false;
  const [file] = event.dataTransfer.files;
  state.selectedFile = file ?? null;
  render();
}

function handleDrag(event, active) {
  const dropzone = event.target.closest("[data-dropzone]");
  if (!dropzone) {
    return;
  }

  event.preventDefault();
  state.dragActive = active;
  render();
}

function handleKeydown(event) {
  const target = event.target;
  const typing = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement;

  if ((event.key === "/" || (event.metaKey && event.key.toLowerCase() === "k")) && !typing) {
    event.preventDefault();
    state.focusSearch = true;
    render();
    return;
  }

  if (!typing && /^[1-5]$/.test(event.key)) {
    const action = videoActions.find((item) => item.shortcut === event.key);
    if (action) {
      navigate("video", action.id);
    }
  }

  if (event.key === "Enter" && target.id === "commandSearch") {
    const [firstMatch] = getFilteredActions();
    if (firstMatch) {
      navigate("video", firstMatch.id);
    }
  }
}

window.addEventListener("hashchange", () => {
  parseHash();
  render();
});

app.addEventListener("click", handleClick);
app.addEventListener("input", handleInput);
app.addEventListener("change", handleChange);
app.addEventListener("dragover", (event) => handleDrag(event, true));
app.addEventListener("dragleave", (event) => handleDrag(event, false));
app.addEventListener("drop", handleDrop);
window.addEventListener("keydown", handleKeydown);

parseHash();
render();
refreshRuntimeStatus({ silent: true });
