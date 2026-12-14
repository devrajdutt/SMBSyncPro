import test from 'node:test';
import assert from 'node:assert/strict';
import { RELEASE_NOTES, buildReleaseNotesMarkdown } from '../data/releaseNotes';

test('RELEASE_NOTES entries are well-formed, unique, and ordered newest-first', () => {
  assert.ok(RELEASE_NOTES.length >= 6);
  const ids = new Set(RELEASE_NOTES.map((r) => r.id));
  assert.equal(ids.size, RELEASE_NOTES.length);

  for (const entry of RELEASE_NOTES) {
    assert.ok(entry.version.length >= 5);
    assert.ok(entry.headline.length > 5);
    assert.ok(entry.summary.length > 10);
    assert.ok(entry.highlights.length >= 1);
    assert.ok(entry.changes.length >= 1);
  }

  for (let i = 1; i < RELEASE_NOTES.length; i++) {
    const prevBuild = RELEASE_NOTES[i - 1].buildNumber ?? 0;
    const currBuild = RELEASE_NOTES[i].buildNumber ?? 0;
    assert.ok(prevBuild > currBuild);
  }
});

test('buildReleaseNotesMarkdown formats complete downloadable release notes', () => {
  const md = buildReleaseNotesMarkdown('2.5.16');
  assert.match(md, /# SMB SyncPro v2\.5\.16 — Release Notes/);
  assert.match(md, /## Releases/);
  assert.match(md, /Tailscale VPN/);
  assert.match(md, /Android Job Notifications/);
  assert.match(md, /Hardware Keystore/);
});
