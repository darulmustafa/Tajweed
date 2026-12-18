(function (root, factory) {
  'use strict';
  var curriculumApi = factory();
  if (typeof module === 'object' && module.exports) module.exports = curriculumApi;
  if (root) root.QaidaCurriculum = curriculumApi;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function validate(curriculum) {
    var errors = [];
    if (!curriculum || typeof curriculum !== 'object') {
      return { valid: false, errors: ['curriculum must be an object'] };
    }
    if (curriculum.schemaVersion !== 'qaida-curriculum/v1') {
      errors.push('unsupported schemaVersion');
    }
    if (!Array.isArray(curriculum.stages) || curriculum.stages.length === 0) {
      errors.push('stages must be a non-empty array');
      return { valid: false, errors: errors };
    }

    var byId = Object.create(null);
    var orders = Object.create(null);
    curriculum.stages.forEach(function (stage, index) {
      if (!stage || typeof stage !== 'object') {
        errors.push('stage ' + index + ' must be an object');
        return;
      }
      if (typeof stage.id !== 'string' || !stage.id) {
        errors.push('stage ' + index + ' needs an id');
      } else if (byId[stage.id]) {
        errors.push('duplicate stage id: ' + stage.id);
      } else {
        byId[stage.id] = stage;
      }
      if (!Number.isInteger(stage.order) || stage.order < 1) {
        errors.push('stage ' + (stage.id || index) + ' needs a positive integer order');
      } else if (orders[stage.order]) {
        errors.push('duplicate stage order: ' + stage.order);
      } else {
        orders[stage.order] = stage.id || String(index);
      }
      if (typeof stage.titleBn !== 'string' || !stage.titleBn) {
        errors.push('stage ' + (stage.id || index) + ' needs a Bengali title');
      }
      if (!Array.isArray(stage.prerequisites)) {
        errors.push('stage ' + (stage.id || index) + ' prerequisites must be an array');
      }
    });

    curriculum.stages.forEach(function (stage) {
      if (!stage || typeof stage.id !== 'string' || !Array.isArray(stage.prerequisites)) return;
      stage.prerequisites.forEach(function (requiredId) {
        var required = byId[requiredId];
        if (!required) {
          errors.push('unknown prerequisite "' + requiredId + '" for ' + stage.id);
        } else if (Number.isInteger(stage.order) && Number.isInteger(required.order) &&
                   required.order >= stage.order) {
          errors.push('prerequisite "' + requiredId + '" must come before ' + stage.id);
        }
      });
    });

    return { valid: errors.length === 0, errors: errors };
  }

  function validateLesson(lesson, curriculum) {
    var errors = [];
    if (!lesson || typeof lesson !== 'object') {
      return { valid: false, errors: ['lesson must be an object'] };
    }
    if (lesson.schemaVersion !== 'qaida-lesson/v1') errors.push('unsupported lesson schemaVersion');
    if (typeof lesson.lessonId !== 'string' || !lesson.lessonId) errors.push('lesson needs an id');
    if (typeof lesson.stageId !== 'string' || !lesson.stageId) errors.push('lesson needs a stageId');
    if (curriculum && Array.isArray(curriculum.stages) &&
        !curriculum.stages.some(function (stage) { return stage.id === lesson.stageId; })) {
      errors.push('lesson references an unknown stage: ' + lesson.stageId);
    }
    if (!Array.isArray(lesson.items) || lesson.items.length === 0) {
      errors.push('lesson items must be a non-empty array');
    } else {
      var itemIds = Object.create(null);
      lesson.items.forEach(function (item, index) {
        if (!item || typeof item !== 'object') {
          errors.push('lesson item ' + index + ' must be an object');
          return;
        }
        if (typeof item.id !== 'string' || !item.id) errors.push('lesson item ' + index + ' needs an id');
        else if (itemIds[item.id]) errors.push('duplicate lesson item id: ' + item.id);
        else itemIds[item.id] = true;
        if (typeof item.glyph !== 'string' || !item.glyph) {
          errors.push('lesson item ' + (item.id || index) + ' needs a glyph');
        }
      });
    }
    if (lesson.quiz) {
      if (!Array.isArray(lesson.quiz.choiceIds) || lesson.quiz.choiceIds.length < 2) {
        errors.push('quiz needs at least two choices');
      } else {
        lesson.quiz.choiceIds.forEach(function (id) {
          if (!lesson.items || !lesson.items.some(function (item) { return item.id === id; })) {
            errors.push('quiz choice references an unknown item: ' + id);
          }
        });
        if (lesson.quiz.choiceIds.indexOf(lesson.quiz.answerId) === -1) {
          errors.push('quiz answer must be one of the choices');
        }
      }
    }
    return { valid: errors.length === 0, errors: errors };
  }

  function getAvailableStages(curriculum, completedIds) {
    var check = validate(curriculum);
    if (!check.valid) throw new Error('Invalid curriculum: ' + check.errors.join('; '));
    var completed = new Set(Array.isArray(completedIds) ? completedIds : []);
    return curriculum.stages.filter(function (stage) {
      return !completed.has(stage.id) && stage.prerequisites.every(function (id) {
        return completed.has(id);
      });
    }).sort(function (a, b) { return a.order - b.order; });
  }

  function getProgress(curriculum, completedIds) {
    var check = validate(curriculum);
    if (!check.valid) throw new Error('Invalid curriculum: ' + check.errors.join('; '));
    var completed = new Set(Array.isArray(completedIds) ? completedIds : []);
    var total = curriculum.stages.length;
    var done = curriculum.stages.filter(function (stage) { return completed.has(stage.id); }).length;
    return {
      totalStages: total,
      completedStages: done,
      percent: total ? Math.round(done / total * 100) : 0,
      status: done ? 'in_progress' : 'not_started'
    };
  }

  return {
    validate: validate,
    validateLesson: validateLesson,
    getAvailableStages: getAvailableStages,
    getProgress: getProgress
  };
});
