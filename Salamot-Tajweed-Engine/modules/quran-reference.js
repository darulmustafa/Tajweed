/*!
 * STE module: quran-reference
 * Phase 2 groundwork. Phase 1 scope: surah/ayah metadata validation only.
 *
 * HONESTY CONTRACT
 *  - This module does NOT contain Quran text, word segmentation or phoneme
 *    mapping. `lookupText()` returns null and says why.
 *  - Any attempt to fetch text is refused with a clear reason instead of
 *    returning invented scripture.
 */
(function (root, factory) {
  'use strict';
  var lib = factory();
  if (typeof module === 'object' && module.exports) module.exports = lib;
  if (root && root.STE) root.STE.modules = root.STE.modules || {}, root.STE.modules.quranReference = lib;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var MODULE_NAME = 'quran-reference';

  function createModule(core, dataset) {
    if (!core) throw new Error('quran-reference requires the STE core.');

    var data = dataset || null;
    var surahIndex = Object.create(null);
    var ayahCounts = [];

    if (data && Array.isArray(data.surahs)) {
      for (var i = 0; i < data.surahs.length; i++) {
        var s = data.surahs[i];
        surahIndex[s.n] = { number: s.n, name: s.name, ayahs: s.ayahs };
        ayahCounts[s.n - 1] = s.ayahs;
      }
    }

    function totals() {
      var sum = 0;
      for (var i = 0; i < ayahCounts.length; i++) sum += (ayahCounts[i] || 0);
      return { surahs: Object.keys(surahIndex).length, ayahs: sum };
    }

    var api = {
      version: '0.1.0',
      phase: 2,

      /** True only when a real (non-empty) reference dataset is attached. */
      hasDataset: function () {
        return !!(data && data.surahs && data.surahs.length === 114);
      },

      getDatasetInfo: function () {
        if (!data) return { attached: false };
        return {
          attached: true,
          id: data.dataset ? data.dataset.id : null,
          version: data.dataset ? data.dataset.version : null,
          status: data.dataset ? data.dataset.status : null,
          contains: data.dataset ? data.dataset.contains : null,
          provenance: data.dataset ? data.dataset.provenance : null,
          totals: totals()
        };
      },

      getSurah: function (n) {
        return surahIndex[n] ? { number: surahIndex[n].number, name: surahIndex[n].name, ayahs: surahIndex[n].ayahs } : null;
      },

      getAyahCount: function (surah) {
        return core.getAyahCount(surah);
      },

      isValidAyah: function (surah, ayah) {
        return core.isValidAyah(surah, ayah);
      },

      /** Consistency check between the bundled dataset and the core table. */
      verifyAgainstCore: function () {
        var problems = [];
        var coreCounts = core.QURAN_META.ayahCounts;
        if (!data) {
          return { ok: false, problems: ['No dataset attached.'] };
        }
        if (data.surahs.length !== 114) {
          problems.push('Dataset has ' + data.surahs.length + ' surahs, expected 114.');
        }
        for (var i = 0; i < 114; i++) {
          var entry = data.surahs[i];
          if (!entry) { problems.push('Missing surah ' + (i + 1) + '.'); continue; }
          if (entry.n !== i + 1) problems.push('Surah at position ' + i + ' has number ' + entry.n + '.');
          if (entry.ayahs !== coreCounts[i]) {
            problems.push('Surah ' + entry.n + ' ayah count mismatch: dataset ' +
              entry.ayahs + ' vs core ' + coreCounts[i] + '.');
          }
        }
        var t = totals();
        if (t.ayahs !== 6236) problems.push('Total ayahs is ' + t.ayahs + ', expected 6236.');
        return { ok: problems.length === 0, problems: problems, totals: t };
      },

      /**
       * Phase 2 API shape, deliberately unimplemented. Called by the test page to
       * demonstrate that STE refuses to fabricate scripture.
       */
      lookupText: function (surah, ayah) {
        return {
          available: false,
          surah: surah,
          ayah: ayah,
          text: null,
          reason: 'Phase 1 ships metadata only. Quran text requires an attributed, ' +
                  'licensed dataset (Phase 2). STE will not return invented scripture.'
        };
      },

      getWordSegmentation: function () {
        return {
          available: false,
          words: null,
          reason: 'Word-level segmentation is a Phase 2 deliverable.'
        };
      },

      getPhonemeMapping: function () {
        return {
          available: false,
          phonemes: null,
          reason: 'Phoneme mapping is a Phase 6 deliverable and must join to the ' +
                  'project-owned local model vocabulary rather than an unverified hand-written table.'
        };
      },

      getTajweedLocations: function () {
        return {
          available: false,
          locations: null,
          reason: 'Rule locations depend on word segmentation + phoneme mapping.'
        };
      }
    };

    return {
      name: MODULE_NAME,
      version: '0.1.0',
      phase: 2,
      kind: 'reference',
      validationStatus: 'unverified',
      capabilities: ['surah_metadata', 'ayah_validation', 'dataset_provenance'],
      requires: [],
      api: api,
      validate: function () {
        if (!data) return 'No Quran reference dataset supplied to createModule().';
        if (!Array.isArray(data.surahs)) return 'Dataset has no `surahs` array.';
        return true;
      }
    };
  }

  return { createModule: createModule, MODULE_NAME: MODULE_NAME };
});
