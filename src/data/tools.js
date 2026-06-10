export const toolModules = [
  {
    id: "workbench",
    label: "工作台",
    icon: "home",
    status: "active",
  },
  {
    id: "video",
    label: "视频工具",
    icon: "film",
    status: "ready",
  },
  {
    id: "documents",
    label: "文档工具",
    icon: "fileText",
    status: "planned",
  },
  {
    id: "sheets",
    label: "表格工具",
    icon: "table",
    status: "planned",
  },
  {
    id: "images",
    label: "图片工具",
    icon: "image",
    status: "planned",
  },
  {
    id: "settings",
    label: "设置",
    icon: "settings",
    status: "ready",
  },
];

export const videoActions = [
  {
    id: "convert",
    label: "视频转换",
    shortLabel: "转换",
    description: "转换视频格式",
    icon: "repeat",
    shortcut: "1",
  },
  {
    id: "trim",
    label: "截取片段",
    shortLabel: "截取",
    description: "快速剪辑视频",
    icon: "scissors",
    shortcut: "2",
  },
  {
    id: "audio",
    label: "提取音频",
    shortLabel: "音频",
    description: "导出音频文件",
    icon: "music",
    shortcut: "3",
  },
  {
    id: "compress",
    label: "压缩视频",
    shortLabel: "压缩",
    description: "减小视频体积",
    icon: "archive",
    shortcut: "4",
  },
  {
    id: "inspect",
    label: "格式检测",
    shortLabel: "检测",
    description: "查看媒体信息",
    icon: "info",
    shortcut: "5",
  },
];

export const plannedModules = [
  {
    id: "documents",
    label: "文档工具",
    description: "PDF、Word 与批注处理",
    icon: "fileText",
  },
  {
    id: "sheets",
    label: "表格工具",
    description: "CSV 清洗与表格转换",
    icon: "table",
  },
  {
    id: "images",
    label: "图片工具",
    description: "图片压缩、裁剪与格式转换",
    icon: "image",
  },
];

export const defaultRecentTasks = [
  {
    id: "sample-convert",
    fileName: "会议记录.mp4",
    action: "视频转换",
    status: "示例",
    time: "2 分钟前",
    icon: "fileVideo",
  },
  {
    id: "sample-trim",
    fileName: "演示片段.mp4",
    action: "截取片段",
    status: "示例",
    time: "15 分钟前",
    icon: "scissors",
  },
  {
    id: "sample-audio",
    fileName: "背景音乐.mp3",
    action: "提取音频",
    status: "示例",
    time: "32 分钟前",
    icon: "music",
  },
];
