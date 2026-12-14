# 学什么 iOS 测试用例

运行测试时，在终端输入本目录的路径，再选择回归套件。输入用例编码或序号可运行单条，直接回车按套件顺序运行全部用例。测试后可继续选用例，输入 `0` 后生成汇总报告。

- `cases/` 存放用例。每个文件导出 `id`、`title`、可选的 `account` 和 `run(app)`。
- `suites.mjs` 注册套件。新增用例后，将它加入至少一个套件，终端就会列出该用例。
- `app.mjs` 提供登录、选择学员和操作订单页面等共用步骤。
- `read-screen-text.swift` 用于识别真机截图中的订单空状态文案。

测试账号和密码写在 `cases/test-accounts.local.mjs` 中。新环境可以从 [账号脚本模板](cases/test-accounts.example.mjs) 复制这份文件并填入测试账号。各用例通过 `account` 导入所需的本地账号。本地账号脚本由 Git 忽略。

每条业务用例先执行 `cases/ios-startup.mjs`，同意 App 隐私政策，允许启动和登录期间出现的系统权限请求，再到「我的」检查登录状态。未登录时使用所选用例配置的测试账号。检查通过后自动运行已选用例，检查失败则跳过该用例并记录原因。

## 配置专项测试数据

- 家长缴费回归。按需将 `requirements/parent-payment/checkout-fixture.example.json` 复制为同目录的 `checkout-fixture.local.json`，填写要验证的课程、优惠券和支付数据。
- 课后作业回归。按需将 `requirements/after-class-homework/fixture.example.json` 复制为同目录的 `fixture.local.json`，填写课程和练习入口。
- 测试运行器由 `crystone-lsj/automate_test_system` 提供。
