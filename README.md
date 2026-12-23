# 学什么 YAML 测试用例仓库

本仓库是 M6 统一 Runner 的业务输入。测试流程、端侧绑定、迁移台账和业务规则都使用 YAML。旧 JavaScript 用例只作为迁移核对资料，不是运行入口。

## 运行前校验

在自动化测试系统根目录执行：

```bash
./.ios-smoke-tools/ft-tw-poc/bin/python -m runner \
  --platform ios --cases 学什么测试用例仓库 --check
```

该命令会校验 5 个套件、34 条用例、迁移台账、端侧绑定、必经节点、权限和原始业务断言。

## 真机运行

统一从项目根目录的 `运行学什么冒烟.command` 启动。它会完成 IPA 构建号校验、WDA 签名安装、测试包安装，然后调用唯一的 Python Runner。

也可以直接运行：

```bash
./.ios-smoke-tools/ft-tw-poc/bin/python -m runner \
  --platform ios --device iPad --build "构建号" \
  --cases 学什么测试用例仓库 --case science-service
```

运行单条用例会自动包含 `ios-startup` 前置。`--interactive` 会在启动步骤前打开菜单，支持输入序号、用例编码或逗号分隔的多个用例，输入 `0` 结束本轮。启动步骤遇到页面定位异常时，会把当前截图、完整启动流程和当前错误交给 Agent 做一次导航恢复，再由脚本重试当前步骤。账号密码仍由脚本保管，不交给 Agent。报告保存在 `reports/ios/<run-id>/`，包含 `events.jsonl`、`report.html` 和 `junit.xml`。

## 用例组织

- `suites.yaml` 定义套件和执行顺序。
- `flows/<suite>/<id>.yaml` 定义单条用例的入口、节点、断言、权限和副作用边界。
- `bindings/ios/navigation.yaml` 定义 iOS 端页面绑定和能力。
- `migration.yaml` 登记 5 个套件、34 条正式用例、批次、来源、数据、验收目标和副作用说明。
- `requirements/` 保存业务规则、覆盖目标和来源资料。
- `exploration/` 保存独立探索任务。探索任务不计入正式回归数量。

新增用例时需要同时更新 `suites.yaml`、对应的 `flows` 文件和 `migration.yaml`，然后重新执行 `--check`。只有通过离线校验并完成业务验收的用例才进入发布范围。

## 设备和隐私约定

测试前保持设备解锁、亮屏、通过 USB 连接并信任当前 Mac。支付跳转由脚本发起，第三方支付 App 由人工返回。报告只保存脱敏后的事件摘要，不保存凭据、聊天内容和未脱敏截图。

## 启动流程归属

Runner 只处理跨应用通用的 iOS 系统权限弹窗，例如“允许”“好”和“确定”。

学什么专属的首次启动隐私协议、年级弹窗、登录入口、密码登录、登录协议、学员选择和回到选课首页，都声明在 `flows/smoke/ios-startup.yaml` 的 `startup` 与 `startup_guards` 中。启动步骤使用适配器提供的通用原语执行，账号密码只从本地账号文件读取，不写入事件、报告或 Agent 上下文。

接入其他 App 时，应在该 App 的测试用例仓库声明自己的 `ios-startup` 启动步骤，不修改全局 Runner 的系统弹窗处理逻辑。
