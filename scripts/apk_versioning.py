import json
import os
import re
import shutil
from typing import Dict, Mapping, Optional, Sequence, Tuple


VERSION_TS_REL = os.path.join('src', 'version.ts')
VERSION_JSON_REL = os.path.join('public', 'version.json')
PERSISTENT_KEYSTORE_REL = os.path.join('scripts', 'keystore', 'smbsyncpro-release.keystore')


def parse_semver(version: str) -> Tuple[int, int, int]:
    cleaned = (version or '').strip().lstrip('vV')
    match = re.match(r'^(\d+)(?:\.(\d+))?(?:\.(\d+))?', cleaned)
    if not match:
        return (2, 5, 0)
    return (
        int(match.group(1) or 0),
        int(match.group(2) or 0),
        int(match.group(3) or 0),
    )


def format_semver(parts: Tuple[int, int, int]) -> str:
    return f'{parts[0]}.{parts[1]}.{parts[2]}'


def bump_patch_semver(version: str) -> str:
    major, minor, patch = parse_semver(version)
    return format_semver((major, minor, patch + 1))


def read_current_version_state(root_dir: str) -> Dict[str, object]:
    src_version = '2.5.4'
    src_code = 209
    version_ts_path = os.path.join(root_dir, VERSION_TS_REL)
    if os.path.exists(version_ts_path):
        with open(version_ts_path, 'r', encoding='utf-8') as f:
            content = f.read()
        ver_match = re.search(r"APP_VERSION\s*=\s*['\"]([^'\"]+)['\"]", content)
        code_match = re.search(r"APP_VERSION_CODE\s*=\s*(\d+)", content)
        if ver_match:
            src_version = ver_match.group(1).strip()
        if code_match:
            src_code = int(code_match.group(1))

    manifest_version = src_version
    manifest_code = src_code
    version_json_path = os.path.join(root_dir, VERSION_JSON_REL)
    if os.path.exists(version_json_path):
        try:
            with open(version_json_path, 'r', encoding='utf-8') as f:
                data = json.load(f)
            if isinstance(data, dict):
                if isinstance(data.get('version'), str) and data['version'].strip():
                    manifest_version = data['version'].strip()
                if data.get('versionCode') is not None:
                    manifest_code = int(data['versionCode'])
        except Exception:
            pass

    best_version = (
        manifest_version
        if parse_semver(manifest_version) > parse_semver(src_version)
        else src_version
    )
    best_code = max(src_code, manifest_code)
    return {
        'versionName': best_version,
        'versionCode': best_code,
        'srcVersionName': src_version,
        'srcVersionCode': src_code,
        'manifestVersionName': manifest_version,
        'manifestVersionCode': manifest_code,
    }


def resolve_build_version(
    root_dir: str,
    env: Optional[Mapping[str, str]] = None,
    argv: Optional[Sequence[str]] = None,
) -> Dict[str, object]:
    env_map = dict(env if env is not None else os.environ)
    arg_list = list(argv if argv is not None else [])

    state = read_current_version_state(root_dir)
    current_version = str(state['versionName'])
    current_code = int(state['versionCode'])

    no_bump = (
        '--no-bump' in arg_list
        or env_map.get('APK_NO_BUMP', '').strip().lower() in ('1', 'true', 'yes')
        or env_map.get('APK_BUMP', '').strip().lower() == 'none'
    )
    bump_mode = env_map.get('APK_BUMP', 'patch').strip().lower() or 'patch'
    allow_same_code = (
        '--allow-same-code' in arg_list
        or env_map.get('APK_ALLOW_SAME_CODE', '').strip().lower() in ('1', 'true', 'yes')
    )

    explicit_name = env_map.get('APK_VERSION_NAME', '').strip()
    explicit_code_raw = env_map.get('APK_VERSION_CODE', '').strip()

    if explicit_code_raw:
        try:
            explicit_code = int(explicit_code_raw)
        except ValueError:
            explicit_code = current_code + 1
        next_code = explicit_code if (allow_same_code or no_bump) else max(explicit_code, current_code + 1)
    elif no_bump:
        next_code = current_code
    else:
        next_code = current_code + 1

    if explicit_name:
        next_version = explicit_name.lstrip('vV')
    elif no_bump or bump_mode == 'code':
        next_version = current_version
    else:
        next_version = bump_patch_semver(current_version)

    return {
        'versionName': next_version,
        'versionCode': next_code,
        'previousVersionName': current_version,
        'previousVersionCode': current_code,
        'bumped': next_code > current_code or next_version != current_version,
    }


def sync_version_ts(root_dir: str, version_name: str, version_code: int) -> bool:
    version_ts_path = os.path.join(root_dir, VERSION_TS_REL)
    if not os.path.exists(version_ts_path):
        return False

    with open(version_ts_path, 'r', encoding='utf-8') as f:
        original = f.read()

    updated = re.sub(
        r"(export\s+const\s+APP_VERSION\s*=\s*['\"])([^'\"]+)(['\"])",
        rf"\g<1>{version_name}\g<3>",
        original,
    )
    updated = re.sub(
        r"(export\s+const\s+APP_VERSION_CODE\s*=\s*)(\d+)",
        rf"\g<1>{version_code}",
        updated,
    )

    if updated != original:
        with open(version_ts_path, 'w', encoding='utf-8') as f:
            f.write(updated)
        return True
    return False


def resolve_persistent_keystore(
    root_dir: str,
    build_dir: str,
    env: Optional[Mapping[str, str]] = None,
) -> Tuple[str, str]:
    env_map = dict(env if env is not None else os.environ)
    custom_path = env_map.get('APK_KEYSTORE_PATH', '').strip()
    persistent_path = os.path.join(root_dir, PERSISTENT_KEYSTORE_REL)
    legacy_path = os.path.join(build_dir, 'release.keystore')

    if custom_path:
        os.makedirs(os.path.dirname(os.path.abspath(custom_path)), exist_ok=True)
        return (os.path.abspath(custom_path), 'custom-env')

    os.makedirs(os.path.dirname(persistent_path), exist_ok=True)

    if os.path.exists(persistent_path):
        return (persistent_path, 'persistent-repo')

    if os.path.exists(legacy_path):
        shutil.copy2(legacy_path, persistent_path)
        return (persistent_path, 'migrated-from-build')

    return (persistent_path, 'create-new')
