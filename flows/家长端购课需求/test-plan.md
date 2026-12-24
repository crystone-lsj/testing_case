# 家长端购课需求测试套件

本目录包含已审核进入正式 `flows` 的三条 JSON 用例，Runner 会按文件名前缀顺序执行。

## 用例一：秋季课科学思维首课加入选课单并核对

文件：`01-course-cart-add.json`

从首页进入秋季课科学思维课程列表，打开第一门课程，点击「添加选课单」，再进入选课单，核对课程已加入且选课单金额区域可见。

## 用例二：空选课单筛选线下面授并添加六年级寒假 A+ 课程

文件：`02-my-cart-empty-offline-course-add.json`

从「我的」进入空选课单，点击「去选课」，在课程列表中通过「模式」筛选到「线下面授」，打开第一门「【线下】六年级寒假 A+」课程，加入选课单并回到选课单核对课程名称和「寒假」标签。

## 用例三：第三阶段接管验证

文件：`03-phase3-handoff-smoke.json`

这是编排器和 Agent 接管链路的冒烟验证。它故意使用不存在的文本触发接管，用于确认宿主暂停、Agent 接管和结果回传流程。它不代表家长购课业务覆盖，执行套件时应单独查看其结果。

## 执行顺序

1. `01-course-cart-add.json`
2. `02-my-cart-empty-offline-course-add.json`
3. `03-phase3-handoff-smoke.json`

默认某条用例失败后继续执行其余用例。整套汇总报告写入 `reports/orchestrator/suite_*/suite.json`。
