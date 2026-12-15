// TRG-01 / TRG-02. Draft until a resettable test account and its device tree are verified.
export default {
  id: 'transfer-guide-dismiss',
  title: '转班调课引导展示与关闭（草稿）',
  async run(app) {
    await app.checkTransferGuideDismissal();
  },
};
