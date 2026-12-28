---
name: prd-figma-ios-tests
description: 根据 PRD、源码和自然语言目标生成候选 Tapwright JSON 测试套件，支持候选和正式用例分别执行，按用户明确指令审核或晋级。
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

输出 `status: ready` 后，使用返回的 `data.prd` 和 `data.git` 分析需求与源码，生成一个需求目录。

## 编写前参考历史路径

1. 查看 `data.history.common_behaviors` 中多条正式用例共同使用的连续步骤，再按目标查看 `data.history.matches` 中的正式用例和成功探索。需要针对某个入口细查时可执行 `python3 -m knowledge history --query '专属探索' --limit 3`。没有匹配时依据当前需求继续。
2. 核对 App、页面、数据前提、来源和步骤区间。结合独立执行样本数、通过率和最近一次未完成的报告判断是否适用。探索成功与独立回放分开记录，历史结果不能作为新用例的验收依据。
3. 根据当前 PRD 和源码调整入口、条件滚动、加载完成标志和落地页断言。`route` 仅列出具名点击，复用时检查 `steps` 及原 JSON，步骤序号不连续时尤其注意中间动作。重新选择当次课程、账号和控件，禁止照搬坐标或临时编号。
4. 采用历史步骤时在 `test-plan.md` 记录来源、套件、用例 ID、版本摘要、步骤范围和调整原因。保持原候选和探索版本的审核、运行与晋级流程。

## 生成候选目录

目录名使用选定 PRD 标题清理后的名称。每个候选套件必须包含：

- `candidate.json`，`schema_version` 为 `phase5.candidate-suite.v1`，`review.status` 为 `pending`
- 新清单设置 `layout_version=2`。每条用例在 `cases/TC001_用例名.json` 保存，使用正式 Tapwright 用例结构。清单和 JSON 同时写入固定的 `case_number`，保留已有英文 ID 和编号。调整顺序只改清单顺序和审核表。
- 预留同级 `agent_cases/` 给运行器。改稿时保留该目录，不把探索文件写进普通清单。旧目录可通过 `knowledge candidates migrate` 迁移，先加 `--dry-run` 预览。
- 多个独立业务目标可写入 `goals`。每项目标有唯一 `id`，按实际证据选用 `header`、`button`、`expect_text` 或 `group`（分组标题和入口两项）。验证跳转时用 `via` 指明入口，`from_goal` 关联来源页面。同一讲次等场景可用 `same_prefix_as` 对照两项详情标题的前缀。仅允许作为终点的详情目标才设 `can_finish=true`。审核表同步写清条件。
- `test-plan.md`，按顺序介绍每条用例，并为每个 JSON 步骤生成一行 `步骤 | 操作 | 预期` 表格。操作要写清目标控件、页面和业务动作，预期要写出可观察的完整文本或状态。文档还要覆盖目标、前置条件、测试数据、PRD 和源码依据、回归范围、风险与缺口

## 候选套件的独立操作

在测试框架根目录操作。每次修订同步更新清单和逐步审核表，保留人工改动。检查命令不执行测试。

```bash
suite='V6.0.9_多个作业线上提交'
draft="学什么测试用例仓库/candidate_cases/$suite"
python3 -m knowledge candidates validate --input "$draft"
python3 -m runner list --source candidate --suite "$suite"
```

- 用户确认审核通过时，使用已审阅的 `revision`，执行 `python3 -m knowledge candidates review --input "$draft" --status approved --revision "$revision"`。只记录审核，候选继续保留。不能手改状态代替版本审核。
- 用户要求执行时，候选和正式都可直接运行。通过 MCP 的 `list_cases` 核对顺序，单条用 `run_case`，整套用 `run_suite`。显式传入 `source` 和 `suite`，单条还要传入 `case_id`。未审核候选也支持执行。严禁替换来源。报告说明实际来源、版本、结果及报告路径。
- 修改候选后以校验输出的 `review_status` 为准，旧审核和执行结果只对应原版本。正式用例的修复默认输出为候选修订。
- 用户明确要求晋级时才执行以下流程。先预览新增、修改和旧版独有文件，核实用户要求的范围与审核版本。只有明确要求覆盖旧套件时才在最后一条命令加 `--overwrite`。旧版会完整备份，旧版独有文件不会在新套件中运行。

```bash
flows='学什么测试用例仓库/flows'
python3 -m knowledge candidates promote --input "$draft" --flows-dir "$flows" --dry-run
python3 -m knowledge candidates promote --input "$draft" --flows-dir "$flows"
```

## 单独管理探索用例

先用 `python3 -m runner agent list --suite "$suite"` 核对编号和版本。校验使用 `python3 -m runner agent validate --suite "$suite" --case-id "$case_id" --version "$version"`。MCP 使用 `agent_cases`。用户要求回放、审核或晋级时分别选择 `replay`、`approved` 或 `rejected`、`promote`。仅回放操作设备。审核和正式晋级传入用户所审版本的 `revision`，晋级前预览，已有同名用例须明确授权覆盖。接管后业务通过不能替代原版本独立回放通过。详见 README。

从成功接管的原始报告重新整理路径时可使用 `python3 -m runner agent rebuild --run-id "$run_id"`，避免直接覆盖旧探索版本。核对每个列表、Tab 和返回后的入口是否保留原用例中匹配的条件查找链路，确认屏外目标的断言位于滑动步骤之后。原报告只用于提供探索证据，不能代替新版本独立回放。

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

用例默认省略 `look.args.ocr`，由执行器按需识别。保留明确的业务文案、滑动步骤和落地页断言，不把 `o1` 等临时 OCR 引用写入定位参数。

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

用相应来源复核结构。单纯校验不调用 `start`、`run` 或 `suite`。

```bash
python3 -m runner validate "$case_id" --source candidate --suite "$suite"
python3 -m runner validate "$case_id" --source formal --suite "$suite"
```
