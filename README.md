# 四六级写译练习室

在本机练习大学英语四六级作文与汉译英。题面用 Markdown，作答用纯文本，同一道题的每轮作答都各自保存。

## 启动

需要 Node.js 22.18 或更高版本。在仓库目录运行：

```sh
npm ci
npm run build
npm start
```

访问 [http://127.0.0.1:18765](http://127.0.0.1:18765/)。开发时可以用 `npm run dev`；运行测试用 `npm test`。

## 文件

保存一次练习后，可从页面打开该轮的目录：

```text
practice/
  AGENTS.md
  review.schema.json
  <题目 ID>/
    000001/
      prompt.md
      answer.txt
      review.json   # 由 Agent 创建
```

Agent 按 [批改约定](spec/AGENTS.md) 只写当前轮次的 `review.json`，使用 [JSON Schema](spec/review.schema.json) 约定的字段。文件写好后，右侧会出现「查看批改」和批注清单，可以按类型筛选。点原文下划线或清单中的批注，说明和改法会出现在对应片段旁边，当前改法要删掉的部分也会在英文原稿中加上删除线。无法定位的批注仍可从右栏查看。

想采纳建议时，点「返回作答」，手动修改后再保存。应用会另存题面和答案，不会覆盖旧轮次。练习室不调用模型；可使用你自己配置的本地 Agent。

默认数据目录为仓库下的 `practice/`，不纳入 Git。可以通过环境变量 `CET_DATA_DIR` 指定其他目录，用 `CET_PORT` 更改端口。服务只在本机回环地址上监听。
