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
      review.语法专项.json   # 可选的另一份批改
```

Agent 按 [批改约定](spec/AGENTS.md) 把报告写在当前轮次目录，使用同一套 [JSON Schema](spec/review.schema.json)。要保留多份批改，可以另建 `review.<名称>.json`，界面用中间的名称显示，已有的 `review.json` 显示为「默认批改」。旧练习目录如果还在使用初版 `AGENTS.md`，可把仓库批改约定开头的命名规则补进去。

从右侧「批改报告」列表选择一份，才会显示该报告的批注类型和清单。点原文下划线或清单中的批注，说明和改法会出现在对应片段旁边，当前改法要删掉的部分也会在英文原稿中加上删除线。无法定位的批注仍可从右栏查看。

想采纳建议时，点「返回作答」，手动修改后再保存。应用会另存题面和答案，不会覆盖旧轮次。练习室不调用模型；可使用你自己配置的本地 Agent。

默认数据目录为仓库下的 `practice/`，不纳入 Git。可以通过环境变量 `CET_DATA_DIR` 指定其他目录，用 `CET_PORT` 更改端口。服务只在本机回环地址上监听。
