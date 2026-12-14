import json
import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from apk_versioning import (
    bump_patch_semver,
    read_current_version_state,
    resolve_build_version,
    resolve_persistent_keystore,
    sync_version_ts,
)


class ApkVersioningTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = self.tmp.name
        os.makedirs(os.path.join(self.root, 'src'), exist_ok=True)
        os.makedirs(os.path.join(self.root, 'public'), exist_ok=True)
        os.makedirs(os.path.join(self.root, 'build', 'android_build'), exist_ok=True)

        with open(os.path.join(self.root, 'src', 'version.ts'), 'w', encoding='utf-8') as f:
            f.write(
                "export const APP_VERSION = '2.5.4';\n"
                "export const APP_VERSION_CODE = 209;\n"
            )
        with open(os.path.join(self.root, 'public', 'version.json'), 'w', encoding='utf-8') as f:
            json.dump({'version': '2.5.4', 'versionCode': 209}, f)

    def tearDown(self):
        self.tmp.cleanup()

    def test_auto_bumps_version_code_and_patch_by_default(self):
        resolved = resolve_build_version(self.root, env={}, argv=[])
        self.assertEqual(resolved['versionName'], '2.5.5')
        self.assertEqual(resolved['versionCode'], 210)
        self.assertTrue(resolved['bumped'])

    def test_prevents_downgrade_even_when_stale_env_code_passed(self):
        resolved = resolve_build_version(
            self.root,
            env={'APK_VERSION_NAME': '2.5.4', 'APK_VERSION_CODE': '206'},
            argv=[],
        )
        self.assertEqual(resolved['versionCode'], 210)

    def test_respects_no_bump_flag(self):
        resolved = resolve_build_version(self.root, env={}, argv=['--no-bump'])
        self.assertEqual(resolved['versionName'], '2.5.4')
        self.assertEqual(resolved['versionCode'], 209)
        self.assertFalse(resolved['bumped'])

    def test_sync_version_ts_updates_both_constants(self):
        changed = sync_version_ts(self.root, '2.5.5', 210)
        self.assertTrue(changed)
        state = read_current_version_state(self.root)
        self.assertEqual(state['srcVersionName'], '2.5.5')
        self.assertEqual(state['srcVersionCode'], 210)

    def test_persistent_keystore_migrates_legacy_build_keystore(self):
        build_dir = os.path.join(self.root, 'build', 'android_build')
        legacy_ks = os.path.join(build_dir, 'release.keystore')
        with open(legacy_ks, 'wb') as f:
            f.write(b'LEGACY_KEYSTORE_BYTES')

        ks_path, source = resolve_persistent_keystore(self.root, build_dir, env={})
        self.assertEqual(source, 'migrated-from-build')
        self.assertTrue(os.path.exists(ks_path))
        self.assertIn(os.path.join('scripts', 'keystore'), ks_path)
        with open(ks_path, 'rb') as f:
            self.assertEqual(f.read(), b'LEGACY_KEYSTORE_BYTES')

        ks_path2, source2 = resolve_persistent_keystore(self.root, build_dir, env={})
        self.assertEqual(source2, 'persistent-repo')
        self.assertEqual(ks_path2, ks_path)

    def test_bump_patch_semver(self):
        self.assertEqual(bump_patch_semver('v2.5.4'), '2.5.5')


if __name__ == '__main__':
    unittest.main()
