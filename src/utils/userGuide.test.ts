import test from 'node:test';
import assert from 'node:assert/strict';
import {
  USER_GUIDE_SECTIONS,
  buildUserGuideMarkdown,
} from '../data/userGuide';

test('USER_GUIDE_SECTIONS covers core workflows with sequential chapters and actionable steps', () => {
  assert.ok(USER_GUIDE_SECTIONS.length >= 8);
  const ids = new Set(USER_GUIDE_SECTIONS.map((s) => s.id));
  assert.equal(ids.size, USER_GUIDE_SECTIONS.length);

  for (let i = 0; i < USER_GUIDE_SECTIONS.length; i++) {
    const sec = USER_GUIDE_SECTIONS[i];
    assert.equal(sec.chapter, String(i + 1).padStart(2, '0'));
    assert.ok(sec.title.length > 5);
    assert.ok(sec.steps.length >= 3);
  }
});

test('buildUserGuideMarkdown outputs complete printable manual including key features', () => {
  const md = buildUserGuideMarkdown('2.5.4');
  assert.match(md, /# SMB SyncPro v2\.5\.4 — User Guide/);
  assert.match(md, /## Table of Contents/);
  assert.match(md, /Hardware Keystore/);
  assert.match(md, /Remove Synced Files from Phone/);
  assert.match(md, /SHA-256/);
});
