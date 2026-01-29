const $ = (selector) => document.querySelector(selector);

const baseUrlInput = $('#baseUrl');
const apiKeyInput = $('#apiKey');
const webappIdInput = $('#webappId');
const concurrencyInput = $('#concurrency');
const taskCountInput = $('#taskCount');
const healthStatus = $('#healthStatus');
const nodesContainer = $('#nodesContainer');
const nodesEmpty = $('#nodesEmpty');
const paramsContainer = $('#paramsContainer');
const paramsEmpty = $('#paramsEmpty');
const resultsContainer = $('#resultsContainer');
const resultsEmpty = $('#resultsEmpty');
const batchStatus = $('#batchStatus');
const progressBar = $('#progressBar');
const cancelBatchBtn = $('#cancelBatch');
const baseUrlInput = $('#baseUrl');

let currentJobId = null;
let pollTimer = null;
let currentNodes = [];
const nodeUploads = new Map();

function updateStatus(el, message, isError) {
  el.textContent = message || '';
  el.style.color = isError ? '#ff8f8f' : '';
}

function setTheme(isLight) {
  document.body.classList.toggle('light', isLight);
}

$('#themeToggle').addEventListener('click', () => {
  const isLight = !document.body.classList.contains('light');
  setTheme(isLight);
});

async function request(path, options) {
  const baseUrl = baseUrlInput.value.trim().replace(/\/+$/, '');
  const url = `${baseUrl}${path}`;
  const res = await fetch(url, options);
  if (!res.ok) {
    const text = await res.text();
    throw new Error(text || res.statusText);
  }
  return await res.json();
}

function buildFileUrl(value) {
  const baseUrl = baseUrlInput.value.trim().replace(/\/+$/, '');
  return `${baseUrl}/api/file?value=${encodeURIComponent(value)}`;
}

function normalizeNodes(nodes) {
  return (nodes || []).map((node) => ({
    ...node,
    fieldData: node.fieldData || node.field_data || node.options || null
  }));
}

function parseListOptions(node) {
  const isListType = node.fieldType === 'LIST';
  const isSwitchWithData = node.fieldType === 'SWITCH' && node.fieldData;
  const isSelectField = node.fieldName === 'select' && node.fieldData;

  if (!isListType && !isSwitchWithData && !isSelectField) {
    return [];
  }

  const raw = node.fieldData;
  const fallback = node.fieldValue ? [{ name: String(node.fieldValue), index: String(node.fieldValue) }] : [];
  if (!raw) return fallback;

  const normalizeOption = (opt) => {
    if (typeof opt === 'string' || typeof opt === 'number') {
      const val = String(opt);
      return { name: val, index: val };
    }
    if (opt && typeof opt === 'object') {
      const name = opt.name || opt.label || opt.value || opt.index;
      const index = opt.index || opt.value || opt.name || opt.label;
      if (name !== undefined && index !== undefined) {
        return { name: String(name), index: String(index) };
      }
    }
    return null;
  };

  if (Array.isArray(raw)) {
    if (raw.length > 0 && typeof raw[0] === 'object' && raw[0] !== null && !Array.isArray(raw[0])) {
      const options = raw.map((item) => {
        if ('name' in item) {
          const label = item.description ? `${item.name} - ${item.description}` : item.name;
          return {
            name: String(label),
            index: item.index !== undefined ? String(item.index) : String(item.name)
          };
        }
        if ('label' in item) {
          return {
            name: String(item.label),
            index: item.value !== undefined ? String(item.value) : String(item.label)
          };
        }
        if ('text' in item) {
          return {
            name: String(item.text),
            index: item.value !== undefined ? String(item.value) : (item.id !== undefined ? String(item.id) : String(item.text))
          };
        }
        const values = Object.values(item);
        if (values.length >= 2) return { name: String(values[0]), index: String(values[1]) };
        if (values.length === 1) return { name: String(values[0]), index: String(values[0]) };
        return { name: JSON.stringify(item), index: JSON.stringify(item) };
      });
      return options.length > 0 ? options : fallback;
    }

    if (raw.length > 0 && Array.isArray(raw[0])) {
      const options = raw[0].map((item) => ({ name: String(item), index: String(item) }));
      return options.length > 0 ? options : fallback;
    }

    const options = raw.map((item) => ({ name: String(item), index: String(item) }));
    return options.length > 0 ? options : fallback;
  }

  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return parseListOptions({ ...node, fieldData: parsed });
      }
      if (parsed && Array.isArray(parsed.options)) {
        return parsed.options.map(normalizeOption).filter(Boolean);
      }
    } catch {
      // fall through to comma split
    }

    if (trimmed.includes(',')) {
      const options = trimmed
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean)
        .map((item) => ({ name: item, index: item }));
      return options.length > 0 ? options : fallback;
    }
    return fallback;
  }

  if (raw && Array.isArray(raw.options)) {
    return raw.options.map(normalizeOption).filter(Boolean);
  }

  return fallback;
}

