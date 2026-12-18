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
    getAvailableStages: getAvailableStages,
    getProgress: getProgress
  };
});
