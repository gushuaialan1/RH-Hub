function ensureFetch() {
  if (typeof fetch !== 'function') {
    throw new Error('Global fetch is not available. Use Node 18+ or provide a fetch polyfill.');
  }
}

function normalizeBaseUrl(value) {
  if (!value) return '';
  return value.replace(/\/+$/, '');
}

class RHHUBClient {
  constructor(options) {
    const baseUrl = normalizeBaseUrl(options?.baseUrl || 'http://localhost:8787');
    if (!baseUrl) throw new Error('baseUrl is required');
    this.baseUrl = baseUrl;
    this.defaultHeaders = options?.headers || {};
  }

  async request(path, options) {
    ensureFetch();
    const url = `${this.baseUrl}${path}`;
    const headers = Object.assign({}, this.defaultHeaders, options?.headers || {});
    const res = await fetch(url, {
      method: options?.method || 'GET',
      headers,
      body: options?.body
    });

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`HTTP ${res.status}: ${text || res.statusText}`);
    }

    const json = await res.json();
    return json;
  }

  async getNodeList(apiKey, webappId) {
    if (!apiKey || !webappId) throw new Error('apiKey and webappId are required');
    return this.request('/api/node-list', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiKey, webappId })
    });
  }

  async uploadFile(apiKey, file) {
    if (!apiKey || !file) throw new Error('apiKey and file are required');
    const formData = new FormData();
    formData.append('apiKey', apiKey);
    formData.append('file', file);
    return this.request('/api/upload', {
      method: 'POST',
      body: formData
    });
  }

  async submitTask(apiKey, webappId, nodeInfoList) {
    if (!apiKey || !webappId || !Array.isArray(nodeInfoList)) {
      throw new Error('apiKey, webappId, and nodeInfoList are required');
    }
    return this.request('/api/submit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiKey, webappId, nodeInfoList })
    });
  }

  async queryTaskOutputs(apiKey, taskId) {
    if (!apiKey || !taskId) throw new Error('apiKey and taskId are required');
    return this.request('/api/outputs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiKey, taskId })
    });
  }

  async getAccountInfo(apiKey) {
    if (!apiKey) throw new Error('apiKey is required');
    return this.request('/api/account', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiKey })
    });
  }

  async getOfficialAppList(options) {
    const body = {
      current: options?.current || 1,
      size: options?.size || 50,
      sort: options?.sort || 'RECOMMEND',
      carefullyChosen: typeof options?.carefullyChosen === 'boolean' ? options.carefullyChosen : true
    };
    if (options?.search && String(options.search).trim()) {
      body.search = String(options.search).trim();
    }
    return this.request('/api/app-list', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
  }

  async getAppDetailById(appId) {
    if (!appId) throw new Error('appId is required');
    return this.request('/api/app-detail', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ appId })
    });
  }

  async startBatch(payload) {
    if (!payload || !payload.webappId || !Array.isArray(payload.tasks) || payload.tasks.length === 0) {
      throw new Error('webappId and tasks are required');
    }
    if (!Array.isArray(payload.apiKeys) || payload.apiKeys.length === 0) {
      throw new Error('apiKeys are required');
    }
    return this.request('/api/batch/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
  }

  async getBatchStatus(jobId) {
    if (!jobId) throw new Error('jobId is required');
    return this.request(`/api/batch/${encodeURIComponent(jobId)}`, {
      method: 'GET'
    });
  }

  async cancelBatch(jobId) {
    if (!jobId) throw new Error('jobId is required');
    return this.request(`/api/batch/${encodeURIComponent(jobId)}/cancel`, {
      method: 'POST'
    });
  }

  buildFileUrl(value) {
    if (!value) return '';
    return `${this.baseUrl}/api/file?value=${encodeURIComponent(value)}`;
  }
}

module.exports = {
  RHHUBClient
};
