import { homeworkSteps } from './homework-steps.mjs';
import { homeworkTest } from './test-accounts.mjs';
import { loadHomeworkFixture } from '../requirements/after-class-homework/fixture.mjs';

const scenario = (id, title, run) => ({
  id, title, account: homeworkTest, prepare: () => loadHomeworkFixture(id),
  ...(['hw-01', 'hw-02', 'hw-04'].includes(id) ? { plan: app => homeworkSteps(id, app) } : {}),
  async run(app, fixture) { await run(app.afterClassHomework, fixture); },
});

export const explorationEntry = {
  id: 'hw-02-entry', title: 'HW-02 专属探索入口验证', account: homeworkTest,
  prepare: () => loadHomeworkFixture('hw-02'), plan: app => homeworkSteps('hw-02-entry', app),
  async run(app, fixture) { for (const step of this.plan(app)) await step.run(fixture); },
};

export default {
  id: 'after-class-homework',
  title: '课后作业回归',
  showSingleCases: true,
  continueOnFailure: true,
  restartBetweenCases: true,
  cases: [
    scenario('hw-02', 'HW-02 专属探索视频自然播完', async (page, { course, videoTimeoutSeconds }) => {
      await page.optionalTopic(course, 'full', videoTimeoutSeconds);
      await page.playVideo({ timeoutSeconds: videoTimeoutSeconds });
    }),
    scenario('hw-04', 'HW-04 拍照取消后保留未提交状态', async (page, { course, requiredExercise }) => {
      const { state, exercise } = await page.openRequiredCamera(course, requiredExercise);
      await page.takePhoto(1);
      await page.cancelCamera();
      await page.assertRequiredUnsubmitted(state, exercise);
      await page.reopenRequiredCamera(state);
      await page.cancelCamera({ empty: true });
      await page.assertRequiredUnsubmitted(state, exercise);
    }),
    scenario('hw-07', 'HW-07 巩固练习拍照上限 20 张', async (page, { course, requiredExercise }) => {
      const { state, exercise } = await page.openRequiredCamera(course, requiredExercise);
      await page.verifyPhotoLimit(20);
      await page.cancelCamera();
      await page.assertRequiredUnsubmitted(state, exercise);
    }),
    scenario('hw-08', 'HW-08 专属探索两个入口均只保留一张', async (page, { course }) => {
      const original = await page.optionalTopic(course, 'early');
      await page.playVideo({ early: true });
      await page.verifyPhotoLimit(1);
      await page.cancelCamera();
      await page.leaveVideo();
      const { state, topic } = await page.openOptionalCameraFromCurrentQuestion(original.state, original.topic);
      await page.verifyPhotoLimit(1);
      await page.cancelCamera();
      await page.assertOptionalUnsubmitted(state, topic);
    }),
    scenario('hw-01', 'HW-01 巩固练习拍照提交', async (page, { course, requiredExercise }) => {
      const { state, exercise } = await page.openRequiredCamera(course, requiredExercise);
      await page.takePhoto(1);
      await page.submitRequired();
      await page.checkRequiredResult(state, exercise);
    }),
    scenario('hw-05', 'HW-05 二次确认继续拍并提交', async (page, { course, requiredExercise }) => {
      const { state, exercise } = await page.openRequiredCamera(course, requiredExercise);
      await page.takePhoto(1);
      await page.submitRequired({ continueShooting: true });
      await page.checkRequiredResult(state, exercise);
    }),
    scenario('hw-03', 'HW-03 专属探索视频播放中拍照提交', async (page, { course }) => {
      const { state, topic } = await page.optionalTopic(course, 'early');
      await page.playVideo({ early: true });
      await page.takePhoto(1);
      await page.submitOptional(state, topic);
    }),
    scenario('hw-06', 'HW-06 从专属探索题目页直接拍照提交', async (page, { course }) => {
      const { state, topic } = await page.optionalTopic(course, 'direct');
      await page.takePhoto(1);
      await page.submitOptional(state, topic);
    }),
  ],
};
