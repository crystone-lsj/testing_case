# 学什么移动端测试用例仓库

正式用例放在 `flows/`，每条用例使用 JSON 描述。运行器不会加载旧的 JavaScript 页面对象、套件注册表或设备适配器。

## 用例文件

每个 JSON 至少包含 `id`、`title`、`app`、`steps` 和 `final_expect_text`。

每一步使用官方 Tapwright 工具，例如 `open_app`、`look`、`tap`、`type_text`、`scroll`、`wait`。页面断言写在 `expect_text`，最终断言写在 `final_expect_text`。

## 执行

```bash
python3 -m runner --case-root "学什么测试用例仓库/flows" list
python3 -m runner --case-root "学什么测试用例仓库/flows" start <case_id>
```

通过 Codex 执行单条用例时，调用 `test_orchestrator.run_case`。执行一个需求目录时，调用 `test_orchestrator.run_suite`。当脚本受阻，Codex 会通过官方 Tapwright MCP 接管当前设备，宿主随后重新观察并核验结果。

测试账号保存在测试系统根目录的 `.tapwright-accounts.local.json`，不写入用例文件，也不提交到 Git。