function renderNodeList(nodes) {
  nodesContainer.innerHTML = '';
  if (!nodes.length) {
    nodesEmpty.style.display = 'block';
    return;
  }
  nodesEmpty.style.display = 'none';
  nodes.forEach((node) => {
    const card = document.createElement('div');
    card.className = 'card';
    card.innerHTML = `
        <strong>${node.description || node.fieldName || node.nodeName}</strong>
        <small>${node.fieldType} · #${node.nodeId}</small>
      `;
    nodesContainer.appendChild(card);
  });
}

function updateNodeValue(index, value) {
  currentNodes[index].fieldValue = value;
}

function renderParams(nodes) {
  paramsContainer.innerHTML = '';
  if (!nodes.length) {
    paramsEmpty.style.display = 'block';
    return;
  }
  paramsEmpty.style.display = 'none';

  nodes.forEach((node, index) => {
    const card = document.createElement('div');
    card.className = 'card';

    const label = node.description || node.fieldName || node.nodeName || `Node ${node.nodeId}`;
    const effectiveType = parseListOptions(node).length > 0 ? 'LIST' : node.fieldType;
    const nodeKey = `${node.nodeId}|${node.fieldName || ''}`;

    let inputHtml = '';
    if (effectiveType === 'IMAGE' || effectiveType === 'AUDIO' || effectiveType === 'VIDEO') {
      const fileInfo = nodeUploads.get(nodeKey);
      inputHtml = `
        <label class="field">
          <span>文件上传 (${effectiveType})</span>
          <input type="file" data-node-key="${nodeKey}" data-node-index="${index}" />
        </label>
        <label class="field">
          <span>已有文件名 (可选)</span>
          <input type="text" value="${node.fieldValue || ''}" data-input="text" data-index="${index}" />
        </label>
        <small>${fileInfo ? `已选择: ${fileInfo.filename}` : '未选择文件'}</small>
      `;
    } else if (effectiveType === 'LIST') {
      const options = parseListOptions(node);
      if (options.length > 0) {
        const selected = node.fieldValue || options[0].index;
        inputHtml = `
          <label class="field">
            <span>选项列表</span>
            <select data-input="select" data-index="${index}">
              ${options.map(opt => `<option value="${opt.index}" ${String(opt.index) === String(selected) ? 'selected' : ''}>${opt.name}</option>`).join('')}
            </select>
          </label>
        `;
      } else {
        inputHtml = `
          <label class="field">
            <span>选项列表（未解析，手动填写）</span>
            <input type="text" value="${node.fieldValue || ''}" data-input="text" data-index="${index}" />
          </label>
        `;
      }
    } else if (effectiveType === 'SWITCH') {
      const checked = String(node.fieldValue).toLowerCase() === 'true';
      inputHtml = `
        <label class="field">
          <span>开关 (true/false)</span>
          <select data-input="select" data-index="${index}">
            <option value="true" ${checked ? 'selected' : ''}>true</option>
            <option value="false" ${checked ? '' : 'selected'}>false</option>
          </select>
        </label>
      `;
    } else if (effectiveType === 'INT' || effectiveType === 'FLOAT') {
      inputHtml = `
        <label class="field">
          <span>数值</span>
          <input type="number" step="${effectiveType === 'FLOAT' ? '0.01' : '1'}" value="${node.fieldValue || ''}" data-input="text" data-index="${index}" />
        </label>
      `;
    } else if (effectiveType === 'STRING') {
      inputHtml = `
        <label class="field">
          <span>文本</span>
          <textarea data-input="text" data-index="${index}">${node.fieldValue || ''}</textarea>
        </label>
      `;
    } else {
      inputHtml = `
        <label class="field">
          <span>参数值</span>
          <input type="text" value="${node.fieldValue || ''}" data-input="text" data-index="${index}" />
        </label>
      `;
    }

    card.innerHTML = `
      <strong>${label}</strong>
      <small>${effectiveType} · #${node.nodeId}</small>
      ${inputHtml}
    `;

    paramsContainer.appendChild(card);
  });
}

