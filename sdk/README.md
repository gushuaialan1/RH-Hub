# RH-Hub SDK

Lightweight client for the RH-Hub middleware server.

## Usage (Node 18+)
```js
const { RHHUBClient } = require('./src/index');

const client = new RHHUBClient({
  baseUrl: 'http://localhost:8787'
});

(async () => {
  const nodeList = await client.getNodeList('YOUR_API_KEY', 'WEBAPP_ID');
  console.log(nodeList);
})();
```

## API
- `getNodeList(apiKey, webappId)`
- `uploadFile(apiKey, file)`
- `submitTask(apiKey, webappId, nodeInfoList)`
- `queryTaskOutputs(apiKey, taskId)`
- `getAccountInfo(apiKey)`
- `getOfficialAppList({ current, size, sort, search, carefullyChosen })`
- `getAppDetailById(appId)`
- `startBatch({ apiKeys, webappId, tasks, options })`
- `getBatchStatus(jobId)`
- `cancelBatch(jobId)`
- `buildFileUrl(value)`

## Batch payload
```js
const payload = {
  apiKeys: [{ apiKey: 'KEY1', concurrency: 2 }],
  webappId: '12345',
  tasks: [
    {
      nodeInfoList: [{ nodeId: '1', fieldName: 'image', fieldValue: '' }],
      files: [
        {
          nodeId: '1',
          fieldName: 'image',
          filename: 'input.png',
          mimeType: 'image/png',
          contentBase64: '...'
        }
      ]
    }
  ],
  options: { pollIntervalMs: 3000 }
};
```
