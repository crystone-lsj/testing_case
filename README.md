# 学什么移动端测试用例仓库

正式用例放在 `flows/`，每条用例使用 JSON 描述。运行器不会加载旧的 JavaScript 页面对象、套件注册表或设备适配器。

## 用例文件

每个 JSON 至少包含 `id`、`title`、`app`、`steps` 和 `final_expect_text`。

每一步使用官方 Tapwright 工具，例如 `open_app`、`look`、`tap`、`type_text`、`scroll`、`wait`。页面断言写在 `expect_text`，最终断言写在 `final_expect_text`。

## 查找可复用的历史路径

在框架根目录执行 `python3 -m knowledge history --query '专属探索' --limit 3` 可离线查看相关步骤、原文件、版本和历史表现。编写用例时 `python3 -m knowledge prepare` 自动提供 `data.history`，接管时查看 `handoff.json` 的 `history`。每次查询会重新读取本机的用例和报告。

公共行为来自多条正式用例。成功探索需要同版本报告支持，普通候选不参与推荐。正式用例没有可核验记录时会标注尚未验证。历史片段供编写及接管时选择，查询不会触发执行、审核或晋级。

## 分别执行候选与正式用例

在自动化测试框架根目录运行。旧命令默认读取正式目录。候选可反复编辑和执行，无需先审核或晋级。执行前先查看顺序并校验用例。

```bash
suite='V6.0.9_多个作业线上提交'
case_id='parent-homework-entry-required-optional'
python3 -m runner list --source candidate --suite "$suite"
python3 -m runner validate "$case_id" --source candidate --suite "$suite"
```

下列命令会操作真机。按需要选择其中一条。

```bash
python3 -m runner run "$case_id" --source candidate --suite "$suite"
python3 -m runner suite "$suite" --source candidate
python3 -m runner run "$case_id" --source formal --suite "$suite"
python3 -m runner suite "$suite" --source formal
```

`run` 和 `suite` 支持自动接管，原有 `start` 仍可执行单条标准脚本。MCP 的 `list_cases`、`validate_case`、`start_run`、`run_case` 和 `run_suite` 使用相同的 `source` 和 `suite`。同一来源有重复 ID 时必须指定套件。安装更新后需重新加载常驻 MCP 服务才能看到新参数。

候选按 `candidate.json` 清单顺序运行。晋级后的正式套件使用 `.suite-order`，无顺序文件的旧套件按文件名排序。执行中改稿只影响下次运行。单条报告 `reports/orchestrator/run_*/run.json` 记录来源、套件、用例与套件的版本摘要，同目录的 `case.snapshot.json` 保留脱敏用例。整套报告 `reports/orchestrator/suite_*/suite.json` 记录计划顺序、实际结果和各条报告路径。

## 审核与晋级

先校验候选，查看 `revision` 和当前有效的 `review_status`。

```bash
draft='学什么测试用例仓库/candidate_cases/V6.0.9_多个作业线上提交'
flows='学什么测试用例仓库/flows'
python3 -m knowledge candidates validate --input "$draft"
```

用户确认已审核后，将实际审阅的版本摘要填入下方变量。审核只更新候选清单。用例、顺序、需求信息或审核表变化后，旧审核记录仍保留，新内容按待审核处理。历史套件只有 `approved` 且缺少版本摘要时仍可运行，晋级前需核对版本并记录审核。

```bash
revision='替换为已审阅的 revision'
python3 -m knowledge candidates review --input "$draft" --status approved --revision "$revision"
```

仅在用户明确要求晋级时，先查看差异再发布。发布后保留候选。测试结果不触发发布，路径回放的晋升也不会发布用例。

```bash
python3 -m knowledge candidates promote --input "$draft" --flows-dir "$flows" --dry-run
python3 -m knowledge candidates promote --input "$draft" --flows-dir "$flows"
```

已有同名正式套件时默认拒绝覆盖。用户明确要求整套覆盖后才追加 `--overwrite`。旧套件完整移至用例仓库的 `.case-backups/<标识>/<需求目录>/`，位置见输出的 `backup`。预览中的 `old_only` 文件仅留在备份中。新目录只包含清单列出的正式用例、审核表和顺序文件，写入失败时恢复原目录。

