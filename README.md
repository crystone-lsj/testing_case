# 学什么 iOS 测试用例

运行测试时，在终端输入本目录的路径，再选择回归套件。输入用例编码或序号可运行单条，直接回车按套件顺序运行全部用例。测试后可继续选用例，输入 `0` 后生成汇总报告。

- `cases/` 存放用例。每个文件导出 `id`、`title`、可选的 `account` 和 `run(app)`。
- `suites.mjs` 注册套件。新增用例后，将它加入至少一个套件，终端就会列出该用例。
- `app.mjs` 提供登录、选择学员和操作订单页面等共用步骤。
- `read-screen-text.swift` 用于识别真机截图中的订单空状态文案。

测试账号和密码写在 `cases/test-accounts.local.mjs` 中。新环境可以从 [账号脚本模板](cases/test-accounts.example.mjs) 复制这份文件并填入测试账号。各用例通过 `account` 导入所需账号，也支持直接写 `account: { phone: "测试账号", password: "测试密码" }`。本地账号脚本由 Git 忽略。

每条业务用例先执行 `cases/ios-startup.mjs`，同意 App 隐私政策，允许启动和登录期间出现的系统权限请求，再到「我的」检查登录状态。未登录时使用所选用例配置的测试账号。检查通过后自动运行已选用例，检查失败则跳过该用例并记录原因。

## 从需求生成用例与脚本

在 Codex 打开本仓库，使用 `$prd-figma-ios-tests`，提供 PRD 链接和 Figma 对应 Frame。技能会整理测试要点、生成用例，并为证据和定位已确认的场景接入现有真机套件。也可以提供本地 PRD 和设计截图。流程和用例模板在 [技能目录](.agents/skills/prd-figma-ios-tests/SKILL.md)。

本轮需求的规则、手测步骤、脚本范围和运行前置条件见 [家长端缴费回归](requirements/parent-payment/test-plan.md)。

## 自动补充的恢复步骤

运行器会自动读取 `regressions/recovery/<用例编码>.json`，在页面和等待步骤匹配时执行已验证的操作。只有原本的等待条件和整条用例都通过时，才会追加新的条件步骤。这些文件可以随用例仓库一起同步。密钥由运行器在每台 Mac 上单独读取。
