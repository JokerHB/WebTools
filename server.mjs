import { createServer } from "node:http";
import { createReadStream } from "node:fs";
import {
  mkdir,
  readFile,
  stat,
  unlink,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, extname, join, resolve } from "node:path";
import { spawn } from "node:child_process";
import { Readable } from "node:stream";
import {
  buildVideoArgs,
  getActionOutputName,
  getExecutableName,
} from "./src/features/video/ffmpegCommands.js";

const HOST = "127.0.0.1";
const PORT = Number.parseInt(process.env.PORT || "5050", 10);
const ROOT_DIR = process.cwd();
const STATE_DIR = join(ROOT_DIR, ".webtools");
const UPLOAD_DIR = join(STATE_DIR, "uploads");
const DEFAULT_OUTPUT_DIR = join(STATE_DIR, "outputs");
const SETTINGS_PATH = join(STATE_DIR, "settings.json");

const contentTypes = new Map([
  [".html", "text/html; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"],
  [".css", "text/css; charset=utf-8"],
  [".json", "application/json; charset=utf-8"],
  [".png", "image/png"],
  [".jpg", "image/jpeg"],
  [".jpeg", "image/jpeg"],
  [".svg", "image/svg+xml"],
  [".txt", "text/plain; charset=utf-8"],
]);

const tasks = new Map();

function defaultSettings() {
  return {
    ffmpegPath: "ffmpeg",
    keepUploads: false,
    outputDirectory: DEFAULT_OUTPUT_DIR,
  };
}

function sanitizeFilename(value, fallback = "output") {
  const cleaned = basename(String(value || fallback))
    .replace(/[^\p{L}\p{N}._ -]+/gu, "_")
    .replace(/\s+/g, " ")
    .trim();

  return cleaned || fallback;
}

function resolveUserPath(value, fallback) {
  const text = String(value || "").trim();

  if (!text) {
    return fallback;
  }

  return resolve(ROOT_DIR, text);
}

function writeJson(res, statusCode, payload) {
  const body = JSON.stringify(payload, null, 2);
  res.writeHead(statusCode, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  });
  res.end(body);
}

async function readJsonBody(req) {
  const chunks = [];

  for await (const chunk of req) {
    chunks.push(chunk);
  }

  const body = Buffer.concat(chunks).toString("utf8");
  return body ? JSON.parse(body) : {};
}

async function readSettings() {
  await mkdir(STATE_DIR, { recursive: true });

  try {
    const raw = await readFile(SETTINGS_PATH, "utf8");
    return { ...defaultSettings(), ...JSON.parse(raw) };
  } catch {
    return defaultSettings();
  }
}

async function saveSettings(nextSettings) {
  const settings = {
    ...defaultSettings(),
    ...nextSettings,
    ffmpegPath: String(nextSettings.ffmpegPath || "ffmpeg").trim() || "ffmpeg",
    outputDirectory: resolveUserPath(nextSettings.outputDirectory, DEFAULT_OUTPUT_DIR),
  };

  await mkdir(STATE_DIR, { recursive: true });
  await mkdir(settings.outputDirectory, { recursive: true });
  await writeFile(SETTINGS_PATH, JSON.stringify(settings, null, 2));
  return settings;
}

function probeExecutable(executable) {
  return new Promise((resolveProbe) => {
    const child = spawn(executable, ["-version"], {
      shell: false,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        child.kill("SIGTERM");
        resolveProbe({
          ok: false,
          message: "检测超时",
          version: "",
        });
      }
    }, 5000);

    child.stdout.on("data", (chunk) => {
      output += chunk.toString("utf8");
    });

    child.stderr.on("data", (chunk) => {
      output += chunk.toString("utf8");
    });

    child.on("error", (error) => {
      if (settled) {
        return;
      }

      settled = true;
      clearTimeout(timer);
      resolveProbe({
        ok: false,
        message: error.message,
        version: "",
      });
    });

    child.on("close", (code) => {
      if (settled) {
        return;
      }

      settled = true;
      clearTimeout(timer);
      const [firstLine = ""] = output.split(/\r?\n/);
      resolveProbe({
        ok: code === 0,
        message: code === 0 ? "可用" : `退出码 ${code}`,
        version: firstLine,
      });
    });
  });
}

