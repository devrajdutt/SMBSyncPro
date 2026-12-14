import assert from 'node:assert/strict';
import test from 'node:test';
import { classifyFileEntry } from './fileClassification';

test('classifyFileEntry detects photos and videos including screenshots', () => {
  const cam = classifyFileEntry('IMG_20261205.jpg', 'image/jpeg');
  assert.equal(cam.category, 'photos');
  assert.equal(cam.folderPrefix, '/DCIM/Camera');
  assert.equal(cam.isMedia, true);
  assert.equal(cam.isVideo, false);

  const shot = classifyFileEntry('Screenshot_20261205.png', '');
  assert.equal(shot.category, 'photos');
  assert.equal(shot.folderPrefix, '/Pictures/Screenshots');
  assert.equal(shot.inferredMimeType, 'image/png');

  const vid = classifyFileEntry('clip.mp4', '');
  assert.equal(vid.category, 'photos');
  assert.equal(vid.isVideo, true);
  assert.equal(vid.inferredMimeType, 'video/mp4');
});

test('classifyFileEntry detects documents even when WebView omits MIME type', () => {
  const docx = classifyFileEntry('Contract_Draft.docx', '');
  assert.equal(docx.category, 'documents');
  assert.equal(docx.folderPrefix, '/Documents');
  assert.equal(docx.isMedia, false);
  assert.equal(
    docx.inferredMimeType,
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  );

  const xlsx = classifyFileEntry('Budget_2026.xlsx', 'application/octet-stream');
  assert.equal(xlsx.category, 'documents');
  assert.equal(
    xlsx.inferredMimeType,
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  );

  const md = classifyFileEntry('notes.md', '');
  assert.equal(md.category, 'documents');
  assert.equal(md.inferredMimeType, 'text/markdown');

  const pdf = classifyFileEntry('Tax_Return.pdf', 'application/pdf');
  assert.equal(pdf.category, 'documents');
  assert.equal(pdf.inferredMimeType, 'application/pdf');
});

test('classifyFileEntry detects backup archives, contacts, and databases accurately', () => {
  const zip = classifyFileEntry('phone_export.zip', '');
  assert.equal(zip.category, 'backup');
  assert.equal(zip.folderPrefix, '/Backup');
  assert.equal(zip.inferredMimeType, 'application/zip');

  const vcf = classifyFileEntry('Contacts.vcf', 'text/vcard');
  assert.equal(vcf.category, 'backup');
  assert.equal(vcf.inferredMimeType, 'text/vcard');

  const db = classifyFileEntry('sms_archive.sqlite', '');
  assert.equal(db.category, 'backup');
  assert.equal(db.inferredMimeType, 'application/x-sqlite3');

  const apk = classifyFileEntry('app_backup.apk', '');
  assert.equal(apk.category, 'backup');
});

test('classifyFileEntry keeps unknown binaries in other without mislabeling as image/jpeg', () => {
  const bin = classifyFileEntry('firmware_dump.bin', '');
  assert.equal(bin.category, 'other');
  assert.equal(bin.folderPrefix, '/Other');
  assert.equal(bin.isMedia, false);
  assert.equal(bin.inferredMimeType, 'application/octet-stream');

  const audio = classifyFileEntry('voice_memo.m4a', 'audio/mp4');
  assert.equal(audio.category, 'other');
  assert.equal(audio.inferredMimeType, 'audio/mp4');
});
