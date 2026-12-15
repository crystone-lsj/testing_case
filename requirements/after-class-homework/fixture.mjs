import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const path = new URL('./fixture.local.json', import.meta.url);

export async function loadHomeworkFixture(id) {
  let fixture;
  try {
    fixture = JSON.parse(await readFile(path, 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw new Error('请检查课后作业 fixture.local.json 格式。', { cause: error });
    fixture = {};
  }
  assert.ok(fixture && typeof fixture === 'object' && !Array.isArray(fixture), '课后作业配置必须是 JSON 对象。');
  const course = fixture.courses?.[id] ?? fixture.course ?? '面授多作业_配置【1123-1】';
  const requiredExercise = fixture.requiredExercise ?? '';
  const videoTimeoutSeconds = fixture.videoTimeoutSeconds ?? 180;
  assert.equal(typeof course, 'string', '课后作业课程名称必须是字符串。');
  assert.equal(typeof requiredExercise, 'string', '巩固练习名称必须是字符串。');
  assert.ok(['', '温故知新', '课堂落实', '自我巩固'].includes(requiredExercise.trim()),
    '巩固练习名称须为温故知新、课堂落实或自我巩固，也可留空。');
  assert.ok(Number.isInteger(videoTimeoutSeconds) && videoTimeoutSeconds > 0, '视频超时须为正整数秒。');
  return { course: course.trim(), requiredExercise: requiredExercise.trim(), videoTimeoutSeconds };
}