async function settingsWithProbe(settings = undefined) {
  const currentSettings = settings ?? (await readSettings());
  const ffmpeg = await probeExecutable(currentSettings.ffmpegPath);
  const ffprobe = await probeExecutable(getExecutableName("inspect", currentSettings.ffmpegPath));

  return {
    ...currentSettings,
    ffmpeg,
    ffprobe,
  };
}

async function toWebRequest(req) {
  return new Request(`http://${HOST}:${PORT}${req.url}`, {
    method: req.method,
    headers: req.headers,
    body: req.method === "GET" || req.method === "HEAD" ? undefined : Readable.toWeb(req),
    duplex: req.method === "GET" || req.method === "HEAD" ? undefined : "half",
  });
}

function publicTask(task) {
  return {
    id: task.id,
    action: task.action,
    actionId: task.actionId,
    completedAt: task.completedAt,
    downloadUrl: task.status === "completed" ? `/api/tasks/${task.id}/download` : "",
    error: task.error,
    fileName: task.outputName,
    inputName: task.inputName,
    outputName: task.outputName,
    startedAt: task.startedAt,
    status: task.status,
    stderr: task.stderr,
  };
}

async function runTask(task, executable, args, inputPath, outputPath, settings) {
  await mkdir(dirname(outputPath), { recursive: true });
  task.status = "processing";
  task.stderr = "";

  const finalArgs = task.actionId === "inspect" ? args : ["-y", ...args];
  const child = spawn(executable, finalArgs, {
    shell: false,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let stdout = "";
  let stderr = "";

  child.stdout.on("data", (chunk) => {
    stdout += chunk.toString("utf8");
    stdout = stdout.slice(-20000);
  });

  child.stderr.on("data", (chunk) => {
    stderr += chunk.toString("utf8");
    stderr = stderr.slice(-20000);
    task.stderr = stderr;
  });

  child.on("error", (error) => {
    task.status = "failed";
    task.error = error.message;
    task.completedAt = new Date().toISOString();
  });

  child.on("close", async (code) => {
    if (task.status === "failed") {
      return;
    }

    if (code === 0) {
      if (task.actionId === "inspect") {
        await writeFile(outputPath, stdout || stderr || "No ffprobe output.");
      }

      task.status = "completed";
      task.completedAt = new Date().toISOString();
    } else {
      task.status = "failed";
      task.error = stderr || `任务失败，退出码 ${code}`;
      task.completedAt = new Date().toISOString();
    }

    if (!settings.keepUploads) {
      await unlink(inputPath).catch(() => {});
    }
  });
}

async function handleApi(req, res, pathname) {
  if (req.method === "GET" && pathname === "/api/health") {
    writeJson(res, 200, {
      server: true,
      settings: await settingsWithProbe(),
    });
    return;
  }

  if (req.method === "GET" && pathname === "/api/settings") {
    writeJson(res, 200, await settingsWithProbe());
    return;
  }

  if (req.method === "POST" && pathname === "/api/settings") {
    const body = await readJsonBody(req);
    const settings = await saveSettings({
      ffmpegPath: body.ffmpegPath,
      keepUploads: Boolean(body.keepUploads),
      outputDirectory: body.outputDirectory,
    });
    writeJson(res, 200, await settingsWithProbe(settings));
    return;
  }

  if (req.method === "POST" && pathname === "/api/settings/probe") {
    const body = await readJsonBody(req);
    const ffmpegPath = String(body.ffmpegPath || "ffmpeg").trim() || "ffmpeg";
    writeJson(res, 200, {
      ffmpeg: await probeExecutable(ffmpegPath),
      ffprobe: await probeExecutable(getExecutableName("inspect", ffmpegPath)),
    });
    return;
  }

  if (req.method === "POST" && pathname === "/api/video/tasks") {
    const settings = await readSettings();
    const status = await settingsWithProbe(settings);

    if (!status.ffmpeg.ok) {
      writeJson(res, 400, {
        error: "FFmpeg 不可用，请先在设置中配置可用路径。",
        status,
      });
      return;
    }

    const webRequest = await toWebRequest(req);
    const formData = await webRequest.formData();
    const file = formData.get("file");
    const actionId = String(formData.get("actionId") || "convert");
    const action = String(formData.get("action") || "视频任务");
    const options = JSON.parse(String(formData.get("options") || "{}"));

    if (!file || typeof file.arrayBuffer !== "function") {
      writeJson(res, 400, { error: "缺少媒体文件。" });
      return;
    }

    if (actionId === "inspect" && !status.ffprobe.ok) {
      writeJson(res, 400, {
        error: "FFprobe 不可用，格式检测需要与 FFmpeg 同目录的 ffprobe。",
        status,
      });
      return;
    }

    await mkdir(UPLOAD_DIR, { recursive: true });
    await mkdir(settings.outputDirectory, { recursive: true });

    const id = `task-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
    const inputName = sanitizeFilename(file.name || "input");
    const outputName = sanitizeFilename(getActionOutputName(actionId, { name: inputName }, options));
    const inputPath = join(UPLOAD_DIR, `${id}-${inputName}`);
    const outputPath = join(settings.outputDirectory, `${id}-${outputName}`);

    await writeFile(inputPath, Buffer.from(await file.arrayBuffer()));

    const task = {
      id,
      action,
      actionId,
      completedAt: "",
      error: "",
      inputName,
      outputName,
      outputPath,
      startedAt: new Date().toISOString(),
      status: "queued",
      stderr: "",
    };

    tasks.set(id, task);

    const executable = getExecutableName(actionId, settings.ffmpegPath);
    const args = buildVideoArgs(actionId, inputPath, outputPath, options);
    runTask(task, executable, args, inputPath, outputPath, settings);
    writeJson(res, 202, { task: publicTask(task) });
    return;
  }

  const taskMatch = pathname.match(/^\/api\/tasks\/([^/]+)(?:\/download)?$/);
  if (req.method === "GET" && taskMatch) {
    const task = tasks.get(taskMatch[1]);

    if (!task) {
      writeJson(res, 404, { error: "任务不存在或服务已重启。" });
      return;
    }

    if (pathname.endsWith("/download")) {
      if (task.status !== "completed") {
        writeJson(res, 409, { error: "任务尚未完成。" });
        return;
      }

      await stat(task.outputPath);
      res.writeHead(200, {
        "content-type": contentTypes.get(extname(task.outputPath).toLowerCase()) || "application/octet-stream",
        "content-disposition": `attachment; filename="${encodeURIComponent(task.outputName)}"`,
      });
      createReadStream(task.outputPath).pipe(res);
      return;
    }

    writeJson(res, 200, { task: publicTask(task) });
    return;
  }

  writeJson(res, 404, { error: "API 不存在。" });
}

async function serveStatic(req, res, pathname) {
  const routePath = pathname === "/" ? "/index.html" : decodeURIComponent(pathname);
  const filePath = resolve(ROOT_DIR, `.${routePath}`);

  if (!filePath.startsWith(ROOT_DIR)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  try {
    const fileStat = await stat(filePath);

    if (!fileStat.isFile()) {
      res.writeHead(404);
      res.end("Not found");
      return;
    }

    res.writeHead(200, {
      "content-type": contentTypes.get(extname(filePath).toLowerCase()) || "application/octet-stream",
      "cache-control": "no-store",
    });
    createReadStream(filePath).pipe(res);
  } catch {
    res.writeHead(404);
    res.end("Not found");
  }
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${HOST}:${PORT}`);

    if (url.pathname.startsWith("/api/")) {
      await handleApi(req, res, url.pathname);
      return;
    }

    await serveStatic(req, res, url.pathname);
  } catch (error) {
    writeJson(res, 500, {
      error: error instanceof Error ? error.message : String(error),
    });
  }
});

await mkdir(DEFAULT_OUTPUT_DIR, { recursive: true });
await mkdir(UPLOAD_DIR, { recursive: true });

server.listen(PORT, HOST, () => {
  console.log(`WebTools is running at http://${HOST}:${PORT}/`);
});
