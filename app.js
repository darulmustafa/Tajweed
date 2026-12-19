(function () {
  'use strict';

  var stageList = document.getElementById('stageList');
  var curriculumStatus = document.getElementById('curriculumStatus');
  var letterGrid = document.getElementById('letterGrid');
  var quizPrompt = document.getElementById('quizPrompt');
  var quizChoices = document.getElementById('quizChoices');
  var quizFeedback = document.getElementById('quizFeedback');
  var lessonStatus = document.getElementById('lessonStatus');
  var lessonTitle = document.getElementById('first-lesson-title');
  var lessonDescription = document.getElementById('lessonDescription');
  var api = window.QaidaCurriculum;

  function node(tag, className, text) {
    var el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined) el.textContent = text;
    return el;
  }

  function statusLabel(status) {
    var labels = {
      lesson_01_draft: 'প্রথম পাঠ · শিক্ষক-যাচাই বাকি',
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

  function renderLetterLesson(lesson) {
    var result = api.validateLesson(lesson);
    if (!result.valid) throw new Error(result.errors.join(' · '));

    lessonTitle.textContent = lesson.titleBn;
    lessonDescription.textContent = lesson.descriptionBn;
    letterGrid.replaceChildren();
    lesson.items.forEach(function (item) {
      var card = node('article', 'letter-card');
      card.appendChild(node('span', 'letter-glyph', item.glyph));
      var names = node('span', 'letter-names');
      names.appendChild(node('strong', '', item.nameBn));
      names.appendChild(node('small', '', item.nameLatin));
      card.appendChild(names);
      letterGrid.appendChild(card);
    });

    var itemById = Object.create(null);
    lesson.items.forEach(function (item) { itemById[item.id] = item; });
    quizPrompt.textContent = lesson.quiz.promptBn;
    quizChoices.replaceChildren();
    lesson.quiz.choiceIds.forEach(function (id) {
      var item = itemById[id];
      var button = node('button', 'quiz-choice', item.glyph);
      button.type = 'button';
      button.setAttribute('aria-label', item.nameBn + ' (' + item.nameLatin + ')');
      button.addEventListener('click', function () {
        var correct = id === lesson.quiz.answerId;
        quizFeedback.className = 'quiz-feedback ' + (correct ? 'is-correct' : 'is-retry');
        quizFeedback.textContent = correct
          ? 'ঠিক—' + item.nameBn + ' (' + item.glyph + ')। এটি শুধু লিখিত হরফ চেনার অনুশীলন।'
          : 'এখনো মেলেনি। হরফের নাম দেখে আবার চেষ্টা করুন।';
      });
      quizChoices.appendChild(button);
    });
    lessonStatus.textContent = lesson.reviewStatus === 'draft_needs_teacher_review'
      ? 'খসড়া পাঠ · শিক্ষক-যাচাই বাকি · অডিও উচ্চারণ পরীক্ষা নেই'
      : 'পাঠের অবস্থা: ' + lesson.reviewStatus;
  }

  function showError(message) {
    curriculumStatus.textContent = 'পাঠক্রম লোড হয়নি';
    stageList.replaceChildren(node('div', 'empty', message));
    if (lessonStatus) lessonStatus.textContent = message;
  }

  if (!api || typeof api.validate !== 'function' || typeof api.validateLesson !== 'function') {
    showError('পাঠক্রম যাচাইয়ের module লোড হয়নি।');
    return;
  }

  Promise.all([
    fetch('Qaida-Learning-Engine/data/curriculum.json').then(function (response) {
      if (!response.ok) throw new Error('পাঠক্রমের ফাইল পাওয়া যায়নি।');
      return response.json();
    }),
    fetch('Qaida-Learning-Engine/data/letters-01.json').then(function (response) {
      if (!response.ok) throw new Error('প্রথম হরফ-পাঠের ফাইল পাওয়া যায়নি।');
      return response.json();
    })
  ]).then(function (data) {
    var curriculum = data[0];
    var lesson = data[1];
    var curriculumResult = api.validate(curriculum);
    if (!curriculumResult.valid) throw new Error(curriculumResult.errors.join(' · '));
    if (curriculum.stages[0].id !== lesson.stageId ||
        curriculum.stages[0].lessonIds.indexOf(lesson.lessonId) === -1) {
      throw new Error('প্রথম পাঠটি curriculum-এর প্রথম ধাপের সঙ্গে মেলে না।');
    }

    renderLetterLesson(lesson);
    stageList.replaceChildren();
    curriculum.stages.slice().sort(function (a, b) { return a.order - b.order; })
      .forEach(function (stage) { stageList.appendChild(renderStage(stage)); });
    curriculumStatus.textContent = curriculum.stages.length + 'টি ধাপ · অডিও বিশ্লেষণ এখনো নেই';
  }).catch(function (error) {
    showError(error && error.message ? error.message : 'পাঠক্রম লোড করা যায়নি।');
  });
})();
