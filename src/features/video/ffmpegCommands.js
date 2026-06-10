const qualityMap = {
  high: "18",
  balanced: "22",
  small: "28",
};

const compressionMap = {
  light: { crf: "23", preset: "medium", label: "轻量压缩" },
  balanced: { crf: "26", preset: "slow", label: "均衡压缩" },
  strong: { crf: "30", preset: "slow", label: "强力压缩" },
};

function cleanExtension(value, fallback = "mp4") {
  const normalized = String(value || "")
    .trim()
    .toLowerCase()
    .replace(/^\.+/, "");

  return /^[a-z0-9][a-z0-9+_-]{0,15}$/.test(normalized)
    ? normalized
    : fallback;
}

function cleanGifFps(value) {
  const fps = Number.parseInt(value, 10);
  return Number.isFinite(fps) && fps >= 1 && fps <= 60 ? String(fps) : "12";
}

function cleanGifWidth(value) {
  if (value === "source") {
    return "iw";
  }

  const width = Number.parseInt(value, 10);
  return Number.isFinite(width) && width >= 120 && width <= 3840
    ? String(width)
    : "720";
}

function quote(value) {
  return `"${String(value).replaceAll('"', '\\"')}"`;
}

function commandToken(value) {
  const text = String(value);
  return /^[A-Za-z0-9_./:=,+-]+$/.test(text) ? text : quote(text);
}

function baseName(fileName) {
  return String(fileName || "input.mp4").replace(/\.[^.]+$/, "");
}

function fileNameOrDefault(file) {
  return file?.name || "input.mp4";
}

export function getVideoOutputFormat(options) {
  return cleanExtension(
    options.format === "custom" ? options.customFormat : options.format,
  );
}

export function getActionOutputName(actionId, file, options) {
  const name = baseName(fileNameOrDefault(file));

  if (actionId === "audio") {
    return `${name}_audio.${options.audioFormat}`;
  }

  if (actionId === "trim") {
    return `${name}_clip.${options.trimFormat}`;
  }

  if (actionId === "compress") {
    return `${name}_compressed.mp4`;
  }

  if (actionId === "inspect") {
    return `${name}_metadata.txt`;
  }

  return `${name}_converted.${getVideoOutputFormat(options)}`;
}

export function getExecutableName(actionId, ffmpegPath = "") {
  if (actionId !== "inspect") {
    return ffmpegPath || "ffmpeg";
  }

  if (!ffmpegPath || ffmpegPath === "ffmpeg") {
    return "ffprobe";
  }

  return ffmpegPath.replace(/ffmpeg(\.exe)?$/i, "ffprobe$1");
}

export function buildVideoArgs(actionId, inputPath, outputPath, options) {
  if (actionId === "trim") {
    return [
      "-ss",
      options.startTime || "00:00:00",
      "-to",
      options.endTime || "00:00:20",
      "-i",
      inputPath,
      "-c",
      options.trimMode === "reencode" ? "libx264" : "copy",
      outputPath,
    ];
  }

  if (actionId === "audio") {
    const codec = options.audioFormat === "mp3" ? "libmp3lame" : "aac";

    return [
      "-i",
      inputPath,
      "-vn",
      "-c:a",
      codec,
      "-b:a",
      options.audioBitrate,
      outputPath,
    ];
  }

  if (actionId === "compress") {
    const profile = compressionMap[options.compression] ?? compressionMap.balanced;

    return [
      "-i",
      inputPath,
      "-c:v",
      "libx264",
      "-preset",
      profile.preset,
      "-crf",
      profile.crf,
      "-c:a",
      "aac",
      "-b:a",
      "128k",
      outputPath,
    ];
  }

  if (actionId === "inspect") {
    return [
      "-hide_banner",
      "-show_format",
      "-show_streams",
      inputPath,
    ];
  }

  const outputFormat = getVideoOutputFormat(options);

  if (outputFormat === "gif") {
    const fps = cleanGifFps(options.gifFps);
    const width = cleanGifWidth(options.gifWidth);
    const scale = width === "iw" ? "scale=iw:ih:flags=lanczos" : `scale=${width}:-1:flags=lanczos`;

    return [
      "-i",
      inputPath,
      "-vf",
      `fps=${fps},${scale},split[s0][s1];[s0]palettegen[p];[s1][p]paletteuse`,
      "-loop",
      "0",
      outputPath,
    ];
  }

  return [
    "-i",
    inputPath,
    ...(options.resolution === "source" ? [] : ["-vf", `scale=${options.resolution}`]),
    "-c:v",
    options.videoCodec,
    "-preset",
    "medium",
    "-crf",
    qualityMap[options.quality] ?? qualityMap.balanced,
    "-c:a",
    "aac",
    outputPath,
  ];
}

export function buildVideoCommand(actionId, file, options) {
  const input = fileNameOrDefault(file);
  const output = getActionOutputName(actionId, file, options);
  const executable = getExecutableName(actionId);
  const args = buildVideoArgs(actionId, input, output, options);
  const command = [executable, ...args].map(commandToken).join(" ");

  return actionId === "inspect" ? `${command} > ${quote(output)}` : command;
}

export function getProcessingModeLabel(options) {
  const profile = compressionMap[options.compression] ?? compressionMap.balanced;
  return profile.label;
}
