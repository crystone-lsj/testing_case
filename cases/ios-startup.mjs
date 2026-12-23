import { ordersTest } from './test-accounts.mjs';

export default {
  id: 'ios-startup',
  account: ordersTest,
  title: 'iOS 启动、系统授权和页面稳定性',
  async run(app, { initialTree } = {}) {
    await app.prepareForBusinessTests({ initialTree });
  },
};
