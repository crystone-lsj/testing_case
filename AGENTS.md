# 移动端 JSON 用例约定

- 日常生成的用例先放在 `candidate_cases/<需求目录>/`，使用 JSON，不新增 JavaScript 页面对象或自定义控件封装。
- 候选目录必须包含 `candidate.json`、每条用例一个 JSON，以及面向人工审核的 `test-plan.md`。Markdown 要为每个 JSON 步骤提供 `步骤 | 操作 | 预期` 表格，不能只写整条用例的摘要。
- 只有用户明确确认审核通过后，才运行候选用例晋级命令，把不含审核元数据的正式用例复制到 `flows/`。
- 每一步写清楚目标、工具参数和预期文本。需要滑动、等待或处理业务弹窗时，把它作为明确步骤写入用例。
- 列表、Tab、网格和横向区域中的目标默认可能不可见。必须写出 `look → scroll/swipe → look → tap` 的查找链路，纵向列表要明确 `direction: down/up`，横向 Tab 要明确 `direction: left/right`。
- 目标可能跨越多个屏幕时重复滑动和观察，直到找到目标或确认区域到底。不能把查找和滑动留给执行时的 Agent 临场补齐。
- 同一条用例保持当前 App 会话。页面未改变、目标不唯一或业务结果无法确认时停止并保留现场。
- 不重复点击已经可能产生业务写入的动作。无法证明写入是否发生时交给接管流程处理。
- 生成候选后先运行 `python3 -m knowledge candidates validate <候选目录>`。
- 晋级后再运行 `python3 -m runner --case-root flows list`，并用 `python3 -m runner validate <case_id>` 检查正式用例结构。
