# 学什么 iOS 测试用例

运行测试时，在终端输入本目录的路径。启动器从 `suites.mjs` 读取套件，并把其中的用例列为可单独运行的选项。

- `cases/` 存放用例。每个文件导出 `id`、`title`、可选的 `account` 和 `run(app)`。
- `suites.mjs` 注册套件。新增用例后，将它加入至少一个套件，终端就会列出该用例。
- `app.mjs` 提供登录、选择学员和操作订单页面等共用步骤。
- `read-screen-text.swift` 用于识别真机截图中的订单空状态文案。

用例用 `account` 指定账号别名。实际账号和密码配置在启动器所在目录的 `.ios-test-accounts.local.json`。
