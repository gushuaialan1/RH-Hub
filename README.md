# RH-Hub

RunningHub 中间件 + SDK + 参考前端。目标是把 RunningHub 的调用集中到一个可复用服务，并提供统一的批处理能力。

## 目录结构
- `server/` 中间件服务（Node 18+）
- `sdk/` 轻量客户端 SDK（对接中间件）
- `frontend/` 参考 UI（静态页面）

---

## 中间件 Server

### 依赖
- Node.js 18+

### 安装
```bash
cd RH-Hub/server
npm install
```

### 启动
```bash
npm run dev
```

### 环境变量
- `PORT` (default: 8787)
- `RUNNINGHUB_BASE_URL` (default: https://www.runninghub.cn)
- `RH_HUB_DATA_DIR` (default: `RH-Hub/server/data`)

### API 列表
所有接口均返回 `{ code, msg, data }`，除非特别说明。

**基础**
- `GET /health`
- `GET /api/file?value=...` -> 重定向到 RunningHub 文件 URL

**RunningHub 代理**
- `POST /api/node-list` `{ apiKey, webappId }`
- `POST /api/upload` `multipart/form-data` 字段: `apiKey`, `file`
- `POST /api/submit` `{ apiKey, webappId, nodeInfoList }`
- `POST /api/outputs` `{ apiKey, taskId }`
- `POST /api/account` `{ apiKey }`
- `POST /api/app-list` `{ current, size, sort, search, carefullyChosen }`
- `POST /api/app-detail` `{ appId }`

**批处理（异步 + 可查询 + 可取消）**
- `POST /api/batch/start`
  - body: `{ apiKeys, webappId, tasks, options }`
  - 返回: `{ jobId }`
- `GET /api/batch/:jobId`
- `POST /api/batch/:jobId/cancel`

### 批处理 payload
```json
{
  "apiKeys": [{ "apiKey": "KEY1", "concurrency": 2 }],
  "webappId": "2014967599553056770",
  "tasks": [
    {
      "nodeInfoList": [
        { "nodeId": "4", "fieldName": "预设说话人", "fieldType": "LIST", "fieldValue": "Uncle_Fu" }
      ],
      "files": [
        {
          "nodeId": "1",
          "fieldName": "image",
          "filename": "input.png",
          "mimeType": "image/png",
          "contentBase64": "..."
        }
      ]
    }
  ],
  "options": { "pollIntervalMs": 3000 }
}
```

### 持久化
- 批处理任务会落盘到 `RH-Hub/server/data/batch-jobs.json`，中间件重启后可恢复查询。

---

## SDK

位置: `RH-Hub/sdk`

### 使用示例
```js
const { RHHUBClient } = require('./src/index');

const client = new RHHUBClient({ baseUrl: 'http://localhost:8787' });

const res = await client.getNodeList('API_KEY', 'WEBAPP_ID');
console.log(res);
```

### SDK 能力
- `getNodeList`
- `uploadFile`
- `submitTask`
- `queryTaskOutputs`
- `getAccountInfo`
- `getOfficialAppList`
- `getAppDetailById`
- `startBatch`
- `getBatchStatus`
- `cancelBatch`
- `buildFileUrl`

---

## 参考前端

位置: `RH-Hub/frontend`

### 启动
```bash
cd RH-Hub/frontend
python -m http.server 5173
```

打开浏览器访问：
```
http://localhost:5173
```

### 功能覆盖
- 连接配置 / 健康检查
- 节点列表
- 参数编辑（LIST/STRING/INT/FLOAT/SWITCH/FILE）
- 批处理任务（异步、进度、取消）
- 结果输出链接 / 下载

---

## 常见问题

1) **输出为空或失败**
- 确认 RunningHub 账户余额充足
- 检查 `webappId` 与参数是否正确

2) **中文乱码**
- 确保前端文件用 UTF-8 保存（已处理）

3) **批处理卡住**
- 查看 `/api/batch/:jobId` 的状态

---

## License
MIT
