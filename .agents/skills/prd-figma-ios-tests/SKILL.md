---
name: prd-figma-ios-tests
description: 根据 PRD、源码和自然语言目标生成候选 Tapwright JSON 测试套件，并在人工审核后晋级正式用例。
---

# PRD 到 JSON 测试用例

本技能生成 `candidate_cases/<需求目录>/` 下的候选测试套件，不直接写入 `flows/`，也不生成 JavaScript 页面对象、Appium 脚本或自定义 Control。

## 日常简短输入

用户通常只会提供 PRD 名称、Git 仓库和开发分支，例如：

```text
根据 PRD《课程详情页购课交互优化》，读取仓库
/path/to/GSLearnwhat 的 feature_plus_toB 分支，对比 master，生成候选测试用例。
```

不要要求用户补充一长段固定格式的说明。先在包含 `knowledge` 模块的项目根目录执行：

```bash
python3 -m knowledge prepare \
  --prd-title '课程详情页购课交互优化' \
  --repo '/path/to/GSLearnwhat' \
  --base master \
  --head feature_plus_toB \
  --output /tmp/analysis-context.json \
  --pretty
```

这个入口优先查找飞书 `产研知识库/业务产品部/产品文档/400_高思运营/324_家长端`，
没有标题完全匹配时扩大到整个 `产研知识库`。如果输出 `status: needs_confirmation`，
在 Codex 对话中展示 `prd_candidates` 的标题、路径、更新时间和 URL，让用户选择序号。
确认后使用相同参数追加 `--prd-index <序号>`，再继续读取 Git。确认前不要自行选择文档。

输出 `status: ready` 后，使用返回的 `data` 作为唯一的 PRD 和源码分析资料，生成一个需求目录。
目录名使用选定 PRD 标题清理后的名称。每个候选套件必须包含：

- `candidate.json`，`schema_version` 为 `phase5.candidate-suite.v1`，`review.status` 为 `pending`
- 每条用例一个 JSON 文件，使用正式 Tapwright 用例结构
- `test-plan.md`，按顺序介绍每条用例，并为每个 JSON 步骤生成一行 `步骤 | 操作 | 预期` 表格。操作要写清目标控件、页面和业务动作，预期要写出可观察的完整文本或状态。文档还要覆盖目标、前置条件、测试数据、PRD 和源码依据、回归范围、风险与缺口

生成后运行：

```bash
python3 -m knowledge candidates plan \
  --input 'candidate_cases/<需求目录>' \
  --overwrite

python3 -m knowledge candidates validate 'candidate_cases/<需求目录>'
```

验证通过后等待人工审核。只有用户明确说审核通过，才把 `review.status` 改为 `approved`，
然后运行：

```bash
python3 -m knowledge candidates promote \
  --input 'candidate_cases/<需求目录>' \
  --flows-dir flows
```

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

每个有副作用的步骤都应紧跟页面观察或业务断言。列表、Tab、网格和横向入口中的目标默认可能不在当前视口，必须把查找过程写成明确步骤，不能假设 Agent 会自动补齐：

1. 先用 `look` 观察当前可见区域。
2. 目标不可见时使用 `scroll` 或 `swipe`。纵向列表查找下方内容使用 `{"direction": "down"}`，查找上方内容使用 `{"direction": "up"}`。横向 Tab 使用 `left` 或 `right`。
3. 滑动后再次使用 `look`，确认目标文案或入口已经出现。
4. 只有确认目标出现后才能 `tap`。

目标可能跨越多个屏幕时重复滑动和观察，直到找到目标或确认列表到底。不要把滑动、找入口和区域判断留给执行时的 Agent 临场处理。

## 生成前检查

1. 核对页面名称和业务对象名称。
2. 区分系统弹窗与 App 内业务弹窗。
3. 明确空状态、列表状态和详情状态。
4. 明确需要滑动才能出现的入口。
5. 对列表、Tab、网格和横向区域设计 `look → scroll/swipe → look → tap` 的查找链路。
6. 明确最终要核对的完整文本，可拆成多个稳定片段。
7. 不把账号、密码或密钥写入 JSON。

## 验证

在测试系统根目录执行：

```bash
python3 -m runner --case-root "学什么测试用例仓库/flows" validate <case_id>
python3 -m runner --case-root "学什么测试用例仓库/flows" start <case_id>
```