测试账号保存在测试系统根目录的 `.tapwright-accounts.local.json`，不写入用例文件，也不提交到 Git。

## 管理 Agent 探索版本

每个需求根目录存放 `candidate.json` 和 `test-plan.md`。新清单设置 `layout_version` 为 2，清单条目与 JSON 共用稳定的英文 `id` 和固定 `case_number`。调整顺序不改编号。普通用例写在 `cases/TC001_用例名.json`。旧目录仍可读取，迁移前用 `python3 -m knowledge candidates migrate --input "$draft" --dry-run` 查看文件对应关系，确认迁移范围后去掉 `--dry-run`。迁移会改变候选摘要。

接管成功并通过宿主核验后，框架将脚本已成功的部分与有观察依据的实际路径合并，保存到同一需求的 `agent_cases/TC001_用例名/TC001_用例名_agent_001.json`，并生成同名 Markdown。探索版本不进入普通清单，不随套件运行、审核或晋级。临时定位无法唯一还原、输入已脱敏、动作结果不明等情况下，查看运行报告的 `agent_case.reason`。坐标步骤仅在记录的屏幕尺寸下执行。

探索版本会按点击目标匹配原脚本的条件查找步骤。即使接管时入口已经可见，回放仍先观察当前页面，缺少目标时再按原方向和次数限制查找。Agent 已经执行的同一次滑动不会重复补入。无法唯一关联目标和方向时，生成器保留实际路径，不猜测滑动方向。奖励数值随页面变化时，使用原用例中可唯一定位的入口名称，运行时核对当前按钮。

修订生成规则后，可用 `python3 -m runner agent rebuild --run-id "$run_id"` 从成功接管的原始报告重新整理。路径相同会复用已有版本，路径变化会按五版本保留规则另存，需独立回放和审核。重建不会调用设备，原始轨迹仍保存在报告中。

相同路径合并成功次数。每条用例最多保留五版，`pin` 保护指定版本，`unpin` 解除保护。优先替换未通过回放且最久未成功的未保护版本。移出的 JSON 保存在本次报告的 `evicted-agent-case.json`。全部受保护时新路径暂存为 `pending-agent-case.json`。解除保护后可用 `python3 -m runner agent import-run --run-id "$run_id"` 从原报告重新整理。不要手改 `.last-version`。

以下只读命令在测试框架根目录执行。常驻 MCP 重新加载后也可用 `test_orchestrator.agent_cases`，操作名与 CLI 一致。

```bash
suite='V6.0.9_多个作业线上提交'
case_id='parent-homework-entry-required-optional'
version=1
python3 -m runner agent list --suite "$suite"
python3 -m runner agent validate --suite "$suite" --case-id "$case_id" --version "$version"
python3 -m runner agent promote --suite "$suite" --case-id "$case_id" --version "$version" --dry-run
```

按用户明确指令逐项操作。下表中每个操作都使用 `python3 -m runner agent <操作> --suite "$suite" --case-id "$case_id" --version "$version"`。需要摘要时再传 `--revision "$revision"`，值取自用户实际审核版本的 `list` 输出。

| 操作 | 条件和结果 |
| --- | --- |
| `replay` | 仅此操作会使用设备。报告中的 `independent_replay` 表示独立回放结果。发生接管后即使业务完成，原版本仍未独立通过。 |
| `approved` 或 `rejected` | 需摘要和用户审核结论。记录后仍在探索目录。修改用例内容会使原审核及独立回放失效。 |
| `promote` | 先用 `--dry-run` 预览。实际晋级需摘要、对应版本的独立通过报告和人工批准。已有正式用例时须获明确覆盖授权并加 `--overwrite`。备份原套件，仅替换指定用例，其他用例与顺序保留。 |

试点 TC001 在 `goals` 中分别描述分组入口和点击后应出现的标题、按钮或正文。运行报告的 `goal_results` 给出各目标结果和本次证据文件。相同观察可支持多个目标，入口跳转需要来源页面、实际点击和详情页证据。证据不足时返回 `UNKNOWN`。探索通过、独立回放通过和人工审核分别记录。
