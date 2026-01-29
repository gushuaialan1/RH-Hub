const API_HOST = process.env.RUNNINGHUB_BASE_URL || 'https://www.runninghub.cn';

function ensureFetch() {
  if (typeof fetch !== 'function') {
    throw new Error('Global fetch is not available. Use Node 18+ or provide a fetch polyfill.');
  }
}

async function handleResponse(response) {
  if (!response.ok) {
    throw new Error(`HTTP Error: ${response.status} ${response.statusText}`);
  }
  return await response.json();
}

function buildFileUrl(value) {
  if (!value) return '';
  if (/^(https?:\/\/|data:)/i.test(value)) return value;
  return `${API_HOST}/task/openapi/view/${value}`;
}

async function getNodeList(apiKey, webappId) {
  ensureFetch();
  const url = `${API_HOST}/api/webapp/apiCallDemo?apiKey=${encodeURIComponent(apiKey)}&webappId=${encodeURIComponent(webappId)}`;
  const response = await fetch(url, {
    method: 'GET',
    headers: { Accept: 'application/json' }
  });
  return await handleResponse(response);
}

async function uploadFile(apiKey, file) {
  ensureFetch();
  const url = `${API_HOST}/task/openapi/upload`;

  const formData = new FormData();
  formData.append('apiKey', apiKey);
  formData.append('fileType', 'input');

  const blob = new Blob([file.buffer], { type: file.mimetype || 'application/octet-stream' });
  formData.append('file', blob, file.originalname || 'upload.bin');

  const response = await fetch(url, {
    method: 'POST',
    body: formData
  });

  return await handleResponse(response);
}

async function submitTask(apiKey, webappId, nodeInfoList) {
  ensureFetch();
  const url = `${API_HOST}/task/openapi/ai-app/run`;
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ apiKey, webappId, nodeInfoList })
  });
  return await handleResponse(response);
}

async function queryTaskOutputs(apiKey, taskId) {
  ensureFetch();
  const url = `${API_HOST}/task/openapi/outputs`;
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ apiKey, taskId })
  });
  return await handleResponse(response);
}

async function getAccountInfo(apiKey) {
  ensureFetch();
  const url = `${API_HOST}/uc/openapi/accountStatus`;
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Host: 'www.runninghub.cn'
    },
    body: JSON.stringify({ apikey: apiKey })
  });
  return await handleResponse(response);
}

async function getOfficialAppList(body) {
  ensureFetch();
  const url = `${API_HOST}/api/webapp/list`;
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  return await handleResponse(response);
}

async function getAppDetailById(appId) {
  const body = {
    current: 1,
    size: 1,
    search: String(appId)
  };

  try {
    const json = await getOfficialAppList(body);
    if (json.code !== 0 || !json.data?.records?.length) {
      return { code: 0, msg: 'ok', data: null };
    }

    const app = json.data.records[0];
    if (String(app.id) === String(appId)) {
      return { code: 0, msg: 'ok', data: app };
    }

    return { code: 0, msg: 'ok', data: null };
  } catch (err) {
    return { code: -1, msg: err.message || 'Failed to fetch app detail', data: null };
  }
}

module.exports = {
  API_HOST,
  buildFileUrl,
  getNodeList,
  uploadFile,
  submitTask,
  queryTaskOutputs,
  getAccountInfo,
  getOfficialAppList,
  getAppDetailById
};
