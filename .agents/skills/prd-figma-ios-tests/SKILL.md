---
name: prd-figma-ios-tests
description: 根据 PRD、源码和自然语言目标生成官方 Tapwright JSON 测试用例。
---

# PRD 到 JSON 测试用例

本技能只生成 `flows/*.json`，不生成 JavaScript 页面对象、Appium 脚本或自定义 Control。

## 输入资料

从用户提供的 PRD、源码目录、截图和自然语言目标中提取：

- 业务目标
- 前置条件
- 页面导航
- 原生或 H5 页面特征
- 业务弹窗处理
- 成功和失败判定
- 最终业务对象

## 输出格式

输出一个声明式 JSON 用例，步骤使用官方 Tapwright 工具：

- `open_app`
- `open_url`
- `look`
- `tap`
- `type_text`
- `wait`
- `wait_for`
- `scroll`
- `swipe`
- `back`

每个有副作用的步骤都应紧跟页面观察或业务断言。需要横向滑动、上拉框选择、业务弹窗处理时，必须把这些动作写成明确步骤，不能假设 Agent 会自动补齐。

## 生成前检查

1. 核对页面名称和业务对象名称。
2. 区分系统弹窗与 App 内业务弹窗。
3. 明确空状态、列表状态和详情状态。
4. 明确需要滑动才能出现的入口。
5. 明确最终要核对的完整文本，可拆成多个稳定片段。
6. 不把账号、密码或密钥写入 JSON。

## 验证

在测试系统根目录执行：

```bash
python3 -m runner --case-root "学什么测试用例仓库/flows" validate <case_id>
python3 -m runner --case-root "学什么测试用例仓库/flows" start <case_id>
```
