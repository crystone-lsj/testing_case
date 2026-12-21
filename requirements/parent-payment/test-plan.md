# 家长端缴费回归 · 人工不付款返回

适用于学什么 iOS 和 iPadOS，账号 `parentPaymentSpecialTest`。保留 2026 年 12 月 16 日补充的 11 项验收口径，结合 12 月 18 日查到的 [PRD V1.0 修订 1500「五、详细需求」](https://aixuexi.feishu.cn/wiki/ANGHwGxWCiGWockVmHrcQ3xknRb#BRq3d5tIUoADmWx5F6rcapNVndc) 和当前 iOS、H5 工作区核对。产品文档修订号未变；报名冲突是当前 H5 实现补充，等待产品确认详细口径。[历史需求与 PAY 编号](previous-test-plan.md) 留作对照。支付成功、实际付款和退费不在本轮执行范围内；第 3 套件使用专属可清理账号，删除范围与第 2 套件不同，详见第 3 节。

**主套件 `parent-payment` 的每条通过用例都必须完成一次外部跳转，由测试人员不付款返回确认订单，并在「我的 → 待付款」查到本次新增的未支付订单。** 不点击渠道 App 内的确认付款或认证按钮。每条运行会产生待支付订单，部分场景还会新增地址。独立套件 `parent-payment-checkout-branches` 复用同一套选课、结算和人工不付款返回规则，用于验证入口分支及结算可选项；仍禁止在渠道 App 内完成付款。

## 执行顺序与入口

启动器选择「家长端缴费回归」，输入序号或用例编码运行单条，回车依次执行全部 6 条。实际渠道由显示的可用项和本地跳转授权共同决定。待付款空态用例默认先执行，使用开跑前无待付款订单的账号。若开跑时已有订单，仅跳过该条，不取消旧订单。

| 序号 | 编码 | 起点及本条检查 | 优先渠道 |
|---|---|---|---|
| 01 | `pending-empty-to-checkout` | 我的 → 待付款空态 → 去选课 → 等待课程卡片加载 | 支付宝 |
| 02 | `cart-from-home` | 选课首页 → 购物车 → 选课单，检查空态或已有课程 | 微信 |
| 03 | `empty-cart-to-checkout` | 我的 → 选课单，检查空态或已有课程 | 支付宝 |
| 04 | `home-course-sample` | 首页从实际显示的学科金刚位或学期卡片中抽一个 → 课程列表 | 微信 |
| 05 | `short-course-list-from-home` | 短期班 → 查看全部 → 短期班课程列表 | 支付宝 |
| 06 | `short-course-detail-from-home` | 短期班 → 首页可见的课程卡片 → 班级详情 | 微信 |

首页抽测只执行一次。优先选首个可见的学科金刚位；没有可用学科时选第一个可见学期标签下的第一张卡片。两类均未展示才记录可选项跳过；点击入口后列表未加载仍记为失败。可用 `entries.home-course-sample.course` 指定目标班级，但不能把抽测视为学科与学期入口均已覆盖。

## 所有入口共用的验收步骤

| 阶段 | 操作与预期 |
|---|---|
| 建立基线 | 记录「我的 → 待付款／待支付」的待支付订单或明确空态，同时记录快照完整性。退出订单页回到主导航，再走目标入口。空态去选课用例直接使用当前页「去选课」。全程保留 App 会话和原有订单。 |
| 选课单入口 | 空态必须经「去选课」进入列表。有课程时直接验证管理和结算。两个入口分别用空和非空数据复跑，核对分支。 |
| 跳过需诊断课程 | 详情页出现「诊断后添加」时点击该按钮，核对诊断弹窗，点击「取消」。确认弹窗消失且仍为同一门课的详情页，**单独点击详情页左上角返回**。重新读取原列表，按顺序选下一门，重复直至可添加。短期班直达详情时返回短期班卡片列表。每门只尝试一次，当前列表全部需要诊断时记录阻塞，不下单。 |
| 加购 | 列表课程点击进入相同班级详情。未指定班级时按页面顺序点击第一门课，不按状态文案预筛。指定班级时先选该班。点击添加选课单，核对已添加和底部购物车角标增加 1，无角标按 0 计。点击详情底部购物车进入选课单。 |
| 管理和结算 | 进入管理，切换目标班级勾选状态，验证变更后退出管理，不删除。仅保留本次目标课段，点「去结算」，在确认支付页（应用标题「确认订单」）核对课程。 |
| 地址和优惠券联合测试 | 在同一笔订单内执行下述地址、优惠方案和优惠券检查，最后再确认支付。每个分支记录实际覆盖情况。 |
| 选择支付渠道 | 先读取 H5 中已加载且可用的渠道。两种均可用时验证切换，仅一种时只选该渠道并注明未覆盖切换。渠道必须在本地配置中启用才能发起跳转。无可用渠道或加载失败时停止并记录原因，零元报名不参与支付跳转。确保服务协议已勾选、课程正确、应付金额为正且按钮可用，在学什么确认订单页点击一次「立即付款」（兼容「立即支付」「确认支付」）。此步发起订单并拉起渠道 App。禁止零元报名、代签合同和重复下单。 |
| 人工返回 | 验证实际选中渠道对应的 App 确实进入前台。测试人员在微信或支付宝内不完成付款，手动返回学什么。脚本仅轮询前台应用，确认回到原订单页，核对课程与最终应付金额。停在渠道、支付成功或直接回首页均不通过。 |
| 待支付 | 确认已回到原确认订单页后，使用 H5 导航栏和原生返回按钮逐页退到主导航，再进入「我的 → 待付款」。每一条「应付款」汇总行计一笔订单，支付按钮不参与计数。先检查首屏，必要时滚动查找；可支付的完整目标订单匹配数量超过下单前完整基线即停止。证据不足时只退回并重新进入列表一次，后续断言复核只读。禁止重启 App 或重新下单。 |

### 待付款空态的导航验证

下单前优先用原生控件核对待付款列表。原生控件缺少空态文案时，用本地 OCR 交叉核对订单页、待付款标签、空态文案和唯一的导航按钮。

`pending-empty-to-checkout` 在确认待付款为空后点击「去选课」，等待课程卡片加载，再执行公共选课、加购、结算、支付返回和新增待付款订单断言。测试账号已有待付款订单时跳过该用例，保留已有订单。其他入口的订单快照步骤读取订单数量后继续原脚本。

### 数据相关分支

- 有地址入口时，新增收货人和和、北京市海淀区、详细地址五道口，手机号从本地配置读取。若该地址已经存在则选用并检查回填，不重复保存。有多个地址时切换到另一地址，核对收货人和详细地址。需要单独验证新增时准备尚无该地址的测试账号。
- 有多种可切换的优惠方案时，切换并核对唯一选中项。优惠券隶属某方案时先切到支持优惠券的方案。没有地址入口或无可切换方案时逐项记录并继续，不跳过整条。
- 有可用券时进入「我的优惠券」，选择一张。有两张以上时再切换，确认最终单选，点击使用并核对抵扣回填。只有一张时仅验选择。没有可用券时记录原因。联合验收至少安排一笔有地址、两个可区分地址、两张可用券的订单。另备无地址入口和无优惠方案的课程测试条件分支。

## 运行配置及结果

- [配置示例](checkout-fixture.example.json) 复制为同目录 `checkout-fixture.local.json`，按渠道启用 `enabled`。默认等待人工返回 180 秒，支持 30～300 秒。外部跳转或返回未确认时终止本轮，避免重复下单和采集渠道画面。测试地址和手机号放在 Git 忽略的本地文件。
- 可在 `entries` 中按用例编码设置 `course`（目标班级）和 `payableCents`（最终应付分值）。春季课、暑期课、秋季课、寒假课均固定打开第一张卡片。确保测试课程可报名、非零元且不与已有待付款订单冲突。指定班级需要诊断时也会换课，结算以实际成功加购的课程为准。
- 对照本地 iOS `GSHomeHotCourseView`、`GSNewSemesterCell`、`GSNewOrderPayStateTableViewCell` 与 H5 `H5ClassDetailView`、`ShoppingCartView`、`OrderConfirmView`、`AddressFormView` 核对了控件结构。已在 iPad 验证抽取「科学思维」后进入课程列表。外部渠道返回、优惠券和新增待付款订单仍需真机联验。按下单前完整快照与下单后已核实的匹配数量比较，同名同价订单不得合并。滚动后无需强制抓包。若基线不完整，只有本次下单的唯一编号与页面目标卡片相符且课程、金额和支付入口通过核验时才能确认。缺失证据记为未确认，不得补下单。
- [套件](../../cases/parent-payment.mjs) · [入口](../../cases/cart-entries.mjs) · [确认订单](../../pages/order-confirmation.mjs) · [地址和优惠](../../pages/checkout-options.mjs) · [待支付](../../pages/pending-payment.mjs) · [离线测试](../../tests/parent-payment.test.mjs)

### 加购被拒后的换课

若点击添加后出现「您已成功报名过该班，无需重复报名」的单按钮提示，核对同一班级及购物车角标后可关闭提示。再次确认班级编号、标题、角标未变且仍显示可添加状态，才允许主动返回课程列表。重新定位候选课程，排除已尝试的班级，禁止对同一班级重复发起加购。其他不明确的提示保留操作反馈失败。换课后仍须验证已添加和角标增加 1，继续全部后续缴费断言。没有合适课程时记录测试数据受阻。

## 3. 家长缴费回归（H5 入口、下单与交互）

本套件 17 条，见[注册和执行脚本](../../cases/checkout-branches.mjs)。首页课程列表入口只测 01–03，购物车、选课单及待付款空态独立测试。美育只用于诊断专项，不做入口遍历。

**公共前提及影响**：用专属可清理学员 `parentPaymentSpecialTest`，iOS 测试构建可访问 WebView。只有 04、13 测试选课单空态，非空时才通过管理核对数量并删除。05 可逐笔取消已有待付款购课订单（最多 30 笔，不取消转班）。17 涉及原收货地址删除。不得用生产账号；执行前保存需恢复的数据。单条用例内只走页面返回。14–17 发起支付，渠道内人工取消，不实际付款。

### 业务重点和执行顺序

P0：A 入口必须进入 H5 列表或明确空态；B 首课身份、报价、一次下单及订单归属；C 非空态用例不清车，其他课程不能被误删或一起结算。P1：D 原生/H5 往返和状态保留。01–13 不读取专项文件；仅 14–17 各自执行时读取配置。缺数据只跳过当前用例，跳过不算通过。

| 序号 | 编码 | 重点 | 数据、操作与验收 |
|---|---|---|---|
|01|`h5-home-icons`|A|首页 GSHomeSubjectView 只点「科学思维」金刚位，不选下方同名卡。核对 H5 标题、课程列表或明确空态并返回。|
|02|`h5-autumn`|A|秋季课选中后点学期首卡，确认进入 H5 列表并返回。|
|03|`h5-short`|A|短期班 → 全部课程（兼容查看全部）→ H5 列表并返回。|
|04|`h5-home-cart`|A/C|首页购物车 → 必要时清空 → 空态去选课 → H5 列表并返回。|
|05|`h5-pending`|A/C|我的待付款 → 必要时取消旧单 → 空态去选课 → H5 列表并返回，不清空选课单。|
|06|`science-mode-return`|D|秋季课科学思维下在线转线下，进首课详情再退回，模式及首课不变。|
|07|`science-service`|D|线下首课客服 → 七鱼 H5 客服（兼容原生客服） → 返回核对原班级编号和名称，不发送消息。|
|08|`science-diagnosis`|D|美育金刚位，优先检查有诊断标记的课程，必要时检查其他已加载课程和另一模式。放弃诊断，弹窗消失且原详情未变。|
|09|`science-diagnosis-service`|D|美育诊断课 → 弹窗内「进入客服」或「在线客服」→ 确认进入客服页 → 返回核对原班且无弹窗。不发送消息。|
|10|`science-navigation`|D|线下面授 → 首个有「导航」的课程详情 → 核对原生驾车、公交、步行控件 → 返回核对原班。不唤起外部地图。|
|11|`science-cart-detail`|C|线下首课入车或复用，点击目标班级的详情，核对全名和班级编号，退回后核对仍在车。不删除。|
|12|`science-replace`|C|记录同卡首课在车，更换为不同名同科目班级。核对上拉框原班和新班，更换后新班在车、原班不在，允许其他班级共存。不删除。|
|13|`h5-my-cart`|A/C|我的订单区选课单 → 必要时清空 → 空态去选课 → H5 列表并返回。|
|14|`science-offline`|B|秋季课 → 科学思维卡片 → 线下面授首课，执行下述支付全链路。|
|15|`science-online`|B|同卡在线网课首课，有有效收货地址，执行支付全链路。|
|16|`science-coupon`|B/D|线下首课结算，有入口时核对原生我的优惠券，返回同单同金额；无入口记录未覆盖选券。两种情况均继续立即支付全链路。|
|17|`science-address`|B/C|同 15，确认订单新增地址、设默认、切换、删除原地址并重进核对，继续立即支付全链路。|

**课程身份**：从首页年级按钮、H5 已选模式与列表简称独立生成目标。例如线下面授 + 一年级 + 秋季S → 【线下】一年级秋季S；在线网课对应【在线】。详情全名是后续核对依据，保留班级编号；返回列表对照原列表标题，选课单和确认订单若把「【线下】一年级S」与「秋季」分开展示，必须同班级块核对两者；不可从其他班级借用学期。不同模式、年级、学期或级别不得混同。

**导航接管**：入口脚本定位失败后，若 Agent 能唯一确认目标，则执行本次导航；看到控件或留在原页不算完成。点击后仅按目标标题和 H5 内容或已选模式复核，不再点击，不提前进入下一步。

**全链路**：已在选课单的目标不重复加购。保留其他课程，只勾选目标课段 → 去结算 → 确认订单 → 立即支付，不能仅凭选课单或确认页判通过。不以卡片名称再次过滤课程，不可改选第二门。独立记录课程名、详情展示价、选课单左下角报价、确认订单名称和应付金额（分）。允许原价、优惠和运费导致差异，不把实测值当独立计价预期。仅勾选目标，分组时仅放行唯一目标组。协议、正金额、支付渠道和订单都核实后只提交一次。人工不付款返回，核对同课同额和可继续支付的新增待付款订单，命中立即停止查找；仅取消能唯一关联的本次订单，核实其消失。无法归属、超时或支付状态不明时保留现场，不重试提交。

### 配置与复原

本地文件 `requirements/parent-payment/checkout-fixture.local.json`，只在 14–17 各自 prepare 读取；缺项只跳该条。下面为脱敏结构，渠道至少启用一项（布尔值，超时 30–300 秒）；`entries.<ID>.payableCents` 可省略，指定时为独立预期正整数分，四个 ID 同格式，禁止另指定课程。17 单独使用 `scienceAddress`，不改第 2 套件的 `testAddress`。

```json
{
  "payment": {"wechat":{"enabled":true,"timeoutSeconds":180}},
  "entries": {"science-offline":{"payableCents":9900}},
  "scienceAddress": {"name":"测试收件人","phone":"13800000000","region":["北京市","北京市","海淀区"],"detail":"五道口"}
}
```

提前确保线上、线下首课可购且价格为正，15/17 初始订单已有有效地址。17 新地址已存在或无原地址则不重复造数，复跑前人工恢复原地址和默认标记。08、09 自动查找美育诊断课，10 查找有校区经纬度的线下课，12 需要同类型不同名班级；没有适用课程则跳过，不要求 JSON 配置。

### 建议手动回归（未执行）

1. 01–05、13：核对金刚位与同名学期卡、空态及返回栈，确认只有两个选课单空态用例清车。
2. 06–12：检查客服、诊断、地图返回原班；混有其他课程或同名跨学期课程时，核实详情和更换均不误操作。
3. 14–17：混合已选课程、目标已在车、跨学期同名、按钮金额和协议、渠道内取消返回、同价旧单保护；确认其他课程仍保留。优惠券和地址操作后必须继续立即支付。只留脱敏证据。

源码：iOS `1467b91d0c7f` 的 `GSHomeSubjectView.m:149–196`、`GSMapViewController.m:111–128`、`GSMapNativeView.m:32–64`、`GSNewSemesterCell.m:125–140`、`AppDelegate+GSQiYu.m:119`、`GSNewOrderPayStateTableViewCell.m:89`、`GSCourseOrderViewController.m:235–266,790–810`；H5 `a0a591ee224d` 的 `ClassListHome.vue:55–105`、`ClassDetailContent.vue:613–626`、`H5ClassDetailView.vue:803,1122–1190,1492–1497`、`class-detail-runtime.ts`、`bx-app-h5/src/views/service/qiyuService/index.vue`、`ClassReplaceSheet.vue`、`ShoppingCartView.vue:89–207`、`AddressFormView.vue:242`、`AddressListView.vue:190–267`。当前构建的动态文案、真机控件层级及返回仍需验证。

## 12 月 18 日历史源码、设计与验证记录（旧专项已撤下，不代表当前注册）

- iOS `1467b91d0c7f`，H5 `a0a591ee224d`。下表为两端工程根下的相对路径，括号内为工作区文件 SHA-256 前 16 位；这些文件无未提交变更。尚未确认目标 IPA 和线上 H5 与这些提交一一对应。
- 本轮通过 MCP 复核了 [分组 `119:15450`](https://www.figma.com/design/ouYcjmOmFlcU9lhUIRnO8G/?node-id=119-15450)（指纹 `8d2376714dac0f2c`）、[确认订单 `14:6113`](https://www.figma.com/design/ouYcjmOmFlcU9lhUIRnO8G/?node-id=14-6113)（`2b317356ec1ab315`）及 [支付成功 `14:6387`](https://www.figma.com/design/ouYcjmOmFlcU9lhUIRnO8G/?node-id=14-6387)（`65176fdab9b76c22`）。分组断言使用 H5 DOM，Figma 节点名不作为定位。

| 用例 | iOS 文件、行号及符号 | H5 文件、行号及符号 | 核对及脚本位置 |
|---|---|---|---|
| 入口与待付款空态 | `GSLearnwhat/GSLearnwhat/Modules/BusinessModule/NewHome/View/GSNewHomeNavView.m:237 shopCartBtn` (`3b8c90a791a5da98`)；`GSLearnwhat/GSLearnwhat/Modules/BusinessModule/CourseOrder/ViewController/GSCourseOrderViewController.m:172,572 GSCourseOrdersApi/showNodataView` (`66bc4160a795723b`) | `apps/multi-h5/src/pages/parent/views/shopping-cart/ShoppingCartView.vue:637 goSelectCourse` (`2ed229f5b94c1e84`) | iOS 区分待付款空态，H5 负责选课单空态路由。`pages/pending-payment.mjs` 和 `cases/parent-payment.mjs` |
| PAY-01/05/06/07、跨学期班级 | 核对 `GSNewHomeNavView.m` 入口；分组与勾选实际在 H5，iOS 没有对应分组组件 | `apps/multi-h5/src/pages/parent/model/shopping-cart/cart.ts:264,300 getDefaultSelectedKeys/createCheckoutGroups` (`5d2f1991cb24ca7f`)；`apps/multi-h5/src/pages/parent/components/shopping-cart/ShoppingCartSubjectCard.vue:53,214,251` (`e2671c6aa2abf79e`)；同目录 `ShoppingCartCheckoutSplitPopup.vue:12,20,55` (`16b93cdc85c02391`) | 分组、恢复原选中状态及学期判断见 `pages/split-checkout.mjs`、`pages/order-confirmation.mjs` |
| PAY-34/35 | `GSLearnwhat/GSLearnwhat/HybridModule/Bridge/GSRootBridgeWebVC.m` (`06610c80d3d19ab6`)；本轮只验证 H5 的提示，不走原生转班/添加学员 | `apps/multi-h5/src/pages/parent/views/shopping-cart/ShoppingCartView.vue:792–834` (`2ed229f5b94c1e84`)；`apps/multi-h5/src/pages/parent/components/CheckoutEnrollmentDialog.vue:8–15,27` (`fd22f166fd137d6f`)；`apps/multi-h5/src/pages/parent/views/order/OrderConfirmView.vue:1085–1097,1137–1150` (`84d751d63fa5ab86`) | 分支读取及拦截见 `pages/course-selection.mjs`；晚到的弹窗在支付前再次检查 |
| PAY-19/20/25/32/33 | `GSLearnwhat/GSLearnwhat/HybridModule/Bridge/GSRootBridgeWebVC.m:921,1021 openOrderCoupon/acknowledgeOrderPayment` (`06610c80d3d19ab6`)；`GSLearnwhat/GSLearnwhat/Modules/BusinessModule/CourseOrder/Coordinator/GSOrderPaymentCoordinator.m:89,284 openCouponWithParams/acknowledgeOrderPaymentWithParams` (`459433c02506aed1`) | `apps/multi-h5/src/pages/parent/views/order/OrderConfirmView.vue:1343,1433,1459,1882,1957` (`84d751d63fa5ab86`)；`apps/multi-h5/src/pages/parent/address/views/AddressFormView.vue:79,242` (`dc3486010d813c3b`)；同目录 `AddressListView.vue:22–66` (`a4f4c8e37192d8bd`) | 原生券回传、H5 地址回填、金额和协议复核见 `pages/checkout-options.mjs`、`pages/order-confirmation.mjs` |
| 新增待付款订单 | `GSLearnwhat/GSLearnwhat/Modules/BusinessModule/CourseOrder/ViewController/GSCourseOrderViewController.m:172–197 TotalPageCount` (`66bc4160a795723b`)；`GSLearnwhat/GSLearnwhat/Modules/BusinessModule/CourseOrder/View/CourseOrderManager/NewOrderCell/GSNewOrderPayStateTableViewCell.m:118,246` (`08d3c10d4d8b6ef7`) | `apps/multi-h5/src/pages/parent/views/order/OrderConfirmView.vue:989,1996 payButtonLabel/handlePaymentResult` (`84d751d63fa5ab86`) | H5 返回确认订单后，用原生同一订单卡核对完整课程和金额。`pages/order-evidence.mjs`、`pages/pending-payment.mjs`、`verification/parent-payment.mjs` |

### 本次补充的定位依据与执行记录

- 结算专项 01：`GSLearnwhat/GSLearnwhat/Modules/BusinessModule/NewHome/View/GSNewSemesterCell.m:123–141`（`f7c4dfaaa474d8dc`）设置“最早…开课”卡片标识；`pages/course-selection.mjs` 核对学期选中与 H5 列表。02–03：`ShoppingCartSubjectCard.vue:50–54,120–127` 提供班级块和勾选状态；`ShoppingCartView.vue:709–734` 判断分组，`OrderConfirmView.vue:44–46,510–522` 为地址和协议入口。原生协议页标题需真机确认。

- H5 以下路径以 `apps/multi-h5/src/pages/parent/` 为起点。`components/course-card/CourseLessonTitle.vue:1–44`（`7ffca4b54da4e863`）及 `components/order/OrderCourseCard.vue:34–58`（`1691357a1f2cdec7`）用于跨页对照学期、上下段及讲次；`model/enrollment-check.ts:10–21,66–81`（`e3a4893a124eec12`）用于区分两类冲突及动作。`views/shopping-cart/ShoppingCartView.vue:396–420,587–612,709–734` 核对联动及分组；`views/order/OrderConfirmView.vue:179,320,468,1343,1556,1882` 核对不同合计布局、券、协议及未勾选校验。`address/views/AddressListView.vue:198–211` 编辑走路由替换，`AddressFormView.vue:29–46,78–83` 核对必填项和禁用状态。
- iOS 以 `GSLearnwhat/GSLearnwhat/Modules/BusinessModule/` 为起点。`Coupon/View/GSCouponTableViewCell.m:82–90,174–178,293–308`（`cb019cf7fcd5ed2e`）提供券名、选中状态和互斥逻辑，`Coupon/Controller/GSCouponViewController.m:70,173–182`（`4e744d6e68a0e277`）确认原生标题和回传；`CourseOrder/Coordinator/GSOrderPaymentCoordinator.m:89–115` 负责选择与取消回调。协议详情的标题和原生返回按钮仍需核实目标设备无障碍树。
- 2026-12-18：主套件 6 条，独立专项从 4 条增至 16 条。新专项均为源码核对、待真机校验；不把本地模拟打印的支付提示当作真实渠道跳转。本轮未执行真机、下单或付款。离线检查结果见 [回归差异与缺口](coverage-review.md)；目标 IPA、设备、用例结果与报告路径待联验后填写。

### 需要可控环境的补充场景（不挂入默认下单流程）

| 用例 ID | 场景与优先级 | 来源 | 前置条件 | 操作 | 可观察的预期结果 | 自动化进度 |
|---|---|---|---|---|---|---|
| PAY-36 | P0 · 未同意协议 | `OrderConfirmView.vue:1882` | 仅测试环境，服务端禁止实际下单，已具备完整学员资料和正报价 | 取消协议勾选，尝试提交一次；查看请求记录 | 出现请先同意协议提示，无创建订单请求和渠道跳转；重新勾选后正常态恢复 | 手测，和只切换勾选的 `order-agreement` 分开 |
| PAY-37 | P0 · 提交超时与防重 | 运行器 `once`、PAY-33 | 隔离测试环境可模拟提交响应丢失 | 提交一次后延迟或丢弃响应，观察脚本及订单记录；不再次提交 | 报告结果不确定，脚本不重试、不调用渠道内控件。后端最多一笔订单。 | 离线验证脚本停止；服务端需联验 |
| PAY-38 | P0 · 异步回调串单 | H5 `handleCouponResult`、`handlePaymentResult` | 具有延时或乱序回放能力的测试环境 | 切换学员或订单后送达旧选券、支付结果，再送当前结果两次 | 旧结果不改变当前报价、支付状态；重复结果不造成重复落单或重复成功跳转 | 待测试环境 |
| PAY-39 | P1 · 同名地址与运费变化 | `openAddress` 与地址返回重算 | 两地址收件人及门牌相同、地区和运费不同，已知各自应付 | 切换地址后核对区县、联系电话及报价；再取消一次编辑 | 当前地址及应付同步更新，旧响应不覆盖新地址，取消不写入 | 取消已接入，动态运费待真机 |
| PAY-40 | P1 · 设备与滚动 | Figma 支付APP | 小屏 iPhone、iPad，准备多组长列表和两张以上优惠券 | 查看首尾卡片、滚到底部选择非首组，按构建支持的方向返回原页 | 末组可操作，勾选、班级、金额不串组；可见区域外的已选券不误算成单选 | 真机手测 |
| PAY-41 | P1 · 支付漏斗与失败路径 | PRD 九 | 可查询脱敏的测试事件和唯一订单关联标记 | 分别走普通结算、分步结算、关闭弹窗、外部取消路径 | 两条漏斗的路径顺序匹配；关闭弹窗不产生组内结算事件，支付取消不产生成功事件。成功口径和完成率公式另行确认 | 待事件映射与测试数据 |

旧版 `node --test tests/*.test.mjs` 通过 58 条（含无配置、自动查找、候选不足和固定数据校验）。离线验证仅代表断言和模拟脚本路径，不代表真机或支付结果。
