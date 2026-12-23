// Orders are executed by the YAML runner. This declaration only keeps the
// historical registry readable for migration checks and rejects legacy runs.
const retired = id => ({
  id,
  title: id === 'open-orders' ? '从我的进入订单列表，识别订单或明确空态' : '切到待付款并区分数据与空态',
  async run() {
    throw new Error(`用例 ${id} 已迁移到 YAML Runner，请使用 python -m runner`);
  },
});

export default {
  id: 'orders',
  title: '订单查询',
  showSingleCases: true,
  cases: [retired('open-orders'), retired('pending-orders')],
};
