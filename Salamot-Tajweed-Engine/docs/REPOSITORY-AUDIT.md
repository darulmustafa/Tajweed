# Repository Audit

**Historical snapshot:** 2026-12-14, before STE code was created.

At that time this repository contained only its root README. The separate
`darulmustafa/AlquranEpoint` application mentioned in the original project brief was not
part of this checkout and was not modified. The current STE folder is self-contained; it
does not assume the presence of that application.

## Current product boundary

STE's runtime decision is to use a project-owned local analysis engine. The app does not
load another organization's recitation website, hosted speech API, SDK, CDN or remote model.
Its test page restricts scripts and network connections to the same origin. The local
model contract also rejects a remote or network-enabled model manifest.

Static hosting can serve the project files but cannot train a model or provide a server
runtime. The browser now has a single-reader demo that locally compares uploaded/recorded
audio to the reader's own reference takes and reports acoustic deviation only. There is still
no trained rule-specific model or Quran text/phoneme dataset, so the demo does not identify
tajweed errors. If a future artifact becomes too large for normal project hosting, get an
explicit owner decision on a project-controlled distribution method rather than silently
adding a third-party service.

## Data and integration constraints

- Quran text, word segmentation, phoneme mapping and audio corpora require clear licence,
  attribution, permissions and provenance before being bundled.
- User voice recordings require consent, secure storage, a retention policy and expert
  labels. Do not commit a large private audio corpus to Git by default.
- The original reader application's repository remains separate. Integration requires an
  owner decision and must preserve its features and exclusive microphone ownership.
- No deployment or external model integration is implied by this audit.
