# 移动端 JSON 用例约定

- 编写或修订前先看 `knowledge prepare` 返回的 `data.history`。按当前 PRD、源码和测试数据核对公共行为与成功探索，保留必要的查找、滑动、加载等待及落地页断言。采用历史片段时在审核表注明来源、版本、步骤范围和本次调整。无匹配时正常编写。历史通过记录不能代替本次验证。
- 日常生成的用例先放在 `candidate_cases/<需求目录>/cases/`，使用 JSON，不新增 JavaScript 页面对象或自定义控件封装。
- 候选目录必须包含 `candidate.json`、每条用例一个 JSON，以及面向人工审核的 `test-plan.md`。Markdown 要为每个 JSON 步骤提供 `步骤 | 操作 | 预期` 表格，不能只写整条用例的摘要。
- 清单和逐步审核表放在需求根目录。新清单使用 `layout_version=2`，清单和 JSON 中的 `case_number` 保持一致。用 `cases/TC001_用例名.json` 命名，排序或改稿时保留原 ID 和编号。
- 保留同级 `agent_cases/` 的探索版本和版本号文件，不收录进清单。用 `runner agent list` 和 `runner agent validate` 单独核对。回放、审核、晋级分别遵循用户明确指令。只有独立回放通过且审核通过的同一版本才可单条晋级。
- 审核、执行和晋级各自独立。用户只说审核通过时，用 `candidates review` 记录已确认的版本，保留候选。只有用户明确要求晋级才写入 `flows/`，明确要求覆盖时才加 `--overwrite`。
- 用例默认省略 `look.args.ocr`，由执行器按需识别。保留明确的业务文案、滑动步骤和落地页断言，不把 `o1` 等临时 OCR 引用写入定位参数。
- 每一步写清楚目标、工具参数和预期文本。需要滑动、等待或处理业务弹窗时，把它作为明确步骤写入用例。
- 列表、Tab、网格和横向区域中的目标默认可能不可见。必须写出 `look → scroll/swipe → look → tap` 的查找链路，纵向列表要明确 `direction: down/up`，横向 Tab 要明确 `direction: left/right`。
- 目标可能跨越多个屏幕时重复滑动和观察，直到找到目标或确认区域到底。不能把查找和滑动留给执行时的 Agent 临场补齐。
- 同一条用例保持当前 App 会话。页面未改变、目标不唯一或业务结果无法确认时停止并保留现场。
- 不重复点击已经可能产生业务写入的动作。无法证明写入是否发生时交给接管流程处理。
- 在测试框架根目录运行 `python3 -m knowledge candidates validate --input "学什么测试用例仓库/candidate_cases/<需求目录>"`。改稿后再次校验，保留旧审核记录，使用返回的 `review_status` 判断当前版本是否已审核。
- 用户要求执行时，按来源选择 `candidate` 或 `formal`，同时传入套件目录名与用例 ID。候选未审核也可执行。不得因候选找不到而执行同名正式用例。整套按列举顺序执行。
- 只要求生成、审核、校验或晋级时不启动真机。晋级前用 `promote --dry-run` 查看差异，晋级后用 `runner list` 和 `runner validate` 核对正式来源。操作示例见 README.md。
