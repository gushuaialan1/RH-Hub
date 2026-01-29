const express = require('express');
const cors = require('cors');
const multer = require('multer');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const {
  API_HOST,
  buildFileUrl,
  getNodeList,
  uploadFile,
  submitTask,
  queryTaskOutputs,
  getAccountInfo,
  getOfficialAppList,
  getAppDetailById
} = require('./runninghub');

const app = express();
const upload = multer({ storage: multer.memoryStorage() });

app.use(cors());
app.use(express.json({ limit: '10mb' }));

const PORT = process.env.PORT || 8787;

const batchJobs = new Map();
const DATA_DIR = process.env.RH_HUB_DATA_DIR || path.join(__dirname, '..', 'data');
const JOBS_FILE = path.join(DATA_DIR, 'batch-jobs.json');
let saveTimer = null;

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function loadJobsFromDisk() {
  try {
    ensureDataDir();
    if (!fs.existsSync(JOBS_FILE)) return;
    const raw = fs.readFileSync(JOBS_FILE, 'utf8');
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return;

    Object.values(parsed).forEach(job => {
      if (job && job.id) {
        batchJobs.set(job.id, job);
      }
    });
  } catch (err) {
    console.error('[rh-hub] failed to load jobs:', err.message || err);
  }
}

function saveJobsToDisk() {
  try {
    ensureDataDir();
    const serialized = {};
    batchJobs.forEach((job, id) => {
      serialized[id] = job;
    });
    fs.writeFileSync(JOBS_FILE, JSON.stringify(serialized, null, 2), 'utf8');
  } catch (err) {
    console.error('[rh-hub] failed to save jobs:', err.message || err);
  }
}

function scheduleSave() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    saveJobsToDisk();
  }, 500);
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function badRequest(message) {
  const err = new Error(message);
  err.status = 400;
  return err;
}