paramsContainer.addEventListener('input', (event) => {
  const target = event.target;
  if (!target || !target.dataset) return;
  const index = parseInt(target.dataset.index || '', 10);
  if (Number.isNaN(index)) return;

  if (target.dataset.input === 'text' || target.dataset.input === 'select') {
    updateNodeValue(index, target.value);
  }
});

paramsContainer.addEventListener('change', (event) => {
  const target = event.target;
  if (!target) return;

  if (target.dataset && (target.dataset.input === 'text' || target.dataset.input === 'select')) {
    const index = parseInt(target.dataset.index || '', 10);
    if (!Number.isNaN(index)) {
      updateNodeValue(index, target.value);
    }
    return;
  }

  if (target.type !== 'file') return;

  const nodeKey = target.dataset.nodeKey;
  const nodeIndex = parseInt(target.dataset.nodeIndex || '', 10);
  if (!nodeKey || Number.isNaN(nodeIndex)) return;

  const file = target.files?.[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = () => {
    const result = reader.result || '';
    const base64 = String(result).split(',')[1] || '';
    nodeUploads.set(nodeKey, {
      nodeId: currentNodes[nodeIndex].nodeId,
      fieldName: currentNodes[nodeIndex].fieldName || '',
      filename: file.name,
      mimeType: file.type,
      contentBase64: base64
    });
    renderParams(currentNodes);
  };
  reader.readAsDataURL(file);
});

$('#checkHealth').addEventListener('click', async () => {
  updateStatus(healthStatus, '检查中...');
  try {
    const res = await request('/health');
    updateStatus(healthStatus, `OK: ${res.service} (${res.baseUrl})`);
  } catch (err) {
    updateStatus(healthStatus, `失败: ${err.message}`, true);
  }
});

$('#loadNodes').addEventListener('click', async () => {
  updateStatus(healthStatus, '加载节点中...');
  nodesContainer.innerHTML = '';
  nodesEmpty.style.display = 'block';
  paramsContainer.innerHTML = '';
  paramsEmpty.style.display = 'block';

  try {
    const res = await request('/api/node-list', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        apiKey: apiKeyInput.value.trim(),
        webappId: webappIdInput.value.trim()
      })
    });

    if (res.code !== 0) throw new Error(res.msg || '加载失败');

    currentNodes = normalizeNodes(res.data.nodeInfoList || []);
    renderNodeList(currentNodes);
    renderParams(currentNodes);

    updateStatus(healthStatus, `成功加载 ${res.data.nodeInfoList?.length || 0} 个节点`);
  } catch (err) {
    updateStatus(healthStatus, `失败: ${err.message}`, true);
  }
});

function clearPolling() {
  if (pollTimer) {
    clearTimeout(pollTimer);
    pollTimer = null;
  }
}

