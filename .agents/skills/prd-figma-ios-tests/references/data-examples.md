# 数据依赖判断示例：家长缴费

示例说明判断方法，不是每个需求都要生成的场景。使用前复查当前项目的读取器、脚本和产品要求。以下字段均为示例，不授权实际执行。

## 可选目标与公共前提分开

`cart-from-home` 的通用目标是验证从首页购物车进入选课单并完成未付款返回核对，不是指定班级的精确报价。检查 `cases/cart-entries.mjs`、`pages/course-selection.mjs` 和 `requirements/parent-payment/checkout-fixture.mjs`：

- 公共前提：专用账号和已授权的测试渠道。省略目标班级不等于可以删除整个缴费配置文件。
- `requirements/parent-payment/checkout-fixture.local.json` 中省略 `entries.cart-from-home.course`，例如使用 `{"entries":{}}`。已有可用课程时使用选课单；为空时按用例入口找符合条件的课程。无可用课程时不能宣称完成支付返回验证。仅当源码确实支持时才标注为自动查找。
- 如需指定对象，合并片段 `{"entries":{"cart-from-home":{"course":"示例班级 A","payableCents":92400}}}`。其中金额为整数分，92400 表示 924 元。若验收目标是验证指定班级的固定报价，必须另有可信报价来源，不能拿页面上的实际金额当作正确答案。

## 必配专项示例

`order-agreement` 要核对指定协议及金额。按照当前 `validateCheckoutBranch` 规则，下列片段合并到 `requirements/parent-payment/checkout-fixture.local.json` 的 `readOnly` 分支。它不用于启用支付。

```json
{
  "readOnly": {
    "order-agreement": {
      "course": "协议测试课",
      "agreementTitle": "培训服务协议",
      "payableCents": 10000
    }
  }
}
```

`course` 和 `agreementTitle` 为非空字符串，`payableCents` 为正整数分。替换为测试环境确认的班级、协议标题和独立报价。预置该账号选课单只勾选目标课程。进入确认订单页，打开协议核对标题、返回并核对勾选状态和金额，结束后按原状态恢复选课单。缺少目标协议或可信金额时，可另测通用页面导航，不能判定专项通过。

## 无本地字段但需要后台状态

如果需求指定验证某账号首次使用时才出现的引导，脚本又无法安全构造该状态，应列为「必须预置」。示例：在测试环境准备未触发过引导的专用账号，确认首次访问标记未消耗，单独执行并记录引导展示和关闭后的状态。若无可复用的重置能力，标明下次需新账号。不要编造本地 `firstVisit` 字段。此类一次性状态优先隔离执行，而非排在已消耗该状态的主流程之后。
