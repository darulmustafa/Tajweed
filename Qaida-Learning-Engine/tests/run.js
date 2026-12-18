'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const curriculumApi = require('../modules/curriculum.js');
const curriculum = JSON.parse(fs.readFileSync(
  path.join(__dirname, '..', 'data', 'curriculum.json'), 'utf8'
));
const lessonTemplate = JSON.parse(fs.readFileSync(
  path.join(__dirname, '..', 'data', 'lesson-template.json'), 'utf8'
));
const firstLetterLesson = JSON.parse(fs.readFileSync(
  path.join(__dirname, '..', 'data', 'letters-01.json'), 'utf8'
));

const tests = [];
function test(name, fn) { tests.push({ name, fn }); }

test('curriculum uses the expected versioned schema and validates', () => {
  const result = curriculumApi.validate(curriculum);
  assert.strictEqual(result.valid, true, result.errors.join('; '));
  assert.strictEqual(curriculum.schemaVersion, 'qaida-curriculum/v1');
});

test('the basic lesson sequence has unique ids and increasing order', () => {
  const ids = curriculum.stages.map((stage) => stage.id);
  const orders = curriculum.stages.map((stage) => stage.order);
  assert.strictEqual(new Set(ids).size, ids.length, 'duplicate stage id');
  assert.strictEqual(new Set(orders).size, orders.length, 'duplicate stage order');
  assert.deepStrictEqual(orders, orders.slice().sort((a, b) => a - b));
});

test('the first available lesson is letters', () => {
  assert.deepStrictEqual(
    curriculumApi.getAvailableStages(curriculum, []).map((stage) => stage.id),
    ['letters']
  );
});

test('makharij and harakat unlock only after their prerequisites', () => {
  assert.deepStrictEqual(
    curriculumApi.getAvailableStages(curriculum, ['letters']).map((stage) => stage.id),
    ['makharij']
  );
  assert.deepStrictEqual(
    curriculumApi.getAvailableStages(curriculum, ['letters', 'makharij']).map((stage) => stage.id),
    ['harakat']
  );
});

test('the first letter lesson is a visual-recognition draft, not an audio test', () => {
  const result = curriculumApi.validateLesson(firstLetterLesson, curriculum);
  assert.strictEqual(result.valid, true, result.errors.join('; '));
  assert.strictEqual(firstLetterLesson.lessonId, 'letters-01');
  assert.strictEqual(firstLetterLesson.learningMode, 'visual_recognition');
  assert.strictEqual(firstLetterLesson.teacherReview.status, 'pending');
  assert.strictEqual(firstLetterLesson.audioExamples.length, 0);
  assert(firstLetterLesson.quiz.choiceIds.includes(firstLetterLesson.quiz.answerId));
});

test('the harakat sample lesson is a draft and waits for teacher review', () => {
  assert.strictEqual(lessonTemplate.schemaVersion, 'qaida-lesson/v1');
  assert.strictEqual(lessonTemplate.reviewStatus, 'draft');
  assert.strictEqual(lessonTemplate.items.length, 3);
  assert(lessonTemplate.items.every((item) => item.teacherReview.status === 'pending'));
  assert(lessonTemplate.items.every((item) => item.recordings.length === 0));
});

test('progress is structural only and starts at zero', () => {
  assert.deepStrictEqual(curriculumApi.getProgress(curriculum, []), {
    totalStages: 11,
    completedStages: 0,
    percent: 0,
    status: 'not_started'
  });
  assert.strictEqual(curriculum.accuracyPolicy.status, 'not_measured');
});

test('unknown prerequisites are rejected', () => {
  const bad = JSON.parse(JSON.stringify(curriculum));
  bad.stages[1].prerequisites = ['not-a-stage'];
  const result = curriculumApi.validate(bad);
  assert.strictEqual(result.valid, false);
  assert(result.errors.some((error) => error.includes('unknown prerequisite')));
});

test('a stage cannot depend on itself or a later stage', () => {
  const bad = JSON.parse(JSON.stringify(curriculum));
  bad.stages[0].prerequisites = ['makharij'];
  const result = curriculumApi.validate(bad);
  assert.strictEqual(result.valid, false);
  assert(result.errors.some((error) => error.includes('must come before')));
});

let failures = 0;
for (const item of tests) {
  try {
    item.fn();
    console.log('[PASS] ' + item.name);
  } catch (error) {
    failures += 1;
    console.error('[FAIL] ' + item.name + '\n  ' + error.stack);
  }
}
console.log('\n' + (tests.length - failures) + '/' + tests.length + ' tests passed.');
if (failures) process.exitCode = 1;