async function pollBatch(jobId) {
  try {
    const res = await request(`/api/batch/${jobId}`);
    if (res.code !== 0) throw new Error(res.msg || '查询失败');

    const data = res.data;
    const progress = data.total ? Math.round((data.completed + data.failed) / data.total * 100) : 0;
    progressBar.style.width = `${progress}%`;
    updateStatus(batchStatus, `状态: ${data.status} | 成功 ${data.completed} / 失败 ${data.failed}`);

    resultsEmpty.style.display = data.results.length ? 'none' : 'block';
    resultsContainer.innerHTML = '';

    data.results.forEach((item) => {
      const card = document.createElement('div');
      card.className = 'card';
      const outputs = Array.isArray(item.outputs) ? item.outputs : [];
      const outputLinks = outputs.map((out, idx) => {
        const url = buildFileUrl(out.fileUrl || out);
        return `<a class="link" href="${url}" target="_blank" rel="noreferrer">输出 ${idx + 1}</a>`;
      }).join('');

      card.innerHTML = `
        <strong>任务 ${item.taskIndex + 1}</strong>
        <small>${item.taskId}</small>
        <small>输出数: ${outputs.length}</small>
        <div class="links">${outputLinks || '<span class="muted">无可下载输出</span>'}</div>
        ${outputs.length ? '<button class="btn ghost mini" data-download="true">全部下载</button>' : ''}
      `;

      const downloadBtn = card.querySelector('[data-download]');
      if (downloadBtn) {
        downloadBtn.addEventListener('click', () => {
          outputs.forEach((out) => {
            const url = buildFileUrl(out.fileUrl || out);
            const a = document.createElement('a');
            a.href = url;
            a.download = '';
            a.click();
          });
        });
      }
      resultsContainer.appendChild(card);
    });

    if (data.status === 'completed' || data.status === 'canceled') {
      clearPolling();
      cancelBatchBtn.disabled = true;
    } else {
      pollTimer = setTimeout(() => pollBatch(jobId), 2000);
    }
  } catch (err) {
    updateStatus(batchStatus, `查询失败: ${err.message}`, true);
    pollTimer = setTimeout(() => pollBatch(jobId), 4000);
  }
}

$('#startBatch').addEventListener('click', async () => {
  clearPolling();
  updateStatus(batchStatus, '启动批处理中...');
  progressBar.style.width = '0%';
  resultsContainer.innerHTML = '';
  resultsEmpty.style.display = 'block';

  const apiKey = apiKeyInput.value.trim();
  const webappId = webappIdInput.value.trim();
  const concurrency = parseInt(concurrencyInput.value || '1', 10);
  const taskCount = parseInt(taskCountInput.value || '1', 10);

  if (!currentNodes.length) {
    updateStatus(batchStatus, '请先加载节点并填写参数', true);
    return;
  }

  const tasks = Array.from({ length: taskCount }, () => ({
    nodeInfoList: JSON.parse(JSON.stringify(currentNodes)),
    files: []
  }));

  nodeUploads.forEach((fileInfo) => {
    tasks.forEach((task) => {
      task.files.push({ ...fileInfo });
    });
  });

  try {
    const res = await request('/api/batch/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        apiKeys: [{ apiKey, concurrency }],
        webappId,
        tasks,
        options: { pollIntervalMs: 3000 }
      })
    });

    if (res.code !== 0) throw new Error(res.msg || '启动失败');

    currentJobId = res.data.jobId;
    cancelBatchBtn.disabled = false;
    updateStatus(batchStatus, `批处理已启动: ${currentJobId}`);
    pollBatch(currentJobId);
  } catch (err) {
    updateStatus(batchStatus, `启动失败: ${err.message}`, true);
  }
});

cancelBatchBtn.addEventListener('click', async () => {
  if (!currentJobId) return;
  try {
    await request(`/api/batch/${currentJobId}/cancel`, { method: 'POST' });
    updateStatus(batchStatus, '取消中...');
  } catch (err) {
    updateStatus(batchStatus, `取消失败: ${err.message}`, true);
  }
});

setTheme(false);
