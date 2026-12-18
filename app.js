(function () {
  'use strict';

  var stageList = document.getElementById('stageList');
  var curriculumStatus = document.getElementById('curriculumStatus');
  var api = window.QaidaCurriculum;

  function node(tag, className, text) {
    var el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined) el.textContent = text;
    return el;
  }

  function statusLabel(status) {
    var labels = {
      outline_only: 'পাঠক্রমের খসড়া',
      needs_teacher_content: 'শিক্ষক-যাচাই দরকার',
      needs_teacher_rules_and_audio: 'নিয়ম ও অডিও দরকার',
      needs_quran_text_alignment_and_labeled_audio: 'আয়াত-সংযোগ ও label দরকার'
    };
    return labels[status] || 'যাচাই বাকি';
  }

  function renderStage(stage) {
    var details = node('details', 'stage');
    var summary = node('summary');
    var top = node('div', 'stage-top');
    var title = node('h3', '', stage.titleBn);
    var number = node('span', 'stage-number', String(stage.order).padStart(2, '0'));
    top.appendChild(title);
    top.appendChild(number);
    summary.appendChild(top);
    summary.appendChild(node('p', '', stage.goalBn));
    details.appendChild(summary);

    var body = node('div', 'stage-body');
    body.appendChild(node('span', 'status', statusLabel(stage.status)));
    body.appendChild(node('p', '', 'পাঠের কাঠামো: ' + stage.lessonIds.join(' · ')));
    if (Array.isArray(stage.sampleGlyphs) && stage.sampleGlyphs.length) {
      var glyphs = node('div', 'glyphs');
      stage.sampleGlyphs.forEach(function (glyph) {
        glyphs.appendChild(node('span', 'glyph', glyph));
      });
      body.appendChild(glyphs);
    }
    if (Array.isArray(stage.prerequisites) && stage.prerequisites.length) {
      body.appendChild(node('p', '', 'আগের ধাপ: ' + stage.prerequisites.join(' · ')));
    } else {
      body.appendChild(node('p', '', 'এটাই প্রথম ধাপ।'));
    }
    details.appendChild(body);
    return details;
  }

  function showError(message) {
    curriculumStatus.textContent = 'পাঠক্রম লোড হয়নি';
    stageList.replaceChildren(node('div', 'empty', message));
  }

  if (!api || typeof api.validate !== 'function') {
    showError('পাঠক্রম যাচাইয়ের module লোড হয়নি।');
    return;
  }

  fetch('Qaida-Learning-Engine/data/curriculum.json')
    .then(function (response) {
      if (!response.ok) throw new Error('পাঠক্রমের ফাইল পাওয়া যায়নি।');
      return response.json();
    })
    .then(function (curriculum) {
      var result = api.validate(curriculum);
      if (!result.valid) throw new Error(result.errors.join(' · '));
      stageList.replaceChildren();
      curriculum.stages.slice().sort(function (a, b) { return a.order - b.order; })
        .forEach(function (stage) { stageList.appendChild(renderStage(stage)); });
      curriculumStatus.textContent = curriculum.stages.length + 'টি ধাপ · অডিও পরীক্ষা এখনো চালু নয়';
    })
    .catch(function (error) {
      showError(error && error.message ? error.message : 'পাঠক্রম লোড করা যায়নি।');
    });
})();