function asyncHandler(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

app.get('/health', (req, res) => {
  res.json({ ok: true, service: 'rh-hub', baseUrl: API_HOST });
});

app.get('/api/file', (req, res) => {
  const value = req.query.value;
  if (!value) {
    return res.status(400).json({ code: -1, msg: 'Missing value', data: null });
  }

  const target = buildFileUrl(String(value));
  return res.redirect(target);
});

app.post('/api/node-list', asyncHandler(async (req, res) => {
  const { apiKey, webappId } = req.body || {};
  if (!apiKey || !webappId) throw badRequest('apiKey and webappId are required');
  const json = await getNodeList(apiKey, webappId);
  res.json(json);
}));

app.post('/api/upload', upload.single('file'), asyncHandler(async (req, res) => {
  const apiKey = req.body?.apiKey;
  const file = req.file;
  if (!apiKey) throw badRequest('apiKey is required');
  if (!file) throw badRequest('file is required');

  const json = await uploadFile(apiKey, file);
  res.json(json);
}));

app.post('/api/submit', asyncHandler(async (req, res) => {
  const { apiKey, webappId, nodeInfoList } = req.body || {};
  if (!apiKey || !webappId || !Array.isArray(nodeInfoList)) {
    throw badRequest('apiKey, webappId, and nodeInfoList are required');
  }

  const json = await submitTask(apiKey, webappId, nodeInfoList);
  res.json(json);
}));

app.post('/api/outputs', asyncHandler(async (req, res) => {
  const { apiKey, taskId } = req.body || {};
  if (!apiKey || !taskId) throw badRequest('apiKey and taskId are required');

  const json = await queryTaskOutputs(apiKey, taskId);
  res.json(json);
}));

app.post('/api/account', asyncHandler(async (req, res) => {
  const { apiKey } = req.body || {};
  if (!apiKey) throw badRequest('apiKey is required');

  const json = await getAccountInfo(apiKey);
  res.json(json);
}));

app.post('/api/app-list', asyncHandler(async (req, res) => {
  const { current, size, sort, search, carefullyChosen } = req.body || {};
  const body = {
    current: current || 1,
    size: size || 50,
    carefullyChosen: typeof carefullyChosen === 'boolean' ? carefullyChosen : true,
    sort: sort || 'RECOMMEND'
  };

  if (search && String(search).trim()) {
    body.search = String(search).trim();
  }

  const json = await getOfficialAppList(body);
  res.json(json);
}));

app.post('/api/app-detail', asyncHandler(async (req, res) => {
  const { appId } = req.body || {};
  if (!appId) throw badRequest('appId is required');

  const json = await getAppDetailById(appId);
  res.json(json);
}));

app.post('/api/batch/start', asyncHandler(async (req, res) => {
  const { apiKeys, webappId, tasks, options } = req.body || {};

  if (!webappId) throw badRequest('webappId is required');
  if (!Array.isArray(tasks) || tasks.length === 0) throw badRequest('tasks must be a non-empty array');
  if (!Array.isArray(apiKeys) || apiKeys.length === 0) throw badRequest('apiKeys must be a non-empty array');

  const normalizedKeys = apiKeys
    .filter(item => item && item.apiKey)
    .map(item => ({
      apiKey: String(item.apiKey),
      concurrency: Math.max(1, Math.min(999, parseInt(item.concurrency || 1, 10)))
    }));

  if (normalizedKeys.length === 0) throw badRequest('apiKeys must include at least one valid apiKey');

  const jobId = crypto.randomUUID();
  const now = Date.now();
  const job = {
    id: jobId,
    status: 'running',
    createdAt: now,
    startedAt: now,
    finishedAt: null,
    updatedAt: now,
    webappId: String(webappId),
    total: tasks.length,
    completed: 0,
    failed: 0,
    cancelRequested: false,
    results: [],
    failures: [],
    taskStates: Array.from({ length: tasks.length }, () => ({ status: 'pending', taskId: null }))
  };

  batchJobs.set(jobId, job);
  scheduleSave();

  const pollIntervalMs = Math.max(1000, Math.min(30000, parseInt(options?.pollIntervalMs || 3000, 10)));

  const runJob = async () => {
    let nextIndex = 0;
    const total = tasks.length;

    const getNextIndex = () => {
      if (job.cancelRequested) return null;
      if (nextIndex >= total) return null;
      const idx = nextIndex;
      nextIndex += 1;
      return idx;
    };

    const handleTask = async (apiKey, taskIndex) => {
      if (job.cancelRequested) return;

      const task = tasks[taskIndex];
      const nodeInfoList = Array.isArray(task?.nodeInfoList) ? task.nodeInfoList : null;
      if (!nodeInfoList) {
        job.failed += 1;
        job.taskStates[taskIndex] = { status: 'failed', taskId: null };
        job.failures.push({ taskIndex, error: 'nodeInfoList is required' });
        job.updatedAt = Date.now();
        scheduleSave();
        return;
      }

      job.taskStates[taskIndex] = { status: 'running', taskId: null };
      job.updatedAt = Date.now();
      scheduleSave();

      try {
        let nodesToSubmit = JSON.parse(JSON.stringify(nodeInfoList));
        const pendingFiles = Array.isArray(task?.files) ? task.files : [];

        if (pendingFiles.length > 0) {
          for (const fileItem of pendingFiles) {
            if (job.cancelRequested) return;
            if (!fileItem || !fileItem.contentBase64 || !fileItem.nodeId) continue;

            const buffer = Buffer.from(String(fileItem.contentBase64), 'base64');
            const uploadRes = await uploadFile(apiKey, {
              buffer,
              mimetype: fileItem.mimeType || 'application/octet-stream',
              originalname: fileItem.filename || 'upload.bin'
            });

            const nodeIndex = nodesToSubmit.findIndex(n => String(n.nodeId) === String(fileItem.nodeId) && (n.fieldName || '') === (fileItem.fieldName || ''));
            if (nodeIndex !== -1 && uploadRes?.data?.fileName) {
              nodesToSubmit[nodeIndex].fieldValue = uploadRes.data.fileName;
            }
          }
        }

        const submitRes = await submitTask(apiKey, webappId, nodesToSubmit);
        if (submitRes?.code !== 0) {
          throw new Error(submitRes?.msg || 'Submission failed');
        }
        const taskId = submitRes?.data?.taskId;
        job.taskStates[taskIndex] = { status: 'queued', taskId };
        job.updatedAt = Date.now();
        scheduleSave();

        if (!taskId) throw new Error('Missing taskId');

        if (submitRes?.data?.promptTips) {
          try {
            const promptTips = JSON.parse(submitRes.data.promptTips);
            if (promptTips?.node_errors && Object.keys(promptTips.node_errors).length > 0) {
              throw new Error(submitRes?.msg || 'node_errors');
            }
          } catch (err) {
            throw new Error(submitRes?.msg || 'node_errors');
          }
        }

        while (!job.cancelRequested) {
          const outputRes = await queryTaskOutputs(apiKey, taskId);
          if (outputRes.code === 0 && Array.isArray(outputRes.data) && outputRes.data.length > 0) {
            job.completed += 1;
            job.taskStates[taskIndex] = { status: 'success', taskId };
            job.results.push({ taskIndex, taskId, outputs: outputRes.data });
            job.updatedAt = Date.now();
            scheduleSave();
            return;
          }

          if (outputRes.code === 0) {
            // Some tasks may return code 0 with empty data while still running
            await sleep(pollIntervalMs);
            continue;
          }

          if (outputRes.code === 804 || outputRes.code === 813) {
            await sleep(pollIntervalMs);
            continue;
          }

          if (outputRes.code === 805) {
            const reason = outputRes.data?.failedReason;
            const msg = reason?.exception_message || outputRes.msg || 'Task failed';
            throw new Error(msg);
          }

          const fallbackMsg = outputRes.msg || `Task failed (code: ${outputRes.code})`;
          throw new Error(fallbackMsg);
        }
      } catch (err) {
        job.failed += 1;
        job.taskStates[taskIndex] = { status: 'failed', taskId: null };
        job.failures.push({ taskIndex, error: err.message || 'Unknown error' });
        job.updatedAt = Date.now();
        scheduleSave();
      }
    };

    const workers = [];
    normalizedKeys.forEach((config, configIndex) => {
      for (let i = 0; i < config.concurrency; i += 1) {
        const apiKey = config.apiKey;
        workers.push((async () => {
          while (!job.cancelRequested) {
            const taskIndex = getNextIndex();
            if (taskIndex === null) return;
            await handleTask(apiKey, taskIndex);
            await sleep(200);
          }
        })());
      }
    });

    await Promise.all(workers);

    if (job.cancelRequested) {
      job.status = 'canceled';
    } else if (job.failed > 0) {
      job.status = 'completed';
    } else {
      job.status = 'completed';
    }
    job.finishedAt = Date.now();
    job.updatedAt = Date.now();
    scheduleSave();
  };

  setImmediate(runJob);

  res.json({ code: 0, msg: 'ok', data: { jobId } });
}));

app.get('/api/batch/:jobId', asyncHandler(async (req, res) => {
  const jobId = req.params.jobId;
  const job = batchJobs.get(jobId);
  if (!job) {
    return res.status(404).json({ code: -1, msg: 'job not found', data: null });
  }

  res.json({
    code: 0,
    msg: 'ok',
    data: {
      id: job.id,
      status: job.status,
      createdAt: job.createdAt,
      startedAt: job.startedAt,
      finishedAt: job.finishedAt,
      updatedAt: job.updatedAt,
      webappId: job.webappId,
      total: job.total,
      completed: job.completed,
      failed: job.failed,
      taskStates: job.taskStates,
      results: job.results,
      failures: job.failures
    }
  });
}));

app.post('/api/batch/:jobId/cancel', asyncHandler(async (req, res) => {
  const jobId = req.params.jobId;
  const job = batchJobs.get(jobId);
  if (!job) {
    return res.status(404).json({ code: -1, msg: 'job not found', data: null });
  }

  job.cancelRequested = true;
  if (job.status === 'running') {
    job.status = 'canceling';
  }
  job.updatedAt = Date.now();
  scheduleSave();

  res.json({ code: 0, msg: 'ok', data: { jobId, status: job.status } });
}));

app.use((err, req, res, next) => {
  const status = err.status || 500;
  res.status(status).json({
    code: -1,
    msg: err.message || 'Internal server error',
    data: null
  });
});

app.listen(PORT, () => {
  console.log(`[rh-hub] server running on http://localhost:${PORT}`);
});

loadJobsFromDisk();
process.on('SIGINT', () => {
  saveJobsToDisk();
  process.exit(0);
});
process.on('SIGTERM', () => {
  saveJobsToDisk();
  process.exit(0);
});
