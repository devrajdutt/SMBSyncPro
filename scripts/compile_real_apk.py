#!/usr/bin/env python3
import os
import sys
import shutil
import subprocess
import zlib
import struct
import math
import base64
import re

from apk_versioning import (
    resolve_build_version,
    resolve_persistent_keystore,
    sync_version_ts,
)

def run_cmd(cmd, cwd=None):
    print(f"[RUN] {cmd}")
    res = subprocess.run(cmd, shell=True, cwd=cwd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    if res.returncode != 0:
        print(f"[ERROR] Command failed with code {res.returncode}:\n{res.stderr}\n{res.stdout}")
        sys.exit(1)
    return res.stdout

def create_png_icon(filepath, size=192):
    # Generates a blue rounded-square icon with a white sync symbol in pure Python
    w, h = size, size
    pixels = bytearray()
    
    center_x, center_y = w / 2.0, h / 2.0
    radius_outer = size * 0.28
    radius_inner = size * 0.18
    
    for y in range(h):
        pixels.append(0) # Filter byte for scanline
        for x in range(w):
            dx = abs(x - center_x)
            dy = abs(y - center_y)
            corner_r = size * 0.2
            corner_box = size / 2.0 - corner_r
            
            in_bg = True
            if dx > corner_box and dy > corner_box:
                dist = math.hypot(dx - corner_box, dy - corner_box)
                if dist > corner_r:
                    in_bg = False
            
            if not in_bg:
                pixels.extend([0, 0, 0, 0])
                continue
                
            ratio = (x + y) / (2.0 * size)
            r = int(29 * (1 - ratio) + 6 * ratio)
            g = int(78 * (1 - ratio) + 182 * ratio)
            b = int(216 * (1 - ratio) + 212 * ratio)
            a = 255
            
            dist_c = math.hypot(x - center_x, y - center_y)
            in_ring = (dist_c >= radius_inner and dist_c <= radius_outer)
            
            angle = math.atan2(y - center_y, x - center_x)
            is_gap = (-0.4 < angle < 0.2) or (2.7 < angle or angle < -2.9)
            
            if in_ring and not is_gap:
                r, g, b = 255, 255, 255
                
            pixels.extend([r, g, b, a])
            
    compressed = zlib.compress(bytes(pixels), level=9)
    
    png = b'\x89PNG\r\n\x1a\n'
    ihdr_data = struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0)
    ihdr_crc = zlib.crc32(b'IHDR' + ihdr_data)
    png += struct.pack('>I', len(ihdr_data)) + b'IHDR' + ihdr_data + struct.pack('>I', ihdr_crc)
    
    idat_crc = zlib.crc32(b'IDAT' + compressed)
    png += struct.pack('>I', len(compressed)) + b'IDAT' + compressed + struct.pack('>I', idat_crc)
    
    iend_crc = zlib.crc32(b'IEND')
    png += struct.pack('>I', 0) + b'IEND' + struct.pack('>I', iend_crc)
    
    os.makedirs(os.path.dirname(filepath), exist_ok=True)
    with open(filepath, 'wb') as f:
        f.write(png)

def create_notification_icon(filepath, size=72):
    # Generates a transparent-background white monochrome sync ring for Android notification smallIcon
    w, h = size, size
    pixels = bytearray()
    center_x, center_y = w / 2.0, h / 2.0
    radius_outer = size * 0.36
    radius_inner = size * 0.22

    for y in range(h):
        pixels.append(0)
        for x in range(w):
            dist_c = math.hypot(x - center_x, y - center_y)
            in_ring = (dist_c >= radius_inner and dist_c <= radius_outer)
            angle = math.atan2(y - center_y, x - center_x)
            is_gap = (-0.42 < angle < 0.22) or (2.68 < angle or angle < -2.88)
            if in_ring and not is_gap:
                pixels.extend([255, 255, 255, 255])
            else:
                pixels.extend([0, 0, 0, 0])

    compressed = zlib.compress(bytes(pixels), level=9)
    png = b'\x89PNG\r\n\x1a\n'
    ihdr_data = struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0)
    ihdr_crc = zlib.crc32(b'IHDR' + ihdr_data)
    png += struct.pack('>I', len(ihdr_data)) + b'IHDR' + ihdr_data + struct.pack('>I', ihdr_crc)
    idat_crc = zlib.crc32(b'IDAT' + compressed)
    png += struct.pack('>I', len(compressed)) + b'IDAT' + compressed + struct.pack('>I', idat_crc)
    iend_crc = zlib.crc32(b'IEND')
    png += struct.pack('>I', 0) + b'IEND' + struct.pack('>I', iend_crc)
    os.makedirs(os.path.dirname(filepath), exist_ok=True)
    with open(filepath, 'wb') as f:
        f.write(png)

def build_apk():
    root_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
    build_dir = os.path.join(root_dir, 'build', 'android_build')
    public_dir = os.path.join(root_dir, 'public')
    dist_dir = os.path.join(root_dir, 'dist')
    
    android_jar = "/usr/lib/android-sdk/platforms/android-23/android.jar"
    if not os.path.exists(android_jar):
        print(f"Error: {android_jar} not found!")
        sys.exit(1)
        
    resolved_ver = resolve_build_version(root_dir, os.environ, sys.argv[1:])
    apk_version_name = str(resolved_ver['versionName'])
    apk_version_code = int(resolved_ver['versionCode'])
    ks_pass = os.environ.get('APK_KEYSTORE_PASS', 'smbsyncpro')
    key_alias = os.environ.get('APK_KEY_ALIAS', 'smbsync')
    key_pass = os.environ.get('APK_KEY_PASS', 'smbsyncpro')

    prev_ver_name = str(resolved_ver['previousVersionName'])
    prev_ver_code = int(resolved_ver['previousVersionCode'])
    if resolved_ver['bumped']:
        sync_version_ts(root_dir, apk_version_name, apk_version_code)
        print(f"[AUTO-VERSION] Bumped v{prev_ver_name} (code {prev_ver_code}) -> v{apk_version_name} (code {apk_version_code})")

    # Resolve/migrate persistent keystore OUTSIDE build/ before cleaning build_dir
    persistent_ks_path, ks_origin = resolve_persistent_keystore(root_dir, build_dir, os.environ)
    print(f"[KEYSTORE] Using {ks_origin} keystore at: {persistent_ks_path}")

    print(f"[1/8] Running Vite production build (target APK v{apk_version_name}, code {apk_version_code})...")
    run_cmd("npm run build", cwd=root_dir)
    
    print("[2/8] Setting up Android build directories...")
    if os.path.exists(build_dir):
        shutil.rmtree(build_dir)
    os.makedirs(build_dir, exist_ok=True)
    
    res_dir = os.path.join(build_dir, 'res')
    src_dir = os.path.join(build_dir, 'src', 'com', 'smbsyncpro', 'backup')
    gen_dir = os.path.join(build_dir, 'gen')
    obj_dir = os.path.join(build_dir, 'obj')
    assets_dir = os.path.join(build_dir, 'assets')
    
    os.makedirs(res_dir, exist_ok=True)
    os.makedirs(src_dir, exist_ok=True)
    os.makedirs(gen_dir, exist_ok=True)
    os.makedirs(obj_dir, exist_ok=True)
    
    print("[3/8] Copying web assets to APK assets/ directory...")
    shutil.copytree(dist_dir, assets_dir, ignore=shutil.ignore_patterns('*.apk*', '*.zip', 'apkBase64*'))
    
    # Also adjust index.html in assets to remove 'crossorigin' attributes which cause CORS issues in WebViews
    index_html_path = os.path.join(assets_dir, 'index.html')
    if os.path.exists(index_html_path):
        with open(index_html_path, 'r', encoding='utf-8') as f:
            content = f.read()
        # Remove crossorigin attribute so it loads without strict CORS checks
        content = content.replace(' crossorigin', '')
        with open(index_html_path, 'w', encoding='utf-8') as f:
            f.write(content)
        print("Updated assets/index.html to remove crossorigin restrictions.")

    print("[4/8] Generating Android icons and resources...")
    create_png_icon(os.path.join(res_dir, 'drawable', 'ic_launcher.png'), size=192)
    create_png_icon(os.path.join(res_dir, 'drawable-hdpi', 'ic_launcher.png'), size=72)
    create_png_icon(os.path.join(res_dir, 'drawable-xhdpi', 'ic_launcher.png'), size=96)
    create_png_icon(os.path.join(res_dir, 'drawable-xxhdpi', 'ic_launcher.png'), size=144)
    create_png_icon(os.path.join(res_dir, 'drawable-xxxhdpi', 'ic_launcher.png'), size=192)
    create_notification_icon(os.path.join(res_dir, 'drawable', 'ic_stat_sync.png'), size=72)
    create_notification_icon(os.path.join(res_dir, 'drawable-hdpi', 'ic_stat_sync.png'), size=36)
    create_notification_icon(os.path.join(res_dir, 'drawable-xhdpi', 'ic_stat_sync.png'), size=48)
    create_notification_icon(os.path.join(res_dir, 'drawable-xxhdpi', 'ic_stat_sync.png'), size=72)
    create_notification_icon(os.path.join(res_dir, 'drawable-xxxhdpi', 'ic_stat_sync.png'), size=96)
    
    values_dir = os.path.join(res_dir, 'values')
    os.makedirs(values_dir, exist_ok=True)
    
    with open(os.path.join(values_dir, 'strings.xml'), 'w') as f:
        f.write('''<?xml version="1.0" encoding="utf-8"?>
<resources>
    <string name="app_name">SMB SyncPro</string>
</resources>
''')

    with open(os.path.join(values_dir, 'styles.xml'), 'w') as f:
        f.write('''<?xml version="1.0" encoding="utf-8"?>
<resources>
    <style name="AppTheme" parent="@android:style/Theme.NoTitleBar">
        <item name="android:windowBackground">@android:color/black</item>
    </style>
</resources>
''')

    manifest_path = os.path.join(build_dir, 'AndroidManifest.xml')
    with open(manifest_path, 'w') as f:
        f.write(f'''<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android"
    package="com.smbsyncpro.backup"
    android:versionCode="{apk_version_code}"
    android:versionName="{apk_version_name}">

    <uses-sdk android:minSdkVersion="21" android:targetSdkVersion="33" />

    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />
    <uses-permission android:name="android.permission.ACCESS_WIFI_STATE" />
    <uses-permission android:name="android.permission.READ_EXTERNAL_STORAGE" />
    <uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" />
    <uses-permission android:name="android.permission.MANAGE_EXTERNAL_STORAGE" />
    <uses-permission android:name="android.permission.READ_MEDIA_IMAGES" />
    <uses-permission android:name="android.permission.READ_MEDIA_VIDEO" />
    <uses-permission android:name="android.permission.READ_MEDIA_AUDIO" />
    <uses-permission android:name="android.permission.WAKE_LOCK" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE" />
    <uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />
    <uses-permission android:name="android.permission.QUERY_ALL_PACKAGES" />
    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />
    <uses-permission android:name="android.permission.READ_CONTACTS" />
    <uses-permission android:name="android.permission.WRITE_CONTACTS" />
    <uses-permission android:name="android.permission.READ_CALL_LOG" />
    <uses-permission android:name="android.permission.WRITE_CALL_LOG" />
    <uses-permission android:name="android.permission.READ_SMS" />
    <uses-permission android:name="android.permission.WRITE_SETTINGS" />

    <application
        android:label="@string/app_name"
        android:icon="@drawable/ic_launcher"
        android:theme="@style/AppTheme"
        android:allowBackup="true"
        android:hardwareAccelerated="true"
        android:usesCleartextTraffic="true">
        
        <activity
            android:name=".MainActivity"
            android:label="@string/app_name"
            android:launchMode="singleTop"
            android:exported="true"
            android:configChanges="orientation|screenSize|keyboardHidden">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>

        <provider
            android:name=".ApkFileProvider"
            android:authorities="com.smbsyncpro.backup.fileprovider"
            android:exported="false"
            android:grantUriPermissions="true" />
    </application>
</manifest>
''')

    provider_path = os.path.join(src_dir, 'ApkFileProvider.java')
    with open(provider_path, 'w') as pf:
        pf.write(r'''package com.smbsyncpro.backup;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import java.io.File;
import java.io.FileNotFoundException;

public class ApkFileProvider extends ContentProvider {
    @Override
    public boolean onCreate() {
        return true;
    }

    private File resolveUpdateFile(Uri uri) throws FileNotFoundException {
        if (uri == null || getContext() == null) {
            throw new FileNotFoundException("Invalid APK URI");
        }
        String path = uri.getPath();
        if (path == null || !path.startsWith("/updates/")) {
            throw new FileNotFoundException("Unsupported URI path");
        }
        String fileName = path.substring("/updates/".length());
        if (fileName.isEmpty() || fileName.contains("..") || fileName.contains("/") || fileName.contains("\\") || !fileName.toLowerCase().endsWith(".apk")) {
            throw new FileNotFoundException("Invalid APK filename");
        }
        File updatesDir = new File(getContext().getCacheDir(), "updates");
        File target = new File(updatesDir, fileName);
        if (!target.exists() || !target.isFile()) {
            throw new FileNotFoundException("APK file not found");
        }
        return target;
    }

    @Override
    public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        File file = resolveUpdateFile(uri);
        return ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY);
    }

    @Override
    public String getType(Uri uri) {
        return "application/vnd.android.package-archive";
    }

    @Override
    public Cursor query(Uri uri, String[] projection, String selection, String[] selectionArgs, String sortOrder) {
        try {
            File file = resolveUpdateFile(uri);
            String[] cols = projection != null ? projection : new String[]{ OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE };
            MatrixCursor cursor = new MatrixCursor(cols, 1);
            Object[] row = new Object[cols.length];
            for (int i = 0; i < cols.length; i++) {
                if (OpenableColumns.DISPLAY_NAME.equals(cols[i])) {
                    row[i] = file.getName();
                } else if (OpenableColumns.SIZE.equals(cols[i])) {
                    row[i] = file.length();
                }
            }
            cursor.addRow(row);
            return cursor;
        } catch (FileNotFoundException e) {
            return new MatrixCursor(new String[]{ OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE }, 0);
        }
    }

    @Override
    public Uri insert(Uri uri, ContentValues values) {
        return null;
    }

    @Override
    public int delete(Uri uri, String selection, String[] selectionArgs) {
        return 0;
    }

    @Override
    public int update(Uri uri, ContentValues values, String selection, String[] selectionArgs) {
        return 0;
    }
}
''')

    keystore_helper_path = os.path.join(src_dir, 'KeystoreVaultHelper.java')
    with open(keystore_helper_path, 'w') as kf:
        kf.write(r'''package com.smbsyncpro.backup;

import android.annotation.TargetApi;
import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyInfo;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.Arrays;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.GCMParameterSpec;
import org.json.JSONObject;

@TargetApi(23)
public final class KeystoreVaultHelper {
    private static final String ANDROID_KEYSTORE = "AndroidKeyStore";
    private static final String KEY_ALIAS = "smb_syncpro_vault_key_v1";
    private static final String PREFS_NAME = "smb_keystore_vault_prefs";
    private static final String PREF_IV = "sealed_iv_b64";
    private static final String PREF_CT = "sealed_ciphertext_b64";
    private static final String PREF_SEALED_AT = "sealed_at";
    private static final String TRANSFORMATION = "AES/GCM/NoPadding";
    private static final byte[] KEYSTORE_AAD = "SMB_SYNCPRO_KEYSTORE_V1".getBytes(StandardCharsets.UTF_8);

    private KeystoreVaultHelper() {}

    private static SecretKey getOrCreateKey(boolean createIfMissing) throws Exception {
        KeyStore ks = KeyStore.getInstance(ANDROID_KEYSTORE);
        ks.load(null);
        if (ks.containsAlias(KEY_ALIAS)) {
            KeyStore.Entry entry = ks.getEntry(KEY_ALIAS, null);
            if (entry instanceof KeyStore.SecretKeyEntry) {
                return ((KeyStore.SecretKeyEntry) entry).getSecretKey();
            }
        }
        if (!createIfMissing) {
            return null;
        }
        KeyGenerator keyGen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, ANDROID_KEYSTORE);
        KeyGenParameterSpec spec = new KeyGenParameterSpec.Builder(
                KEY_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT
        )
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .setRandomizedEncryptionRequired(true)
                .build();
        keyGen.init(spec);
        return keyGen.generateKey();
    }

    private static boolean isKeyInsideHardware(SecretKey key) {
        if (key == null) return false;
        try {
            SecretKeyFactory factory = SecretKeyFactory.getInstance(key.getAlgorithm(), ANDROID_KEYSTORE);
            KeyInfo info = (KeyInfo) factory.getKeySpec(key, KeyInfo.class);
            return info != null && info.isInsideSecureHardware();
        } catch (Exception e) {
            return false;
        }
    }

    public static JSONObject getStatus(Context ctx) throws Exception {
        JSONObject out = new JSONObject();
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String iv = prefs.getString(PREF_IV, null);
        String ct = prefs.getString(PREF_CT, null);
        long sealedAt = prefs.getLong(PREF_SEALED_AT, 0L);

        SecretKey key = getOrCreateKey(false);
        boolean enrolled = key != null && iv != null && !iv.isEmpty() && ct != null && !ct.isEmpty();
        out.put("supported", true);
        out.put("enrolled", enrolled);
        out.put("hardwareBacked", key != null && isKeyInsideHardware(key));
        if (sealedAt > 0L) {
            out.put("sealedAt", sealedAt);
        }
        return out;
    }

    public static JSONObject sealMasterKey(Context ctx, String masterKeyB64) throws Exception {
        JSONObject out = new JSONObject();
        if (masterKeyB64 == null || masterKeyB64.trim().isEmpty()) {
            out.put("success", false);
            out.put("error", "Vault master key is missing.");
            return out;
        }
        byte[] rawKey = Base64.decode(masterKeyB64.trim(), Base64.DEFAULT);
        if (rawKey.length != 32) {
            Arrays.fill(rawKey, (byte) 0);
            out.put("success", false);
            out.put("error", "Invalid master key length for Android Keystore.");
            return out;
        }

        SecretKey aesKey = getOrCreateKey(true);
        Cipher cipher = Cipher.getInstance(TRANSFORMATION);
        cipher.init(Cipher.ENCRYPT_MODE, aesKey);
        cipher.updateAAD(KEYSTORE_AAD);
        byte[] ciphertext = cipher.doFinal(rawKey);
        byte[] iv = cipher.getIV();
        Arrays.fill(rawKey, (byte) 0);

        long now = System.currentTimeMillis();
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        boolean saved = prefs.edit()
                .putString(PREF_IV, Base64.encodeToString(iv, Base64.NO_WRAP))
                .putString(PREF_CT, Base64.encodeToString(ciphertext, Base64.NO_WRAP))
                .putLong(PREF_SEALED_AT, now)
                .commit();

        out.put("success", saved);
        out.put("hardwareBacked", isKeyInsideHardware(aesKey));
        out.put("sealedAt", now);
        if (!saved) {
            out.put("error", "Failed committing sealed Keystore blob to private preferences.");
        }
        return out;
    }

    public static JSONObject unsealMasterKey(Context ctx) throws Exception {
        JSONObject out = new JSONObject();
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String ivB64 = prefs.getString(PREF_IV, null);
        String ctB64 = prefs.getString(PREF_CT, null);
        if (ivB64 == null || ctB64 == null) {
            out.put("success", false);
            out.put("error", "No sealed master key found in Android Keystore.");
            return out;
        }

        SecretKey aesKey = getOrCreateKey(false);
        if (aesKey == null) {
            out.put("success", false);
            out.put("error", "Android Keystore key alias is not initialized.");
            return out;
        }

        byte[] iv = Base64.decode(ivB64, Base64.NO_WRAP);
        byte[] ct = Base64.decode(ctB64, Base64.NO_WRAP);
        Cipher cipher = Cipher.getInstance(TRANSFORMATION);
        cipher.init(Cipher.DECRYPT_MODE, aesKey, new GCMParameterSpec(128, iv));
        cipher.updateAAD(KEYSTORE_AAD);
        byte[] plain = cipher.doFinal(ct);
        if (plain.length != 32) {
            Arrays.fill(plain, (byte) 0);
            out.put("success", false);
            out.put("error", "Unsealed Keystore key payload has unexpected length.");
            return out;
        }

        String masterKeyB64 = Base64.encodeToString(plain, Base64.NO_WRAP);
        Arrays.fill(plain, (byte) 0);

        out.put("success", true);
        out.put("masterKeyBase64", masterKeyB64);
        out.put("hardwareBacked", isKeyInsideHardware(aesKey));
        return out;
    }

    public static JSONObject clearSealedKey(Context ctx) throws Exception {
        JSONObject out = new JSONObject();
        ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE).edit().clear().commit();
        KeyStore ks = KeyStore.getInstance(ANDROID_KEYSTORE);
        ks.load(null);
        if (ks.containsAlias(KEY_ALIAS)) {
            ks.deleteEntry(KEY_ALIAS);
        }
        out.put("success", true);
        return out;
    }
}
''')

    # MainActivity using HTTPS virtual domain interception + real SMB2/SMB3 (smbj) + persistent settings across APK updates
    java_path = os.path.join(src_dir, 'MainActivity.java')
    with open(java_path, 'w') as f:
        f.write(r'''package com.smbsyncpro.backup;

import android.Manifest;
import android.app.Activity;
import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ContentProviderOperation;
import android.content.ContentUris;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.database.Cursor;
import android.graphics.Color;
import android.media.MediaScannerConnection;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkInfo;
import android.net.Uri;
import android.os.BatteryManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.PowerManager;
import android.os.StatFs;
import android.provider.CallLog;
import android.provider.ContactsContract;
import android.provider.MediaStore;
import android.provider.Settings;
import android.provider.Telephony;
import android.util.Base64;
import android.util.Log;
import android.view.KeyEvent;
import android.view.View;
import android.view.Window;
import android.webkit.ConsoleMessage;
import android.webkit.JavascriptInterface;
import android.webkit.MimeTypeMap;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import com.hierynomus.msdtyp.AccessMask;
import com.hierynomus.msfscc.FileAttributes;
import com.hierynomus.msfscc.fileinformation.FileIdBothDirectoryInformation;
import com.hierynomus.msfscc.fileinformation.ShareInfo;
import com.hierynomus.mssmb2.SMB2CreateDisposition;
import com.hierynomus.mssmb2.SMB2CreateOptions;
import com.hierynomus.mssmb2.SMB2Dialect;
import com.hierynomus.mssmb2.SMB2ShareAccess;
import com.hierynomus.protocol.commons.Factory;
import com.hierynomus.security.bc.BCSecurityProvider;
import com.hierynomus.smbj.SMBClient;
import com.hierynomus.smbj.SmbConfig;
import com.hierynomus.smbj.auth.AuthenticationContext;
import com.hierynomus.smbj.auth.Authenticator;
import com.hierynomus.smbj.auth.NtlmAuthenticator;
import com.hierynomus.smbj.connection.Connection;
import com.hierynomus.smbj.session.Session;
import com.hierynomus.smbj.share.DiskShare;
import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.lang.reflect.Method;
import java.net.HttpURLConnection;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.NetworkInterface;
import java.net.Socket;
import java.net.SocketAddress;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Collections;
import java.util.EnumSet;
import java.util.Enumeration;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import org.json.JSONArray;
import org.json.JSONObject;

public class MainActivity extends Activity {
    private static final String TAG = "SMB_SyncPro";
    private static final String VIRTUAL_HOST = "smbsyncpro.app";
    private static final String BASE_URL = "https://smbsyncpro.app/index.html";
    private static final int FILE_CHOOSER_REQUEST_CODE = 2001;
    private static final int CREATE_BACKUP_REQUEST_CODE = 2002;
    private static final int STORAGE_PERMISSION_REQUEST_CODE = 2004;
    private static final int NOTIFICATION_PERMISSION_REQUEST_CODE = 2005;
    private static final int PHONE_BACKUP_PERMISSION_REQUEST_CODE = 2006;
    private static final String PERSIST_PREFS = "smb_sync_persistent_store";
    private static final String PERSIST_PREF_KEY = "config_json";
    private static final String PERSIST_PREF_SAVED_AT_KEY = "saved_at";
    private static final String PREF_ASKED_NOTIF_PERM = "asked_post_notifications_v1";
    private static final String PERSIST_FOLDER_NAME = "SMBSyncPro";
    private static final String PERSIST_FILE_NAME = "smbsyncpro_config.json";

    private WebView mWebView;
    private ValueCallback<Uri[]> mFilePathCallback;
    private String mPendingBackupContent;
    private PowerManager.WakeLock mWakeLock;
    private final Map<String, File> mStagingFiles = new ConcurrentHashMap<String, File>();
    private final ExecutorService mPersistExecutor = Executors.newSingleThreadExecutor();
    private final ExecutorService mScanExecutor = Executors.newSingleThreadExecutor();
    private final ExecutorService mAsyncExecutor = Executors.newCachedThreadPool();
    private final Object mPersistFileLock = new Object();
    private final AtomicInteger mNextNotificationId = new AtomicInteger(3000);
    private volatile String mLatestConfigJson = null;

    private boolean hasExternalStoragePermission() {
        if (Build.VERSION.SDK_INT < 23) {
            return true;
        }
        if (Build.VERSION.SDK_INT >= 33) {
            return hasMediaReadPermission();
        }
        return checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED
                && checkSelfPermission(Manifest.permission.READ_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED;
    }

    private boolean hasMediaReadPermission() {
        if (Build.VERSION.SDK_INT < 23) {
            return true;
        }
        if (Build.VERSION.SDK_INT >= 33) {
            return checkSelfPermission("android.permission.READ_MEDIA_IMAGES") == PackageManager.PERMISSION_GRANTED
                    || checkSelfPermission("android.permission.READ_MEDIA_VIDEO") == PackageManager.PERMISSION_GRANTED;
        }
        return checkSelfPermission(Manifest.permission.READ_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED;
    }

    private boolean hasNotificationPermission() {
        if (Build.VERSION.SDK_INT < 33) {
            return true;
        }
        return checkSelfPermission("android.permission.POST_NOTIFICATIONS") == PackageManager.PERMISSION_GRANTED;
    }

    private boolean areSystemNotificationsEnabled() {
        try {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return false;
            if (Build.VERSION.SDK_INT >= 24) {
                Method m = NotificationManager.class.getMethod("areNotificationsEnabled");
                Object res = m.invoke(nm);
                if (res instanceof Boolean) {
                    return ((Boolean) res).booleanValue();
                }
            }
            return true;
        } catch (Exception e) {
            return true;
        }
    }

    private void requestRuntimeNotificationPermission() {
        if (Build.VERSION.SDK_INT < 33) return;
        try {
            getSharedPreferences(PERSIST_PREFS, Context.MODE_PRIVATE)
                    .edit()
                    .putBoolean(PREF_ASKED_NOTIF_PERM, true)
                    .apply();
        } catch (Exception ignored) {}
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                try {
                    requestPermissions(
                            new String[]{ "android.permission.POST_NOTIFICATIONS" },
                            NOTIFICATION_PERMISSION_REQUEST_CODE
                    );
                } catch (Exception e) {
                    Log.w(TAG, "Notification permission request error: " + e.getMessage());
                }
            }
        });
    }

    private void ensureNotificationChannel(NotificationManager nm, String channelId, String channelName, int importance) {
        if (nm == null || Build.VERSION.SDK_INT < 26) return;
        try {
            Class<?> channelCls = Class.forName("android.app.NotificationChannel");
            java.lang.reflect.Constructor<?> ctor = channelCls.getConstructor(String.class, CharSequence.class, int.class);
            Object channel = ctor.newInstance(channelId, channelName, importance);
            try {
                Method setDesc = channelCls.getMethod("setDescription", String.class);
                setDesc.invoke(channel, "Backup job execution status and error alerts from SMB SyncPro");
            } catch (Exception ignored) {}
            Method createMethod = NotificationManager.class.getMethod("createNotificationChannel", channelCls);
            createMethod.invoke(nm, channel);
        } catch (Exception e) {
            Log.w(TAG, "ensureNotificationChannel error: " + e.getMessage());
        }
    }

    private void requestRuntimeMediaAndStoragePermissions() {
        if (Build.VERSION.SDK_INT < 23) return;
        final String[] perms = Build.VERSION.SDK_INT >= 33
                ? (hasNotificationPermission()
                    ? new String[]{
                        "android.permission.READ_MEDIA_IMAGES",
                        "android.permission.READ_MEDIA_VIDEO",
                        "android.permission.READ_MEDIA_AUDIO"
                    }
                    : new String[]{
                        "android.permission.READ_MEDIA_IMAGES",
                        "android.permission.READ_MEDIA_VIDEO",
                        "android.permission.READ_MEDIA_AUDIO",
                        "android.permission.POST_NOTIFICATIONS"
                    })
                : new String[]{
                    Manifest.permission.READ_EXTERNAL_STORAGE,
                    Manifest.permission.WRITE_EXTERNAL_STORAGE
                };
        if (Build.VERSION.SDK_INT >= 33 && !hasNotificationPermission()) {
            try {
                getSharedPreferences(PERSIST_PREFS, Context.MODE_PRIVATE)
                        .edit()
                        .putBoolean(PREF_ASKED_NOTIF_PERM, true)
                        .apply();
            } catch (Exception ignored) {}
        }
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                try {
                    requestPermissions(perms, STORAGE_PERMISSION_REQUEST_CODE);
                } catch (Exception e) {
                    Log.w(TAG, "Permission request error: " + e.getMessage());
                }
            }
        });
    }

    private InputStream openNativeSourceStream(String sourceRef) throws Exception {
        if (sourceRef == null || sourceRef.trim().isEmpty()) {
            throw new Exception("Source file reference is empty.");
        }
        String trimmed = sourceRef.trim();
        if (trimmed.startsWith("content://")) {
            InputStream in = getContentResolver().openInputStream(Uri.parse(trimmed));
            if (in == null) {
                throw new Exception("Unable to open Android content stream for " + trimmed);
            }
            return in;
        }
        File f = new File(trimmed);
        if (!f.exists() || !f.isFile()) {
            throw new Exception("Local file does not exist: " + trimmed);
        }
        return new FileInputStream(f);
    }

    private boolean isAllFilesAccessGranted() {
        if (Build.VERSION.SDK_INT < 30) {
            return hasExternalStoragePermission();
        }
        try {
            Method m = Environment.class.getMethod("isExternalStorageManager");
            Object res = m.invoke(null);
            return res instanceof Boolean && ((Boolean) res).booleanValue();
        } catch (Exception e) {
            return false;
        }
    }

    private void cleanupMediaStorePath(String absPath) {
        if (absPath == null || absPath.trim().isEmpty()) return;
        try {
            getContentResolver().delete(
                    MediaStore.Files.getContentUri("external"),
                    MediaStore.MediaColumns.DATA + "=?",
                    new String[]{ absPath }
            );
        } catch (Exception ignored) {}
        try {
            MediaScannerConnection.scanFile(
                    MainActivity.this,
                    new String[]{ absPath },
                    null,
                    null
            );
        } catch (Exception ignored) {}
    }

    private JSONObject deleteNativeFileInternal(String sourceRef) {
        JSONObject out = new JSONObject();
        try {
            if (sourceRef == null || sourceRef.trim().isEmpty()) {
                out.put("success", false);
                out.put("error", "Source file reference is empty.");
                return out;
            }
            String trimmed = sourceRef.trim();
            if (trimmed.startsWith("content://")) {
                Uri uri = Uri.parse(trimmed);
                String underlyingPath = null;
                Cursor cursor = null;
                try {
                    cursor = getContentResolver().query(
                            uri,
                            new String[]{ MediaStore.MediaColumns.DATA },
                            null,
                            null,
                            null
                    );
                    if (cursor != null && cursor.moveToFirst()) {
                        int idx = cursor.getColumnIndex(MediaStore.MediaColumns.DATA);
                        if (idx >= 0) {
                            underlyingPath = cursor.getString(idx);
                        }
                    }
                } catch (Exception ignored) {
                } finally {
                    if (cursor != null) {
                        try { cursor.close(); } catch (Exception ignored) {}
                    }
                }

                int rowsDeleted = 0;
                boolean hitSecurityError = false;
                String secErrMsg = "";
                try {
                    rowsDeleted = getContentResolver().delete(uri, null, null);
                } catch (SecurityException se) {
                    hitSecurityError = true;
                    secErrMsg = se.getMessage() != null ? se.getMessage() : "Scoped Storage security exception";
                }

                if (rowsDeleted > 0) {
                    if (underlyingPath != null) {
                        File uf = new File(underlyingPath);
                        if (uf.exists()) {
                            uf.delete();
                        }
                    }
                    out.put("success", true);
                    out.put("method", "mediastore");
                    return out;
                }

                if (underlyingPath != null) {
                    File uf = new File(underlyingPath);
                    if (uf.exists() && uf.delete()) {
                        cleanupMediaStorePath(underlyingPath);
                        out.put("success", true);
                        out.put("method", "filesystem_fallback");
                        return out;
                    }
                }

                if (Build.VERSION.SDK_INT >= 30 && !isAllFilesAccessGranted()) {
                    out.put("success", false);
                    out.put("needsAllFilesAccess", true);
                    out.put("error", "Android Scoped Storage requires 'All files access' to delete camera/gallery originals. Grant permission in Android Settings and retry.");
                    return out;
                }

                out.put("success", false);
                out.put("error", hitSecurityError
                        ? ("Android denied deletion of " + trimmed + ": " + secErrMsg)
                        : ("Could not delete MediaStore item " + trimmed + "."));
                return out;
            }

            File f = new File(trimmed);
            if (!f.exists()) {
                out.put("success", false);
                out.put("error", "File no longer exists on device: " + trimmed);
                return out;
            }
            if (f.delete()) {
                cleanupMediaStorePath(f.getAbsolutePath());
                out.put("success", true);
                out.put("method", "filesystem");
                return out;
            }

            if (Build.VERSION.SDK_INT >= 30 && !isAllFilesAccessGranted()) {
                out.put("success", false);
                out.put("needsAllFilesAccess", true);
                out.put("error", "Android Scoped Storage requires 'All files access' to delete originals from shared storage. Grant permission in Android Settings and retry.");
                return out;
            }

            out.put("success", false);
            out.put("error", "Failed to delete local file: " + f.getName());
        } catch (Exception e) {
            try {
                out.put("success", false);
                out.put("error", e.getMessage() != null ? e.getMessage() : "Native file deletion failed.");
            } catch (Exception ignored) {}
        }
        return out;
    }

    private String normalizeDeviceRelativeLogicalPath(String relPathCol, String fullDataPath, String fallbackFolder, String displayName) {
        if (relPathCol != null && !relPathCol.trim().isEmpty()) {
            String clean = relPathCol.trim().replace('\\', '/');
            while (clean.startsWith("/")) clean = clean.substring(1);
            while (clean.endsWith("/")) clean = clean.substring(0, clean.length() - 1);
            if (!clean.isEmpty()) {
                return "/" + clean + "/" + displayName;
            }
        }
        if (fullDataPath != null && !fullDataPath.trim().isEmpty()) {
            String cleanData = fullDataPath.trim().replace('\\', '/');
            String extRoot = Environment.getExternalStorageDirectory() != null
                    ? Environment.getExternalStorageDirectory().getAbsolutePath().replace('\\', '/')
                    : "/storage/emulated/0";
            if (cleanData.startsWith(extRoot + "/")) {
                return cleanData.substring(extRoot.length());
            }
            int idx = cleanData.indexOf("/storage/emulated/0/");
            if (idx >= 0) {
                return cleanData.substring(idx + "/storage/emulated/0".length());
            }
            int sdIdx = cleanData.indexOf("/sdcard/");
            if (sdIdx >= 0) {
                return cleanData.substring(sdIdx + "/sdcard".length());
            }
        }
        return fallbackFolder + "/" + displayName;
    }

    private boolean isMessagingAppMediaPath(String lowerPath) {
        if (lowerPath == null || lowerPath.isEmpty()) return false;
        return lowerPath.contains("/android/media/")
                || lowerPath.contains("/whatsapp/")
                || lowerPath.contains("/telegram/")
                || lowerPath.contains("/signal/")
                || lowerPath.contains("/viber/")
                || lowerPath.contains("/messenger/")
                || lowerPath.contains("/snapchat/");
    }

    private boolean isSystemCacheOrJunkPath(String lowerPath) {
        if (lowerPath == null || lowerPath.isEmpty()) return false;
        return lowerPath.contains("/.thumbnails/")
                || lowerPath.contains("/.thumb/")
                || lowerPath.contains("/android/data/")
                || lowerPath.contains("/android/obb/")
                || lowerPath.contains("/.trash/")
                || lowerPath.contains("/.recycle")
                || lowerPath.contains("/cache/");
    }

    private void queryMediaStoreTable(
            Uri contentUri,
            boolean isVideo,
            int maxItems,
            boolean includeMessagingMedia,
            Set<String> seenUris,
            Set<String> seenLogicalPaths,
            Set<String> seenAbsPaths,
            long[] scanStats,
            JSONArray outFiles
    ) {
        if (outFiles.length() >= maxItems) return;
        Cursor cursor = null;
        try {
            List<String> projCols = new ArrayList<String>();
            projCols.add(MediaStore.MediaColumns._ID);
            projCols.add(MediaStore.MediaColumns.DISPLAY_NAME);
            projCols.add(MediaStore.MediaColumns.SIZE);
            projCols.add(MediaStore.MediaColumns.DATE_MODIFIED);
            projCols.add(MediaStore.MediaColumns.MIME_TYPE);
            projCols.add(MediaStore.MediaColumns.DATA);
            projCols.add(MediaStore.MediaColumns.WIDTH);
            projCols.add(MediaStore.MediaColumns.HEIGHT);
            projCols.add(isVideo ? MediaStore.Video.VideoColumns.DATE_TAKEN : MediaStore.Images.ImageColumns.DATE_TAKEN);
            if (isVideo) {
                projCols.add(MediaStore.Video.VideoColumns.DURATION);
            }
            if (Build.VERSION.SDK_INT >= 29) {
                projCols.add("relative_path");
                projCols.add("is_trashed");
                projCols.add("is_pending");
            }
            String[] projection = projCols.toArray(new String[0]);
            try {
                cursor = getContentResolver().query(
                        contentUri,
                        projection,
                        null,
                        null,
                        MediaStore.MediaColumns.DATE_MODIFIED + " DESC"
                );
            } catch (IllegalArgumentException colEx) {
                cursor = getContentResolver().query(
                        contentUri,
                        null,
                        null,
                        null,
                        MediaStore.MediaColumns.DATE_MODIFIED + " DESC"
                );
            }
            if (cursor == null) return;

            int idCol = cursor.getColumnIndex(MediaStore.MediaColumns._ID);
            int nameCol = cursor.getColumnIndex(MediaStore.MediaColumns.DISPLAY_NAME);
            int sizeCol = cursor.getColumnIndex(MediaStore.MediaColumns.SIZE);
            int modCol = cursor.getColumnIndex(MediaStore.MediaColumns.DATE_MODIFIED);
            int mimeCol = cursor.getColumnIndex(MediaStore.MediaColumns.MIME_TYPE);
            int dataCol = cursor.getColumnIndex(MediaStore.MediaColumns.DATA);
            int widthCol = cursor.getColumnIndex(MediaStore.MediaColumns.WIDTH);
            int heightCol = cursor.getColumnIndex(MediaStore.MediaColumns.HEIGHT);
            int relCol = cursor.getColumnIndex("relative_path");
            int trashedCol = cursor.getColumnIndex("is_trashed");
            int pendingCol = cursor.getColumnIndex("is_pending");
            int takenCol = cursor.getColumnIndex(isVideo ? MediaStore.Video.VideoColumns.DATE_TAKEN : MediaStore.Images.ImageColumns.DATE_TAKEN);
            int durCol = isVideo ? cursor.getColumnIndex(MediaStore.Video.VideoColumns.DURATION) : -1;

            while (cursor.moveToNext() && outFiles.length() < maxItems) {
                if (idCol < 0) continue;
                scanStats[0]++; // rawCandidates

                if ((trashedCol >= 0 && cursor.getInt(trashedCol) == 1)
                        || (pendingCol >= 0 && cursor.getInt(pendingCol) == 1)) {
                    scanStats[2]++; // excludedCacheOrTrashCount
                    continue;
                }

                long id = cursor.getLong(idCol);
                String dataPath = dataCol >= 0 ? cursor.getString(dataCol) : null;
                String relPath = relCol >= 0 ? cursor.getString(relCol) : null;

                String displayName = nameCol >= 0 ? cursor.getString(nameCol) : null;
                if ((displayName == null || displayName.trim().isEmpty()) && dataPath != null) {
                    int s = dataPath.lastIndexOf('/');
                    displayName = s >= 0 ? dataPath.substring(s + 1) : dataPath;
                }
                if (displayName == null || displayName.trim().isEmpty()) continue;
                if (displayName.startsWith(".pending-") || displayName.startsWith(".trashed-") || displayName.startsWith(".")) {
                    scanStats[2]++; // excludedCacheOrTrashCount
                    continue;
                }

                long size = sizeCol >= 0 ? cursor.getLong(sizeCol) : 0L;
                if (size <= 0) continue;

                String logicalPath = normalizeDeviceRelativeLogicalPath(
                        relPath,
                        dataPath,
                        isVideo ? "/Movies" : "/DCIM/Camera",
                        displayName
                );
                String lowerLogical = logicalPath.toLowerCase();
                String lowerData = dataPath != null ? dataPath.trim().replace('\\', '/').toLowerCase() : "";

                if (isSystemCacheOrJunkPath(lowerData) || isSystemCacheOrJunkPath(lowerLogical)) {
                    scanStats[2]++; // excludedCacheOrTrashCount
                    continue;
                }

                if (isMessagingAppMediaPath(lowerData) || isMessagingAppMediaPath(lowerLogical)) {
                    scanStats[3]++; // excludedMessagingCount (even if included, track count; if excluded, don't emit)
                    scanStats[4] += size; // excludedMessagingBytes
                    if (!includeMessagingMedia) {
                        continue;
                    }
                }

                Uri itemUri = ContentUris.withAppendedId(contentUri, id);
                String uriStr = itemUri.toString();
                if (!seenUris.add(uriStr) || !seenLogicalPaths.add(lowerLogical)) {
                    scanStats[1]++; // duplicatePathsRemoved
                    continue;
                }
                if (!lowerData.isEmpty()) {
                    seenAbsPaths.add(lowerData);
                }

                long modSec = modCol >= 0 ? cursor.getLong(modCol) : 0L;
                long modifiedAt = modSec > 0 ? modSec * 1000L : System.currentTimeMillis();
                long takenAt = (takenCol >= 0 && cursor.getLong(takenCol) > 0) ? cursor.getLong(takenCol) : modifiedAt;

                String mimeType = mimeCol >= 0 ? cursor.getString(mimeCol) : null;
                if (mimeType == null || mimeType.trim().isEmpty()) {
                    mimeType = isVideo ? "video/mp4" : "image/jpeg";
                }

                JSONObject item = new JSONObject();
                item.put("id", (isVideo ? "native_vid_" : "native_img_") + id);
                item.put("nativeUri", uriStr);
                item.put("name", displayName);
                item.put("path", logicalPath);
                item.put("size", size);
                item.put("modifiedAt", modifiedAt);
                item.put("takenAt", takenAt);
                item.put("mimeType", mimeType);
                item.put("category", "photos");
                if (widthCol >= 0 && cursor.getInt(widthCol) > 0) {
                    item.put("width", cursor.getInt(widthCol));
                }
                if (heightCol >= 0 && cursor.getInt(heightCol) > 0) {
                    item.put("height", cursor.getInt(heightCol));
                }
                if (durCol >= 0 && cursor.getLong(durCol) > 0) {
                    item.put("durationSeconds", Math.max(1L, Math.round(cursor.getLong(durCol) / 1000.0)));
                }
                outFiles.put(item);
            }
        } catch (Exception e) {
            Log.w(TAG, "queryMediaStoreTable error: " + e.getMessage());
        } finally {
            if (cursor != null) {
                try { cursor.close(); } catch (Exception ignored) {}
            }
        }
    }

    private void scanPublicDirectoryFiles(
            File dir,
            String baseFolderLabel,
            int depth,
            int maxDepth,
            int maxItems,
            long deadlineMs,
            Set<String> seenAbsPaths,
            Set<String> seenLogicalPaths,
            long[] scanStats,
            JSONArray outFiles
    ) {
        if (dir == null || depth > maxDepth || outFiles.length() >= maxItems || System.currentTimeMillis() > deadlineMs) {
            return;
        }
        if (!dir.exists() || !dir.isDirectory()) {
            return;
        }
        File[] children = dir.listFiles();
        if (children == null) return;
        for (File child : children) {
            if (outFiles.length() >= maxItems || System.currentTimeMillis() > deadlineMs) break;
            String name = child.getName();
            if (name == null || name.startsWith(".") || PERSIST_FOLDER_NAME.equalsIgnoreCase(name)) {
                if (name != null && name.startsWith(".")) {
                    scanStats[2]++;
                }
                continue;
            }
            if (child.isDirectory()) {
                String lowerDir = name.toLowerCase();
                if ("android".equals(lowerDir) || "cache".equals(lowerDir) || ".thumbnails".equals(lowerDir) || "trash".equals(lowerDir)) {
                    continue;
                }
                scanPublicDirectoryFiles(child, baseFolderLabel + "/" + name, depth + 1, maxDepth, maxItems, deadlineMs, seenAbsPaths, seenLogicalPaths, scanStats, outFiles);
            } else if (child.isFile()) {
                long fileLen = child.length();
                if (fileLen <= 0L) continue;
                try {
                    scanStats[0]++;
                    String abs = child.getAbsolutePath();
                    String canonicalAbs = abs.replace('\\', '/').toLowerCase();
                    String logicalPath = baseFolderLabel + "/" + name;
                    String canonicalLogical = logicalPath.toLowerCase();

                    if (!seenAbsPaths.add(canonicalAbs) || !seenLogicalPaths.add(canonicalLogical)) {
                        scanStats[1]++; // duplicatePathsRemoved
                        continue;
                    }

                    String ext = "";
                    int dot = name.lastIndexOf('.');
                    if (dot >= 0 && dot < name.length() - 1) {
                        ext = name.substring(dot + 1).toLowerCase();
                    }
                    String mime = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
                    if (mime == null || mime.isEmpty()) {
                        mime = "application/octet-stream";
                    }
                    JSONObject item = new JSONObject();
                    item.put("id", "native_fs_" + Math.abs(canonicalAbs.hashCode()) + "_" + fileLen);
                    item.put("nativeUri", abs);
                    item.put("name", name);
                    item.put("path", logicalPath);
                    item.put("size", fileLen);
                    item.put("modifiedAt", child.lastModified() > 0 ? child.lastModified() : System.currentTimeMillis());
                    item.put("mimeType", mime);
                    outFiles.put(item);
                } catch (Exception ignored) {}
            }
        }
    }

    private File getPublicPersistentFile() {
        File docsDir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOCUMENTS);
        File appFolder = new File(docsDir, PERSIST_FOLDER_NAME);
        return new File(appFolder, PERSIST_FILE_NAME);
    }

    private File getInternalPersistentFile() {
        return new File(getFilesDir(), PERSIST_FILE_NAME);
    }

    private boolean writeUtf8File(File target, String content) {
        if (target == null || content == null) return false;
        File parent = target.getParentFile();
        if (parent != null && !parent.exists() && !parent.mkdirs()) {
            return false;
        }
        File tmp = new File(parent, target.getName() + ".tmp");
        try (FileOutputStream fos = new FileOutputStream(tmp, false)) {
            fos.write(content.getBytes(StandardCharsets.UTF_8));
            fos.getFD().sync();
        } catch (Exception e) {
            Log.w(TAG, "Failed writing temp file " + target.getAbsolutePath() + ": " + e.getMessage());
            try { if (tmp.exists()) tmp.delete(); } catch (Exception ignored) {}
            return false;
        }
        if (target.exists()) {
            target.delete();
        }
        if (!tmp.renameTo(target)) {
            try (FileOutputStream fos = new FileOutputStream(target, false)) {
                fos.write(content.getBytes(StandardCharsets.UTF_8));
                fos.getFD().sync();
                tmp.delete();
                return true;
            } catch (Exception e) {
                Log.w(TAG, "Fallback write failed " + target.getAbsolutePath() + ": " + e.getMessage());
                return false;
            }
        }
        return true;
    }

    private String readUtf8File(File target) {
        if (target == null || !target.exists() || !target.isFile() || target.length() <= 0) {
            return null;
        }
        try (FileInputStream fis = new FileInputStream(target);
             ByteArrayOutputStream bos = new ByteArrayOutputStream()) {
            byte[] buf = new byte[16384];
            int read;
            while ((read = fis.read(buf)) != -1) {
                bos.write(buf, 0, read);
            }
            String text = new String(bos.toByteArray(), StandardCharsets.UTF_8).trim();
            return text.isEmpty() ? null : text;
        } catch (Exception e) {
            Log.w(TAG, "Could not read persistent file " + target.getAbsolutePath() + ": " + e.getMessage());
            return null;
        }
    }

    private SmbConfig buildSmbConfig(String dialectName) {
        SmbConfig.Builder builder = SmbConfig.builder()
                .withSecurityProvider(new BCSecurityProvider())
                .withAuthenticators(Collections.<Factory.Named<Authenticator>>singletonList(new NtlmAuthenticator.Factory()))
                .withMultiProtocolNegotiate(true)
                .withTimeout(15, TimeUnit.SECONDS)
                .withSoTimeout(25, TimeUnit.SECONDS);

        if ("SMB 2.1".equals(dialectName)) {
            builder.withDialects(SMB2Dialect.SMB_2_1, SMB2Dialect.SMB_2_0_2);
        } else if ("SMB 3.0".equals(dialectName)) {
            builder.withDialects(SMB2Dialect.SMB_3_0_2, SMB2Dialect.SMB_3_0, SMB2Dialect.SMB_2_1, SMB2Dialect.SMB_2_0_2);
        } else {
            builder.withDialects(SMB2Dialect.SMB_3_1_1, SMB2Dialect.SMB_3_0_2, SMB2Dialect.SMB_3_0, SMB2Dialect.SMB_2_1, SMB2Dialect.SMB_2_0_2);
        }
        return builder.build();
    }

    private List<AuthenticationContext> buildAuthCandidates(JSONObject cfg) {
        List<AuthenticationContext> candidates = new ArrayList<AuthenticationContext>();
        boolean isGuest = cfg.optBoolean("isGuest", false);
        if (isGuest) {
            candidates.add(AuthenticationContext.guest());
            return candidates;
        }
        String username = cfg.optString("username", "").trim();
        String password = cfg.optString("password", "");
        String domain = cfg.optString("domain", "").trim();

        int slashIdx = username.indexOf('\\');
        if (slashIdx > 0 && slashIdx < username.length() - 1 && (domain.isEmpty() || "WORKGROUP".equalsIgnoreCase(domain))) {
            domain = username.substring(0, slashIdx).trim();
            username = username.substring(slashIdx + 1).trim();
        }

        if (username.isEmpty() && password.isEmpty()) {
            candidates.add(AuthenticationContext.anonymous());
            return candidates;
        }

        candidates.add(new AuthenticationContext(username, password.toCharArray(), domain));

        if (domain.isEmpty() || "WORKGROUP".equalsIgnoreCase(domain)) {
            if (!domain.isEmpty()) {
                candidates.add(new AuthenticationContext(username, password.toCharArray(), ""));
            }
            if (username.contains("@") && !"MicrosoftAccount".equalsIgnoreCase(domain)) {
                candidates.add(new AuthenticationContext(username, password.toCharArray(), "MicrosoftAccount"));
            }
        }
        return candidates;
    }

    private boolean isLogonFailure(Exception e) {
        Throwable cur = e;
        while (cur != null) {
            String msg = cur.getMessage();
            if (msg != null && (msg.contains("STATUS_LOGON_FAILURE") || msg.contains("0xc000006d"))) {
                return true;
            }
            cur = cur.getCause();
        }
        return false;
    }

    private Object[] openAuthenticatedSmbSession(String dialect, String host, int port, JSONObject cfg) throws Exception {
        List<AuthenticationContext> candidates = buildAuthCandidates(cfg);
        Exception lastErr = null;
        for (int i = 0; i < candidates.size(); i++) {
            AuthenticationContext authCtx = candidates.get(i);
            SMBClient attemptClient = null;
            Connection attemptConn = null;
            try {
                attemptClient = new SMBClient(buildSmbConfig(dialect));
                attemptConn = attemptClient.connect(host, port);
                Session attemptSession = attemptConn.authenticate(authCtx);
                return new Object[]{ attemptClient, attemptConn, attemptSession };
            } catch (Exception ex) {
                try { if (attemptConn != null) attemptConn.close(); } catch (Exception ignored) {}
                try { if (attemptClient != null) attemptClient.close(); } catch (Exception ignored) {}
                lastErr = ex;
                if (!isLogonFailure(ex) || i == candidates.size() - 1) {
                    throw ex;
                }
                Log.w(TAG, "NTLM domain '" + authCtx.getDomain() + "' failed logon; trying next Windows domain candidate.");
            }
        }
        throw lastErr != null ? lastErr : new Exception("No authentication context available.");
    }

    private String toSmbBackslashPath(String rawPath) {
        if (rawPath == null) return "";
        String normalized = rawPath.trim().replace('/', '\\');
        while (normalized.contains("\\\\")) {
            normalized = normalized.replace("\\\\", "\\");
        }
        while (normalized.startsWith("\\")) {
            normalized = normalized.substring(1);
        }
        while (normalized.endsWith("\\")) {
            normalized = normalized.substring(0, normalized.length() - 1);
        }
        return normalized;
    }

    private String toForwardSlashPath(String rawPath) {
        return toSmbBackslashPath(rawPath).replace('\\', '/');
    }

    private String ensureRemoteDirectories(DiskShare share, String smbDirPath) {
        String clean = toSmbBackslashPath(smbDirPath);
        if (clean.isEmpty()) return "";
        String[] parts = clean.split("\\\\");
        StringBuilder current = new StringBuilder();
        String lastCreated = "";
        for (String part : parts) {
            if (part == null || part.isEmpty()) continue;
            if (current.length() > 0) current.append("\\");
            current.append(part);
            String step = current.toString();
            if (!share.folderExists(step)) {
                share.mkdir(step);
                lastCreated = step;
            }
        }
        return lastCreated;
    }

    private String bytesToHex(byte[] digest) {
        StringBuilder sb = new StringBuilder(digest.length * 2);
        for (byte b : digest) {
            int v = b & 0xff;
            if (v < 16) sb.append('0');
            sb.append(Integer.toHexString(v));
        }
        return sb.toString();
    }

    private void walkSmbDirectory(DiskShare share, String smbDir, int depth, int maxDepth, JSONArray outFiles) {
        if (depth > maxDepth) return;
        List<FileIdBothDirectoryInformation> entries;
        try {
            entries = share.list(smbDir);
        } catch (Exception e) {
            Log.w(TAG, "Skipping unreadable SMB dir '" + smbDir + "': " + e.getMessage());
            if (depth == 0) {
                throw new RuntimeException(e.getMessage() != null ? e.getMessage() : "Unable to list SMB folder", e);
            }
            return;
        }
        for (FileIdBothDirectoryInformation info : entries) {
            String name = info.getFileName();
            if (name == null || ".".equals(name) || "..".equals(name)) continue;
            boolean isDir = (info.getFileAttributes() & FileAttributes.FILE_ATTRIBUTE_DIRECTORY.getValue()) != 0;
            if (isDir) {
                String lowerName = name.toLowerCase();
                if ("#recycle".equals(lowerName)
                        || "$recycle.bin".equals(lowerName)
                        || "system volume information".equals(lowerName)
                        || ".@__thumb".equals(lowerName)
                        || ".streams".equals(lowerName)) {
                    continue;
                }
                String childSmb = smbDir.isEmpty() ? name : (smbDir + "\\" + name);
                walkSmbDirectory(share, childSmb, depth + 1, maxDepth, outFiles);
            } else {
                String childSmb = smbDir.isEmpty() ? name : (smbDir + "\\" + name);
                try {
                    JSONObject item = new JSONObject();
                    item.put("name", name);
                    item.put("smbPath", childSmb);
                    item.put("path", childSmb.replace('\\', '/'));
                    item.put("size", info.getEndOfFile());
                    item.put("modifiedAt", info.getLastWriteTime() != null ? info.getLastWriteTime().toEpochMillis() : System.currentTimeMillis());
                    item.put("isDirectory", false);
                    outFiles.put(item);
                } catch (Exception ignored) {}
            }
        }
    }

    private String formatSmbException(Exception e, String host, int port, String shareName) {
        String msg = e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName();
        if (isLogonFailure(e)) {
            return "SMB error on \\\\" + host + ":" + port + "\\" + shareName + ": " + msg
                + " (Verify username/password; for Windows Microsoft Account logins use your Microsoft Account password rather than Windows Hello PIN and leave Domain blank or MicrosoftAccount.)";
        }
        return "SMB error on \\\\" + host + ":" + port + "\\" + shareName + ": " + msg;
    }

    private void dispatchAsyncJsResult(final String callId, final String payloadJson) {
        if (isFinishing()) return;
        if (Build.VERSION.SDK_INT >= 17 && isDestroyed()) return;
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                try {
                    if (mWebView == null || isFinishing()) return;
                    if (Build.VERSION.SDK_INT >= 17 && isDestroyed()) return;
                    String js = "window.__handleAndroidAsyncResult && window.__handleAndroidAsyncResult("
                            + JSONObject.quote(callId) + "," + JSONObject.quote(payloadJson) + ");";
                    if (Build.VERSION.SDK_INT >= 19) {
                        mWebView.evaluateJavascript(js, null);
                    } else {
                        mWebView.loadUrl("javascript:" + js);
                    }
                } catch (Exception e) {
                    Log.w(TAG, "dispatchAsyncJsResult error: " + e.getMessage());
                }
            }
        });
    }

    public class AndroidBridge {
        @JavascriptInterface
        public void invokeAsync(final String callId, final String method, final String argsJson) {
            final AndroidBridge self = this;
            ExecutorService executor = ("scanNativeDeviceMedia".equals(method) || "scanNativeDeviceMediaScoped".equals(method)) ? mScanExecutor : mAsyncExecutor;
            try {
                executor.execute(new Runnable() {
                    @Override
                    public void run() {
                        JSONObject envelope = new JSONObject();
                        try {
                            JSONArray args = (argsJson != null && !argsJson.trim().isEmpty())
                                    ? new JSONArray(argsJson)
                                    : new JSONArray();
                            String raw;
                            if ("scanNativeDeviceMedia".equals(method)) {
                                raw = self.scanNativeDeviceMedia(args.optString(0, "all"), args.optInt(1, 5000));
                            } else if ("scanNativeDeviceMediaScoped".equals(method)) {
                                raw = self.scanNativeDeviceMediaScoped(args.optString(0, "all"), args.optInt(1, 5000), args.optBoolean(2, false));
                            } else if ("computeNativeFileSha256".equals(method)) {
                                raw = self.computeNativeFileSha256(args.optString(0, ""));
                            } else if ("deleteNativeDeviceFile".equals(method)) {
                                raw = self.deleteNativeDeviceFile(args.optString(0, ""));
                            } else if ("getDeviceStorageInfo".equals(method)) {
                                raw = self.getDeviceStorageInfo();
                            } else if ("getMediaPermissionStatus".equals(method)) {
                                raw = self.getMediaPermissionStatus();
                            } else if ("getTailscaleStatus".equals(method)) {
                                raw = self.getTailscaleStatus();
                            } else if ("connectTailscale".equals(method)) {
                                raw = self.connectTailscale(args.optString(0, ""), args.optInt(1, 445), args.optInt(2, 15000));
                            } else if ("disconnectTailscale".equals(method)) {
                                raw = self.disconnectTailscale();
                            } else if ("getNotificationPermissionStatus".equals(method)) {
                                raw = self.getNotificationPermissionStatus();
                            } else if ("postSyncNotification".equals(method)) {
                                raw = self.postSyncNotification(args.optString(0, "{}"));
                            } else if ("probeHostReachability".equals(method)) {
                                raw = self.probeHostReachability(args.optString(0, ""), args.optInt(1, 445));
                            } else if ("testSmbShare".equals(method)) {
                                raw = self.testSmbShare(args.optString(0, "{}"));
                            } else if ("smbListRemoteFiles".equals(method)) {
                                raw = self.smbListRemoteFiles(args.optString(0, "{}"), args.optString(1, "/"), args.optInt(2, 5));
                            } else if ("smbBeginUpload".equals(method)) {
                                raw = self.smbBeginUpload(args.optString(0, ""), args.optLong(1, 0L));
                            } else if ("smbAppendUploadChunk".equals(method)) {
                                raw = self.smbAppendUploadChunk(args.optString(0, ""), args.optString(1, ""));
                            } else if ("smbCommitUpload".equals(method)) {
                                raw = self.smbCommitUpload(args.optString(0, ""), args.optString(1, "{}"), args.optString(2, ""), args.optString(3, ""));
                            } else if ("smbUploadNativeFile".equals(method)) {
                                raw = self.smbUploadNativeFile(args.optString(0, "{}"), args.optString(1, ""), args.optString(2, ""), args.optString(3, ""));
                            } else if ("smbDeleteRemoteFile".equals(method)) {
                                raw = self.smbDeleteRemoteFile(args.optString(0, "{}"), args.optString(1, ""));
                            } else if ("smbDownloadRemoteFile".equals(method)) {
                                raw = self.smbDownloadRemoteFile(args.optString(0, "{}"), args.optString(1, ""), args.optLong(2, 25L * 1024L * 1024L));
                            } else if ("smbComputeRemoteFileSha256".equals(method)) {
                                raw = self.smbComputeRemoteFileSha256(args.optString(0, "{}"), args.optString(1, ""));
                            } else if ("fetchUrlText".equals(method)) {
                                raw = self.fetchUrlText(args.optString(0, ""));
                            } else if ("downloadAndInstallApkUpdate".equals(method)) {
                                raw = self.downloadAndInstallApkUpdate(args.optString(0, ""), args.optString(1, "SMB_SyncPro_update.apk"));
                            } else if ("loadPersistentConfig".equals(method)) {
                                raw = self.loadPersistentConfig();
                            } else if ("savePersistentConfig".equals(method)) {
                                raw = self.savePersistentConfig(args.optString(0, ""));
                            } else if ("getPersistentStorageInfo".equals(method)) {
                                raw = self.getPersistentStorageInfo();
                            } else if ("getPhoneBackupPermissionStatus".equals(method)) {
                                raw = self.getPhoneBackupPermissionStatus();
                            } else if ("exportPhoneSystemSnapshotToSmb".equals(method)) {
                                raw = self.exportPhoneSystemSnapshotToSmb(args.optString(0, "{}"), args.optString(1, ""), args.optString(2, "{}"));
                            } else if ("smbRestoreFileToPhone".equals(method)) {
                                raw = self.smbRestoreFileToPhone(args.optString(0, "{}"), args.optString(1, ""), args.optString(2, ""), args.optString(3, "skip"), args.optString(4, ""));
                            } else if ("smbReadRemoteTextFile".equals(method)) {
                                raw = self.smbReadRemoteTextFile(args.optString(0, "{}"), args.optString(1, ""), args.optLong(2, 50L * 1024L * 1024L));
                            } else if ("restorePhoneSystemSnapshotFromSmb".equals(method)) {
                                raw = self.restorePhoneSystemSnapshotFromSmb(args.optString(0, "{}"), args.optString(1, ""), args.optString(2, "{}"));
                            } else {
                                envelope.put("ok", false);
                                envelope.put("error", "Unknown async bridge method: " + method);
                                dispatchAsyncJsResult(callId, envelope.toString());
                                return;
                            }
                            envelope.put("ok", true);
                            envelope.put("raw", raw != null ? raw : "");
                        } catch (Throwable t) {
                            try {
                                envelope.put("ok", false);
                                envelope.put("error", t.getMessage() != null ? t.getMessage() : t.getClass().getSimpleName());
                            } catch (Exception ignored) {}
                        }
                        dispatchAsyncJsResult(callId, envelope.toString());
                    }
                });
            } catch (Throwable rejectErr) {
                try {
                    JSONObject errEnv = new JSONObject();
                    errEnv.put("ok", false);
                    errEnv.put("error", rejectErr.getMessage() != null ? rejectErr.getMessage() : "Executor rejected async task.");
                    dispatchAsyncJsResult(callId, errEnv.toString());
                } catch (Exception ignored) {}
            }
        }
        @JavascriptInterface
        public String getDeviceStorageInfo() {
            try {
                File path = Environment.getDataDirectory();
                StatFs stat = new StatFs(path.getPath());
                long blockSize = stat.getBlockSizeLong();
                long totalBlocks = stat.getBlockCountLong();
                long availableBlocks = stat.getAvailableBlocksLong();
                long totalBytes = totalBlocks * blockSize;
                long freeBytes = availableBlocks * blockSize;
                long usedBytes = totalBytes - freeBytes;
                JSONObject obj = new JSONObject();
                obj.put("totalBytes", totalBytes);
                obj.put("freeBytes", freeBytes);
                obj.put("usedBytes", usedBytes);
                obj.put("isRealDevice", true);
                return obj.toString();
            } catch (Exception e) {
                Log.e(TAG, "Error calculating storage: " + e.getMessage());
                return "{}";
            }
        }

        @JavascriptInterface
        public boolean isNativeAndroid() {
            return true;
        }

        @JavascriptInterface
        public String getInstalledAppVersion() {
            JSONObject obj = new JSONObject();
            try {
                PackageInfo info = getPackageManager().getPackageInfo(
                        getPackageName(),
                        PackageManager.GET_SIGNATURES
                );
                obj.put("versionName", info.versionName != null ? info.versionName : "__FALLBACK_VERSION_NAME__");
                obj.put("versionCode", info.versionCode);
                if (info.signatures != null && info.signatures.length > 0 && info.signatures[0] != null) {
                    MessageDigest md = MessageDigest.getInstance("SHA-256");
                    byte[] digest = md.digest(info.signatures[0].toByteArray());
                    StringBuilder hex = new StringBuilder();
                    for (byte b : digest) {
                        hex.append(String.format("%02x", b & 0xff));
                    }
                    obj.put("signingCertSha256", hex.toString());
                }
            } catch (Exception e) {
                try {
                    obj.put("versionName", "__FALLBACK_VERSION_NAME__");
                    obj.put("versionCode", __FALLBACK_VERSION_CODE__);
                } catch (Exception ignored) {}
            }
            return obj.toString();
        }

        @JavascriptInterface
        public String getAndroidKeystoreStatus() {
            JSONObject obj = new JSONObject();
            try {
                if (Build.VERSION.SDK_INT < 23) {
                    obj.put("supported", false);
                    obj.put("enrolled", false);
                    obj.put("hardwareBacked", false);
                    return obj.toString();
                }
                return KeystoreVaultHelper.getStatus(MainActivity.this).toString();
            } catch (Exception e) {
                try {
                    obj.put("supported", Build.VERSION.SDK_INT >= 23);
                    obj.put("enrolled", false);
                    obj.put("hardwareBacked", false);
                    obj.put("error", e.getMessage());
                } catch (Exception ignored) {}
                return obj.toString();
            }
        }

        @JavascriptInterface
        public String keystoreSealMasterKey(String masterKeyBase64) {
            JSONObject obj = new JSONObject();
            try {
                if (Build.VERSION.SDK_INT < 23) {
                    obj.put("success", false);
                    obj.put("error", "Android Keystore AES-GCM requires Android 6.0 (API 23) or higher.");
                    return obj.toString();
                }
                return KeystoreVaultHelper.sealMasterKey(MainActivity.this, masterKeyBase64).toString();
            } catch (Exception e) {
                try {
                    obj.put("success", false);
                    obj.put("error", e.getMessage() != null ? e.getMessage() : "Failed sealing vault key in Android Keystore.");
                } catch (Exception ignored) {}
                return obj.toString();
            }
        }

        @JavascriptInterface
        public String keystoreUnsealMasterKey() {
            JSONObject obj = new JSONObject();
            try {
                if (Build.VERSION.SDK_INT < 23) {
                    obj.put("success", false);
                    obj.put("error", "Android Keystore AES-GCM requires Android 6.0 (API 23) or higher.");
                    return obj.toString();
                }
                return KeystoreVaultHelper.unsealMasterKey(MainActivity.this).toString();
            } catch (Exception e) {
                try {
                    obj.put("success", false);
                    obj.put("error", e.getMessage() != null ? e.getMessage() : "Failed unsealing vault key from Android Keystore.");
                } catch (Exception ignored) {}
                return obj.toString();
            }
        }

        @JavascriptInterface
        public String keystoreClearMasterKey() {
            JSONObject obj = new JSONObject();
            try {
                if (Build.VERSION.SDK_INT < 23) {
                    obj.put("success", true);
                    return obj.toString();
                }
                return KeystoreVaultHelper.clearSealedKey(MainActivity.this).toString();
            } catch (Exception e) {
                try {
                    obj.put("success", false);
                    obj.put("error", e.getMessage() != null ? e.getMessage() : "Failed clearing Android Keystore entry.");
                } catch (Exception ignored) {}
                return obj.toString();
            }
        }

        @JavascriptInterface
        public String getMediaPermissionStatus() {
            JSONObject obj = new JSONObject();
            try {
                obj.put("granted", hasMediaReadPermission());
                obj.put("sdkInt", Build.VERSION.SDK_INT);
            } catch (Exception ignored) {}
            return obj.toString();
        }

        @JavascriptInterface
        public void requestMediaPermission() {
            if (!hasMediaReadPermission()) {
                requestRuntimeMediaAndStoragePermissions();
            }
        }

        @JavascriptInterface
        public String scanNativeDeviceMedia(String categoryFilter, int maxItems) {
            return scanNativeDeviceMediaScoped(categoryFilter, maxItems, false);
        }

        @JavascriptInterface
        public String scanNativeDeviceMediaScoped(String categoryFilter, int maxItems, boolean includeMessagingMedia) {
            JSONObject out = new JSONObject();
            JSONArray files = new JSONArray();
            try {
                boolean permGranted = hasMediaReadPermission();
                out.put("permissionGranted", permGranted);
                int cap = maxItems > 0 ? Math.min(maxItems, 10000) : 5000;
                String cat = categoryFilter != null ? categoryFilter.trim().toLowerCase() : "all";
                boolean includePhotosAndVideos = "all".equals(cat) || "photos".equals(cat) || "custom".equals(cat) || cat.isEmpty();
                boolean includeDocsAndFiles = "all".equals(cat) || "documents".equals(cat) || "backup".equals(cat) || "custom".equals(cat);

                Set<String> seenUris = new HashSet<String>();
                Set<String> seenLogicalPaths = new HashSet<String>();
                Set<String> seenAbsPaths = new HashSet<String>();
                // [0]=rawCandidates, [1]=duplicatePathsRemoved, [2]=excludedCacheOrTrashCount, [3]=excludedMessagingCount, [4]=excludedMessagingBytes
                long[] scanStats = new long[5];

                if (permGranted && includePhotosAndVideos) {
                    int imageCap = Math.max(500, (cap * 7) / 10);
                    queryMediaStoreTable(
                            MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
                            false,
                            imageCap,
                            includeMessagingMedia,
                            seenUris,
                            seenLogicalPaths,
                            seenAbsPaths,
                            scanStats,
                            files
                    );
                    queryMediaStoreTable(
                            MediaStore.Video.Media.EXTERNAL_CONTENT_URI,
                            true,
                            cap,
                            includeMessagingMedia,
                            seenUris,
                            seenLogicalPaths,
                            seenAbsPaths,
                            scanStats,
                            files
                    );
                }
                if (includeDocsAndFiles) {
                    int docsCap = files.length() + 1000;
                    int downloadsCap = docsCap + 1000;
                    long fsDeadlineMs = System.currentTimeMillis() + 4000L;
                    scanPublicDirectoryFiles(
                            Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOCUMENTS),
                            "/Documents",
                            0,
                            4,
                            docsCap,
                            fsDeadlineMs,
                            seenAbsPaths,
                            seenLogicalPaths,
                            scanStats,
                            files
                    );
                    scanPublicDirectoryFiles(
                            Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS),
                            "/Download",
                            0,
                            3,
                            downloadsCap,
                            fsDeadlineMs,
                            seenAbsPaths,
                            seenLogicalPaths,
                            scanStats,
                            files
                    );
                }

                JSONObject statsObj = new JSONObject();
                statsObj.put("rawCandidates", scanStats[0]);
                statsObj.put("duplicatePathsRemoved", scanStats[1]);
                statsObj.put("excludedCacheOrTrashCount", scanStats[2]);
                statsObj.put("excludedMessagingCount", scanStats[3]);
                statsObj.put("excludedMessagingBytes", scanStats[4]);
                statsObj.put("includeMessagingMedia", includeMessagingMedia);

                out.put("success", true);
                out.put("count", files.length());
                out.put("files", files);
                out.put("stats", statsObj);
            } catch (Exception e) {
                Log.w(TAG, "scanNativeDeviceMediaScoped error: " + e.getMessage());
                try {
                    out.put("success", false);
                    out.put("permissionGranted", hasMediaReadPermission());
                    out.put("files", new JSONArray());
                    out.put("error", e.getMessage() != null ? e.getMessage() : "Device media scan failed.");
                } catch (Exception ignored) {}
            }
            return out.toString();
        }

        @JavascriptInterface
        public String computeNativeFileSha256(String sourceRef) {
            JSONObject out = new JSONObject();
            try {
                MessageDigest md = MessageDigest.getInstance("SHA-256");
                long total = 0L;
                try (InputStream in = new BufferedInputStream(openNativeSourceStream(sourceRef))) {
                    byte[] buf = new byte[64 * 1024];
                    int read;
                    while ((read = in.read(buf)) != -1) {
                        md.update(buf, 0, read);
                        total += read;
                    }
                }
                out.put("success", true);
                out.put("checksum", bytesToHex(md.digest()));
                out.put("size", total);
            } catch (Exception e) {
                try {
                    out.put("success", false);
                    out.put("error", e.getMessage() != null ? e.getMessage() : "Native SHA-256 hash failed.");
                } catch (Exception ignored) {}
            }
            return out.toString();
        }

        @JavascriptInterface
        public String deleteNativeDeviceFile(String sourceRef) {
            return deleteNativeFileInternal(sourceRef).toString();
        }

        @JavascriptInterface
        public String getAllFilesAccessStatus() {
            JSONObject obj = new JSONObject();
            try {
                obj.put("granted", isAllFilesAccessGranted());
                obj.put("sdkInt", Build.VERSION.SDK_INT);
            } catch (Exception ignored) {}
            return obj.toString();
        }

        @JavascriptInterface
        public boolean requestAllFilesAccessPermission() {
            if (Build.VERSION.SDK_INT < 30) {
                requestStoragePermission();
                return true;
            }
            try {
                Intent intent = new Intent("android.settings.MANAGE_APP_ALL_FILES_ACCESS_PERMISSION");
                intent.setData(Uri.parse("package:" + getPackageName()));
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(intent);
                return true;
            } catch (Exception e) {
                try {
                    Intent fallback = new Intent("android.settings.MANAGE_ALL_FILES_ACCESS_PERMISSION");
                    fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(fallback);
                    return true;
                } catch (Exception ignored) {
                    return false;
                }
            }
        }

        @JavascriptInterface
        public String fetchUrlText(String targetUrl) {
            JSONObject out = new JSONObject();
            HttpURLConnection conn = null;
            try {
                if (targetUrl == null || !targetUrl.trim().toLowerCase().startsWith("https://")) {
                    out.put("ok", false);
                    out.put("status", 0);
                    out.put("error", "Only HTTPS update manifest URLs are permitted.");
                    return out.toString();
                }

                String currentUrl = targetUrl.trim();
                int status = 0;
                for (int hop = 0; hop < 6; hop++) {
                    URL url = new URL(currentUrl);
                    conn = (HttpURLConnection) url.openConnection();
                    conn.setInstanceFollowRedirects(false);
                    conn.setConnectTimeout(10000);
                    conn.setReadTimeout(12000);
                    conn.setRequestProperty("User-Agent", "SMB-SyncPro-Android");
                    conn.setRequestProperty("Accept", "application/json, text/plain, */*");
                    conn.setRequestProperty("Cache-Control", "no-cache");
                    status = conn.getResponseCode();
                    if (status == 301 || status == 302 || status == 303 || status == 307 || status == 308) {
                        String location = conn.getHeaderField("Location");
                        conn.disconnect();
                        conn = null;
                        if (location == null || location.trim().isEmpty()) {
                            throw new Exception("Redirect returned without a target URL.");
                        }
                        if (!location.trim().toLowerCase().startsWith("https://")) {
                            throw new Exception("Refused non-HTTPS redirect during manifest fetch.");
                        }
                        currentUrl = location.trim();
                        continue;
                    }
                    break;
                }

                if (conn == null) {
                    throw new Exception("Too many HTTP redirects while fetching update manifest.");
                }

                InputStream stream = (status >= 200 && status < 300) ? conn.getInputStream() : conn.getErrorStream();
                ByteArrayOutputStream bos = new ByteArrayOutputStream();
                if (stream != null) {
                    try (InputStream in = new BufferedInputStream(stream)) {
                        byte[] buf = new byte[8192];
                        int read;
                        int total = 0;
                        while ((read = in.read(buf)) != -1) {
                            total += read;
                            if (total > 262144) {
                                throw new Exception("Update manifest exceeded 256 KB limit.");
                            }
                            bos.write(buf, 0, read);
                        }
                    }
                }

                String body = new String(bos.toByteArray(), StandardCharsets.UTF_8);
                out.put("ok", status >= 200 && status < 300);
                out.put("status", status);
                out.put("body", body);
                if (status < 200 || status >= 300) {
                    out.put("error", "HTTP " + status);
                }
            } catch (Exception e) {
                try {
                    out.put("ok", false);
                    out.put("status", 0);
                    out.put("error", e.getMessage() != null ? e.getMessage() : "Network request failed.");
                } catch (Exception ignored) {}
            } finally {
                if (conn != null) {
                    try { conn.disconnect(); } catch (Exception ignored) {}
                }
            }
            return out.toString();
        }

        @JavascriptInterface
        public String downloadAndInstallApkUpdate(String apkUrl, String fileName) {
            JSONObject out = new JSONObject();
            HttpURLConnection conn = null;
            try {
                if (apkUrl == null || !apkUrl.trim().toLowerCase().startsWith("https://")) {
                    out.put("success", false);
                    out.put("error", "Only HTTPS APK download URLs are permitted.");
                    return out.toString();
                }

                if (Build.VERSION.SDK_INT >= 26) {
                    try {
                        Method canInstallMethod = PackageManager.class.getMethod("canRequestPackageInstalls");
                        Object allowedObj = canInstallMethod.invoke(getPackageManager());
                        if (allowedObj instanceof Boolean && !((Boolean) allowedObj).booleanValue()) {
                            Intent settingsIntent = new Intent(
                                    "android.settings.MANAGE_UNKNOWN_APP_SOURCES",
                                    Uri.parse("package:" + getPackageName())
                            );
                            settingsIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                            startActivity(settingsIntent);
                            out.put("success", false);
                            out.put("needsInstallPermission", true);
                            out.put("message", "Enable 'Allow from this source' in Android Settings, then return and tap Install Update.");
                            return out.toString();
                        }
                    } catch (Exception permEx) {
                        Log.w(TAG, "Package install permission check skipped: " + permEx.getMessage());
                    }
                }

                String cleanName = (fileName != null ? fileName : "SMB_SyncPro_update.apk")
                        .replaceAll("[^a-zA-Z0-9._-]", "_");
                if (!cleanName.toLowerCase().endsWith(".apk")) {
                    cleanName = cleanName + ".apk";
                }

                File updatesDir = new File(getCacheDir(), "updates");
                if (!updatesDir.exists()) {
                    updatesDir.mkdirs();
                }
                File targetApk = new File(updatesDir, cleanName);
                File tmpApk = new File(updatesDir, cleanName + ".part");

                String currentUrl = apkUrl.trim();
                for (int hop = 0; hop < 6; hop++) {
                    URL url = new URL(currentUrl);
                    conn = (HttpURLConnection) url.openConnection();
                    conn.setInstanceFollowRedirects(false);
                    conn.setConnectTimeout(15000);
                    conn.setReadTimeout(60000);
                    conn.setRequestProperty("User-Agent", "SMB-SyncPro-Android");
                    conn.setRequestProperty("Accept", "application/octet-stream");
                    conn.setRequestProperty("Cache-Control", "no-cache");
                    int code = conn.getResponseCode();
                    if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                        String location = conn.getHeaderField("Location");
                        conn.disconnect();
                        conn = null;
                        if (location == null || location.trim().isEmpty()) {
                            throw new Exception("Redirect returned without a target URL.");
                        }
                        if (!location.trim().toLowerCase().startsWith("https://")) {
                            throw new Exception("Refused non-HTTPS redirect during APK download.");
                        }
                        currentUrl = location.trim();
                        continue;
                    }
                    if (code < 200 || code >= 300) {
                        throw new Exception("APK download failed with HTTP " + code);
                    }
                    break;
                }

                if (conn == null) {
                    throw new Exception("Too many HTTP redirects while downloading APK.");
                }

                try (InputStream in = new BufferedInputStream(conn.getInputStream());
                     FileOutputStream fos = new FileOutputStream(tmpApk, false)) {
                    byte[] buf = new byte[32 * 1024];
                    int read;
                    while ((read = in.read(buf)) != -1) {
                        fos.write(buf, 0, read);
                    }
                    fos.getFD().sync();
                }

                if (tmpApk.length() < 100 * 1024) {
                    tmpApk.delete();
                    throw new Exception("Downloaded file is too small to be a valid APK package.");
                }
                try (FileInputStream checkIn = new FileInputStream(tmpApk)) {
                    int b0 = checkIn.read();
                    int b1 = checkIn.read();
                    if (b0 != 0x50 || b1 != 0x4b) {
                        tmpApk.delete();
                        throw new Exception("Downloaded asset is not a valid APK/ZIP archive.");
                    }
                }

                if (targetApk.exists()) {
                    targetApk.delete();
                }
                if (!tmpApk.renameTo(targetApk)) {
                    throw new Exception("Failed to stage APK file for installation.");
                }

                Uri contentUri = Uri.parse("content://com.smbsyncpro.backup.fileprovider/updates/" + Uri.encode(cleanName));
                Intent installIntent = new Intent(Intent.ACTION_VIEW);
                installIntent.setDataAndType(contentUri, "application/vnd.android.package-archive");
                installIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                startActivity(installIntent);

                out.put("success", true);
                out.put("message", "APK downloaded. Confirm 'Update' in the Android installer dialog.");
            } catch (Exception e) {
                Log.e(TAG, "downloadAndInstallApkUpdate failed: " + e.getMessage());
                try {
                    out.put("success", false);
                    out.put("error", e.getMessage() != null ? e.getMessage() : "APK update download failed.");
                } catch (Exception ignored) {}
            } finally {
                if (conn != null) {
                    try { conn.disconnect(); } catch (Exception ignored) {}
                }
            }
            return out.toString();
        }

        @JavascriptInterface
        public boolean isWifiConnected() {
            try {
                ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
                NetworkInfo active = cm.getActiveNetworkInfo();
                return active != null && active.isConnected() && active.getType() == ConnectivityManager.TYPE_WIFI;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean isCharging() {
            try {
                IntentFilter ifilter = new IntentFilter(Intent.ACTION_BATTERY_CHANGED);
                Intent batteryStatus = registerReceiver(null, ifilter);
                if (batteryStatus == null) return false;
                int status = batteryStatus.getIntExtra(BatteryManager.EXTRA_STATUS, -1);
                return status == BatteryManager.BATTERY_STATUS_CHARGING || status == BatteryManager.BATTERY_STATUS_FULL;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public String probeHostReachability(String host, int port) {
            long start = System.currentTimeMillis();
            Socket socket = null;
            JSONObject obj = new JSONObject();
            try {
                if (port <= 0) port = 445;
                socket = new Socket();
                SocketAddress endpoint = new InetSocketAddress(host, port);
                socket.connect(endpoint, 2500);
                long latency = System.currentTimeMillis() - start;
                obj.put("reachable", true);
                obj.put("latencyMs", latency);
            } catch (Exception e) {
                long latency = System.currentTimeMillis() - start;
                String errorMsg = e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName();
                try {
                    obj.put("reachable", false);
                    obj.put("latencyMs", latency);
                    obj.put("error", "Target SMB host " + host + ":" + port + " unreachable (" + errorMsg + "). Check Tailscale VPN or Wi-Fi.");
                } catch (Exception ignored) {}
            } finally {
                if (socket != null) {
                    try { socket.close(); } catch (Exception ignored) {}
                }
            }
            return obj.toString();
        }

        private boolean isTailscalePackageInstalled() {
            try {
                getPackageManager().getPackageInfo("com.tailscale.ipn", 0);
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        private boolean isTcpHostReachable(String host, int port, int timeoutMs) {
            if (host == null || host.trim().isEmpty()) return true;
            Socket socket = null;
            try {
                socket = new Socket();
                socket.connect(new InetSocketAddress(host.trim(), port > 0 ? port : 445), timeoutMs);
                return true;
            } catch (Exception e) {
                return false;
            } finally {
                if (socket != null) {
                    try { socket.close(); } catch (Exception ignored) {}
                }
            }
        }

        private JSONObject readTailscaleSnapshot() {
            JSONObject obj = new JSONObject();
            boolean installed = isTailscalePackageInstalled();
            boolean vpnActive = false;
            boolean tailscaleCgnatActive = false;
            String tailscaleIp = "";

            try {
                ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
                if (cm != null && Build.VERSION.SDK_INT >= 21) {
                    Network[] networks = cm.getAllNetworks();
                    if (networks != null) {
                        for (Network net : networks) {
                            NetworkCapabilities caps = cm.getNetworkCapabilities(net);
                            if (caps != null && caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) {
                                vpnActive = true;
                                break;
                            }
                        }
                    }
                }
            } catch (Exception ignored) {}

            try {
                Enumeration<NetworkInterface> interfaces = NetworkInterface.getNetworkInterfaces();
                if (interfaces != null) {
                    while (interfaces.hasMoreElements()) {
                        NetworkInterface nif = interfaces.nextElement();
                        if (!nif.isUp() || nif.isLoopback()) continue;
                        Enumeration<InetAddress> addrs = nif.getInetAddresses();
                        while (addrs.hasMoreElements()) {
                            InetAddress addr = addrs.nextElement();
                            if (addr instanceof Inet4Address) {
                                byte[] b = addr.getAddress();
                                int b0 = b[0] & 0xFF;
                                int b1 = b[1] & 0xFF;
                                if (b0 == 100 && b1 >= 64 && b1 <= 127) {
                                    tailscaleCgnatActive = true;
                                    tailscaleIp = addr.getHostAddress();
                                    break;
                                }
                            } else {
                                String hostAddr = addr.getHostAddress();
                                if (hostAddr != null && hostAddr.toLowerCase().startsWith("fd7a:115c:a1e0:")) {
                                    tailscaleCgnatActive = true;
                                    if (tailscaleIp.isEmpty()) tailscaleIp = hostAddr;
                                }
                            }
                        }
                        if (tailscaleCgnatActive) break;
                    }
                }
            } catch (Exception ignored) {}

            boolean tunnelActive = tailscaleCgnatActive || vpnActive;
            try {
                obj.put("isNative", true);
                obj.put("installed", installed);
                obj.put("tunnelActive", tunnelActive);
                obj.put("vpnActive", vpnActive);
                obj.put("tailscaleCgnatActive", tailscaleCgnatActive);
                obj.put("tailscaleIp", tailscaleIp);
            } catch (Exception ignored) {}
            return obj;
        }

        private void sendTailscaleVpnBroadcast(String actionName) {
            Intent intent = new Intent(actionName);
            intent.setPackage("com.tailscale.ipn");
            intent.setClassName("com.tailscale.ipn", "com.tailscale.ipn.IPNReceiver");
            intent.addFlags(Intent.FLAG_INCLUDE_STOPPED_PACKAGES);
            sendBroadcast(intent);
        }

        @JavascriptInterface
        public String getTailscaleStatus() {
            return readTailscaleSnapshot().toString();
        }

        @JavascriptInterface
        public String connectTailscale(String probeHost, int probePort, int timeoutMs) {
            JSONObject out = new JSONObject();
            long start = System.currentTimeMillis();
            int maxWait = timeoutMs > 0 ? Math.min(timeoutMs, 25000) : 15000;
            String targetHost = probeHost != null ? probeHost.trim() : "";
            int targetPort = probePort > 0 ? probePort : 445;

            try {
                JSONObject initial = readTailscaleSnapshot();
                boolean installed = initial.optBoolean("installed", false);
                boolean alreadyTunnel = initial.optBoolean("tunnelActive", false);
                String initialIp = initial.optString("tailscaleIp", "");

                if (alreadyTunnel) {
                    boolean reachable = targetHost.isEmpty() || isTcpHostReachable(targetHost, targetPort, 1500);
                    if (reachable) {
                        out.put("success", true);
                        out.put("installed", installed);
                        out.put("alreadyActive", true);
                        out.put("startedIntent", false);
                        out.put("tunnelActive", true);
                        out.put("hostReachable", true);
                        out.put("tailscaleIp", initialIp);
                        out.put("waitedMs", System.currentTimeMillis() - start);
                        return out.toString();
                    }
                }

                if (!installed) {
                    out.put("success", false);
                    out.put("installed", false);
                    out.put("alreadyActive", false);
                    out.put("startedIntent", false);
                    out.put("tunnelActive", false);
                    out.put("error", "Tailscale app (com.tailscale.ipn) is not installed on this device.");
                    return out.toString();
                }

                sendTailscaleVpnBroadcast("com.tailscale.ipn.CONNECT_VPN");
                boolean rebroadcasted = false;
                boolean tunnelUp = false;
                boolean hostUp = false;
                String activeIp = initialIp;

                while (System.currentTimeMillis() - start < maxWait) {
                    try {
                        Thread.sleep(500);
                    } catch (InterruptedException ie) {
                        break;
                    }
                    long elapsed = System.currentTimeMillis() - start;
                    JSONObject snap = readTailscaleSnapshot();
                    tunnelUp = snap.optBoolean("tunnelActive", false);
                    activeIp = snap.optString("tailscaleIp", "");

                    if (!tunnelUp && !rebroadcasted && elapsed >= 4000) {
                        rebroadcasted = true;
                        sendTailscaleVpnBroadcast("com.tailscale.ipn.CONNECT_VPN");
                    }

                    if (tunnelUp) {
                        if (targetHost.isEmpty()) {
                            try { Thread.sleep(500); } catch (InterruptedException ignored) {}
                            hostUp = true;
                            break;
                        } else if (isTcpHostReachable(targetHost, targetPort, 1200)) {
                            hostUp = true;
                            break;
                        }
                    }
                }

                long waited = System.currentTimeMillis() - start;
                if (tunnelUp && (hostUp || targetHost.isEmpty())) {
                    out.put("success", true);
                    out.put("installed", true);
                    out.put("alreadyActive", false);
                    out.put("startedIntent", true);
                    out.put("tunnelActive", true);
                    out.put("hostReachable", true);
                    out.put("tailscaleIp", activeIp);
                    out.put("waitedMs", waited);
                } else {
                    out.put("success", false);
                    out.put("installed", true);
                    out.put("alreadyActive", false);
                    out.put("startedIntent", true);
                    out.put("tunnelActive", tunnelUp);
                    out.put("hostReachable", hostUp);
                    out.put("tailscaleIp", activeIp);
                    out.put("waitedMs", waited);
                    out.put("error", tunnelUp
                        ? "Tailscale connected (" + activeIp + "), but " + targetHost + ":" + targetPort + " did not respond in time."
                        : "Sent Tailscale CONNECT_VPN intent, but tunnel did not activate within " + (maxWait / 1000) + "s. Ensure Tailscale is logged in with VPN permission granted.");
                }
            } catch (Exception e) {
                try {
                    out.put("success", false);
                    out.put("error", e.getMessage() != null ? e.getMessage() : "Failed starting Tailscale tunnel.");
                } catch (Exception ignored) {}
            }
            return out.toString();
        }

        @JavascriptInterface
        public String disconnectTailscale() {
            JSONObject out = new JSONObject();
            try {
                boolean installed = isTailscalePackageInstalled();
                if (!installed) {
                    out.put("success", false);
                    out.put("installed", false);
                    out.put("error", "Tailscale app (com.tailscale.ipn) is not installed on this device.");
                    return out.toString();
                }
                sendTailscaleVpnBroadcast("com.tailscale.ipn.DISCONNECT_VPN");
                try { Thread.sleep(450); } catch (InterruptedException ignored) {}
                JSONObject snap = readTailscaleSnapshot();
                out.put("success", true);
                out.put("installed", true);
                out.put("tunnelActive", snap.optBoolean("tunnelActive", false));
            } catch (Exception e) {
                try {
                    out.put("success", false);
                    out.put("error", e.getMessage() != null ? e.getMessage() : "Failed disconnecting Tailscale tunnel.");
                } catch (Exception ignored) {}
            }
            return out.toString();
        }

        @JavascriptInterface
        public String getNotificationPermissionStatus() {
            JSONObject obj = new JSONObject();
            try {
                obj.put("isNative", true);
                obj.put("sdkInt", Build.VERSION.SDK_INT);
                obj.put("permissionRequired", Build.VERSION.SDK_INT >= 33);
                obj.put("permissionGranted", hasNotificationPermission());
                obj.put("systemNotificationsEnabled", areSystemNotificationsEnabled());
            } catch (Exception ignored) {}
            return obj.toString();
        }

        @JavascriptInterface
        public void requestNotificationPermission() {
            requestRuntimeNotificationPermission();
        }

        @JavascriptInterface
        public boolean openNotificationSettings() {
            try {
                Intent intent;
                if (Build.VERSION.SDK_INT >= 26) {
                    intent = new Intent("android.settings.APP_NOTIFICATION_SETTINGS");
                    intent.putExtra("android.provider.extra.APP_PACKAGE", getPackageName());
                } else {
                    intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName()));
                }
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(intent);
                return true;
            } catch (Exception e) {
                try {
                    Intent fallback = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName()));
                    fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(fallback);
                    return true;
                } catch (Exception ignored) {
                    return false;
                }
            }
        }

        @JavascriptInterface
        public String postSyncNotification(String payloadJson) {
            JSONObject out = new JSONObject();
            try {
                if (Build.VERSION.SDK_INT >= 33 && !hasNotificationPermission()) {
                    out.put("success", false);
                    out.put("error", "Android notification permission (POST_NOTIFICATIONS) is not granted yet.");
                    return out.toString();
                }
                NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                if (nm == null) {
                    out.put("success", false);
                    out.put("error", "NotificationManager service unavailable.");
                    return out.toString();
                }
                JSONObject req = (payloadJson != null && !payloadJson.trim().isEmpty())
                        ? new JSONObject(payloadJson)
                        : new JSONObject();
                String title = req.optString("title", "SMB SyncPro Backup");
                String body = req.optString("body", "Backup job finished.");
                String channelId = req.optString("channelId", "smb_sync_reports");
                if (!"smb_sync_alerts".equals(channelId)) {
                    channelId = "smb_sync_reports";
                }
                String channelName = "smb_sync_alerts".equals(channelId)
                        ? "Backup Errors & Alerts"
                        : "Backup Job Reports";
                int importance = "smb_sync_alerts".equals(channelId) ? 4 : 3;
                ensureNotificationChannel(nm, channelId, channelName, importance);

                Intent launchIntent = new Intent(MainActivity.this, MainActivity.class);
                launchIntent.setAction(Intent.ACTION_MAIN);
                launchIntent.addCategory(Intent.CATEGORY_LAUNCHER);
                launchIntent.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);

                int notifyId = mNextNotificationId.getAndIncrement();
                int pendingFlags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? 0x04000000 : 0);
                PendingIntent pi = PendingIntent.getActivity(MainActivity.this, notifyId, launchIntent, pendingFlags);

                Notification.Builder builder = new Notification.Builder(MainActivity.this)
                        .setSmallIcon(R.drawable.ic_stat_sync)
                        .setContentTitle(title)
                        .setContentText(body)
                        .setStyle(new Notification.BigTextStyle().bigText(body))
                        .setAutoCancel(true)
                        .setWhen(System.currentTimeMillis())
                        .setShowWhen(true)
                        .setContentIntent(pi);

                if (Build.VERSION.SDK_INT >= 26) {
                    try {
                        Method setCh = Notification.Builder.class.getMethod("setChannelId", String.class);
                        setCh.invoke(builder, channelId);
                    } catch (Exception ignored) {}
                }

                nm.notify(notifyId, builder.build());
                out.put("success", true);
                out.put("notificationId", notifyId);
                out.put("channelId", channelId);
            } catch (Exception e) {
                try {
                    out.put("success", false);
                    out.put("error", e.getMessage() != null ? e.getMessage() : "Failed posting Android notification.");
                } catch (Exception ignored) {}
            }
            return out.toString();
        }

        @JavascriptInterface
        public String testSmbShare(String driveJson) {
            long start = System.currentTimeMillis();
            JSONObject out = new JSONObject();
            String host = "";
            int port = 445;
            String shareName = "";
            SMBClient client = null;
            Connection conn = null;
            Session session = null;
            DiskShare share = null;
            try {
                JSONObject cfg = new JSONObject(driveJson);
                host = cfg.optString("host", "").trim();
                port = cfg.optInt("port", 445);
                if (port <= 0) port = 445;
                shareName = cfg.optString("share", "").trim();
                String dialect = cfg.optString("smbDialect", "SMB 3.1.1");
                String folderPath = toSmbBackslashPath(cfg.optString("folderPath", "/"));

                Object[] smbConn = openAuthenticatedSmbSession(dialect, host, port, cfg);
                client = (SMBClient) smbConn[0];
                conn = (Connection) smbConn[1];
                session = (Session) smbConn[2];
                share = (DiskShare) session.connectShare(shareName);

                boolean folderExists = folderPath.isEmpty() || share.folderExists(folderPath);
                long totalSpace = 0L;
                long freeSpace = 0L;
                try {
                    ShareInfo si = share.getShareInformation();
                    if (si != null) {
                        totalSpace = si.getTotalSpace();
                        freeSpace = si.getCallerFreeSpace() > 0 ? si.getCallerFreeSpace() : si.getFreeSpace();
                    }
                } catch (Exception spaceErr) {
                    Log.w(TAG, "ShareInfo query failed: " + spaceErr.getMessage());
                }

                String negotiatedDialect = dialect;
                try {
                    if (conn.getNegotiatedProtocol() != null && conn.getNegotiatedProtocol().getDialect() != null) {
                        negotiatedDialect = conn.getNegotiatedProtocol().getDialect().name();
                    }
                } catch (Exception ignored) {}

                long latency = System.currentTimeMillis() - start;
                out.put("success", true);
                out.put("latencyMs", latency);
                out.put("negotiatedDialect", negotiatedDialect);
                out.put("folderExists", folderExists);
                out.put("totalSpaceBytes", totalSpace);
                out.put("freeSpaceBytes", freeSpace);
            } catch (Exception e) {
                long latency = System.currentTimeMillis() - start;
                Log.w(TAG, "testSmbShare failed: " + e.getMessage());
                try {
                    out.put("success", false);
                    out.put("latencyMs", latency);
                    out.put("error", formatSmbException(e, host, port, shareName));
                } catch (Exception ignored) {}
            } finally {
                try { if (share != null) share.close(); } catch (Exception ignored) {}
                try { if (session != null) session.close(); } catch (Exception ignored) {}
                try { if (conn != null) conn.close(); } catch (Exception ignored) {}
                try { if (client != null) client.close(); } catch (Exception ignored) {}
            }
            return out.toString();
        }

        @JavascriptInterface
        public String smbBeginUpload(String uploadId, long expectedSize) {
            JSONObject out = new JSONObject();
            try {
                File stageDir = new File(getCacheDir(), "smb_stage");
                if (!stageDir.exists()) stageDir.mkdirs();
                String safeId = uploadId.replaceAll("[^a-zA-Z0-9_-]", "_");
                File stageFile = new File(stageDir, safeId + ".part");
                if (stageFile.exists()) stageFile.delete();
                stageFile.createNewFile();
                mStagingFiles.put(uploadId, stageFile);
                out.put("success", true);
            } catch (Exception e) {
                try {
                    out.put("success", false);
                    out.put("error", "Could not create staging file: " + e.getMessage());
                } catch (Exception ignored) {}
            }
            return out.toString();
        }

        @JavascriptInterface
        public String smbAppendUploadChunk(String uploadId, String base64Chunk) {
            JSONObject out = new JSONObject();
            try {
                File stageFile = mStagingFiles.get(uploadId);
                if (stageFile == null) {
                    out.put("success", false);
                    out.put("error", "Upload staging handle not found.");
                    return out.toString();
                }
                if (base64Chunk != null && !base64Chunk.isEmpty()) {
                    byte[] bytes = Base64.decode(base64Chunk, Base64.DEFAULT);
                    try (FileOutputStream fos = new FileOutputStream(stageFile, true)) {
                        fos.write(bytes);
                    }
                }
                out.put("success", true);
                out.put("stagedBytes", stageFile.length());
            } catch (Exception e) {
                try {
                    out.put("success", false);
                    out.put("error", "Chunk write failed: " + e.getMessage());
                } catch (Exception ignored) {}
            }
            return out.toString();
        }

        @JavascriptInterface
        public void smbCancelUpload(String uploadId) {
            File stageFile = mStagingFiles.remove(uploadId);
            if (stageFile != null && stageFile.exists()) {
                try { stageFile.delete(); } catch (Exception ignored) {}
            }
        }

        @JavascriptInterface
        public String smbCommitUpload(String uploadId, String driveJson, String remoteRelPath, String expectedSha256) {
            JSONObject out = new JSONObject();
            File stageFile = mStagingFiles.remove(uploadId);
            String host = "";
            int port = 445;
            String shareName = "";
            SMBClient client = null;
            Connection conn = null;
            Session session = null;
            DiskShare share = null;
            try {
                if (stageFile == null || !stageFile.exists()) {
                    out.put("success", false);
                    out.put("verified", false);
                    out.put("error", "Staged upload data is missing.");
                    return out.toString();
                }

                JSONObject cfg = new JSONObject(driveJson);
                host = cfg.optString("host", "").trim();
                port = cfg.optInt("port", 445);
                if (port <= 0) port = 445;
                shareName = cfg.optString("share", "").trim();
                String dialect = cfg.optString("smbDialect", "SMB 3.1.1");

                String cleanSmbFile = toSmbBackslashPath(remoteRelPath);
                if (cleanSmbFile.isEmpty()) {
                    out.put("success", false);
                    out.put("verified", false);
                    out.put("error", "Target SMB file path is empty.");
                    return out.toString();
                }

                String parentDir = "";
                int lastSlash = cleanSmbFile.lastIndexOf('\\');
                if (lastSlash > 0) {
                    parentDir = cleanSmbFile.substring(0, lastSlash);
                }

                Object[] smbConn = openAuthenticatedSmbSession(dialect, host, port, cfg);
                client = (SMBClient) smbConn[0];
                conn = (Connection) smbConn[1];
                session = (Session) smbConn[2];
                share = (DiskShare) session.connectShare(shareName);

                String createdFolder = "";
                if (!parentDir.isEmpty()) {
                    createdFolder = ensureRemoteDirectories(share, parentDir);
                }

                // 1. Write staged bytes over SMB
                try (com.hierynomus.smbj.share.File smbFile = share.openFile(
                        cleanSmbFile,
                        EnumSet.of(AccessMask.GENERIC_WRITE, AccessMask.GENERIC_READ, AccessMask.DELETE),
                        EnumSet.of(FileAttributes.FILE_ATTRIBUTE_NORMAL),
                        SMB2ShareAccess.ALL,
                        SMB2CreateDisposition.FILE_OVERWRITE_IF,
                        EnumSet.of(SMB2CreateOptions.FILE_NON_DIRECTORY_FILE));
                     OutputStream remoteOut = smbFile.getOutputStream();
                     BufferedInputStream localIn = new BufferedInputStream(new FileInputStream(stageFile))) {
                    byte[] buf = new byte[64 * 1024];
                    int read;
                    while ((read = localIn.read(buf)) != -1) {
                        remoteOut.write(buf, 0, read);
                    }
                    remoteOut.flush();
                }

                // 2. Read back file bytes directly from SMB share to compute real remote SHA-256
                MessageDigest md = MessageDigest.getInstance("SHA-256");
                long remoteBytesRead = 0L;
                try (com.hierynomus.smbj.share.File verifyFile = share.openFile(
                        cleanSmbFile,
                        EnumSet.of(AccessMask.GENERIC_READ),
                        EnumSet.of(FileAttributes.FILE_ATTRIBUTE_NORMAL),
                        SMB2ShareAccess.ALL,
                        SMB2CreateDisposition.FILE_OPEN,
                        EnumSet.of(SMB2CreateOptions.FILE_NON_DIRECTORY_FILE));
                     InputStream remoteIn = verifyFile.getInputStream()) {
                    byte[] buf = new byte[64 * 1024];
                    int read;
                    while ((read = remoteIn.read(buf)) != -1) {
                        md.update(buf, 0, read);
                        remoteBytesRead += read;
                    }
                }

                String remoteSha256 = bytesToHex(md.digest());
                boolean sizeMatch = remoteBytesRead == stageFile.length();
                boolean hashMatch = expectedSha256 == null || expectedSha256.isEmpty() || expectedSha256.equalsIgnoreCase(remoteSha256);
                boolean verified = sizeMatch && hashMatch;

                out.put("success", verified);
                out.put("verified", verified);
                out.put("remoteChecksum", remoteSha256);
                out.put("remoteSize", remoteBytesRead);
                out.put("smbPath", toForwardSlashPath(cleanSmbFile));
                if (!createdFolder.isEmpty()) {
                    out.put("folderCreated", createdFolder);
                }
                if (!verified) {
                    out.put("error", "Remote SMB verification mismatch (expected size " + stageFile.length() + ", read " + remoteBytesRead + ").");
                }
            } catch (Exception e) {
                Log.e(TAG, "smbCommitUpload failed: " + e.getMessage());
                try {
                    out.put("success", false);
                    out.put("verified", false);
                    out.put("error", formatSmbException(e, host, port, shareName));
                } catch (Exception ignored) {}
            } finally {
                if (stageFile != null && stageFile.exists()) {
                    try { stageFile.delete(); } catch (Exception ignored) {}
                }
                try { if (share != null) share.close(); } catch (Exception ignored) {}
                try { if (session != null) session.close(); } catch (Exception ignored) {}
                try { if (conn != null) conn.close(); } catch (Exception ignored) {}
                try { if (client != null) client.close(); } catch (Exception ignored) {}
            }
            return out.toString();
        }

        @JavascriptInterface
        public String smbUploadNativeFile(String driveJson, String sourceRef, String remoteRelPath, String expectedSha256) {
            JSONObject out = new JSONObject();
            String host = "";
            int port = 445;
            String shareName = "";
            SMBClient client = null;
            Connection conn = null;
            Session session = null;
            DiskShare share = null;
            try {
                JSONObject cfg = new JSONObject(driveJson);
                host = cfg.optString("host", "").trim();
                port = cfg.optInt("port", 445);
                if (port <= 0) port = 445;
                shareName = cfg.optString("share", "").trim();
                String dialect = cfg.optString("smbDialect", "SMB 3.1.1");

                String cleanSmbFile = toSmbBackslashPath(remoteRelPath);
                if (cleanSmbFile.isEmpty()) {
                    out.put("success", false);
                    out.put("verified", false);
                    out.put("error", "Target SMB file path is empty.");
                    return out.toString();
                }

                String parentDir = "";
                int lastSlash = cleanSmbFile.lastIndexOf('\\');
                if (lastSlash > 0) {
                    parentDir = cleanSmbFile.substring(0, lastSlash);
                }

                Object[] smbConn = openAuthenticatedSmbSession(dialect, host, port, cfg);
                client = (SMBClient) smbConn[0];
                conn = (Connection) smbConn[1];
                session = (Session) smbConn[2];
                share = (DiskShare) session.connectShare(shareName);

                String createdFolder = "";
                if (!parentDir.isEmpty()) {
                    createdFolder = ensureRemoteDirectories(share, parentDir);
                }

                MessageDigest srcMd = MessageDigest.getInstance("SHA-256");
                long sourceBytes = 0L;
                try (com.hierynomus.smbj.share.File smbFile = share.openFile(
                        cleanSmbFile,
                        EnumSet.of(AccessMask.GENERIC_WRITE, AccessMask.GENERIC_READ, AccessMask.DELETE),
                        EnumSet.of(FileAttributes.FILE_ATTRIBUTE_NORMAL),
                        SMB2ShareAccess.ALL,
                        SMB2CreateDisposition.FILE_OVERWRITE_IF,
                        EnumSet.of(SMB2CreateOptions.FILE_NON_DIRECTORY_FILE));
                     OutputStream remoteOut = smbFile.getOutputStream();
                     InputStream localIn = new BufferedInputStream(openNativeSourceStream(sourceRef))) {
                    byte[] buf = new byte[64 * 1024];
                    int read;
                    while ((read = localIn.read(buf)) != -1) {
                        srcMd.update(buf, 0, read);
                        sourceBytes += read;
                        remoteOut.write(buf, 0, read);
                    }
                    remoteOut.flush();
                }

                String sourceSha256 = bytesToHex(srcMd.digest());

                MessageDigest dstMd = MessageDigest.getInstance("SHA-256");
                long remoteBytesRead = 0L;
                try (com.hierynomus.smbj.share.File verifyFile = share.openFile(
                        cleanSmbFile,
                        EnumSet.of(AccessMask.GENERIC_READ),
                        EnumSet.of(FileAttributes.FILE_ATTRIBUTE_NORMAL),
                        SMB2ShareAccess.ALL,
                        SMB2CreateDisposition.FILE_OPEN,
                        EnumSet.of(SMB2CreateOptions.FILE_NON_DIRECTORY_FILE));
                     InputStream remoteIn = verifyFile.getInputStream()) {
                    byte[] buf = new byte[64 * 1024];
                    int read;
                    while ((read = remoteIn.read(buf)) != -1) {
                        dstMd.update(buf, 0, read);
                        remoteBytesRead += read;
                    }
                }

                String remoteSha256 = bytesToHex(dstMd.digest());
                boolean sizeMatch = remoteBytesRead == sourceBytes;
                boolean srcDstMatch = sourceSha256.equalsIgnoreCase(remoteSha256);
                boolean expectedMatch = expectedSha256 == null
                        || expectedSha256.isEmpty()
                        || expectedSha256.startsWith("native_pending_")
                        || expectedSha256.equalsIgnoreCase(sourceSha256);
                boolean verified = sizeMatch && srcDstMatch && expectedMatch;

                out.put("success", verified);
                out.put("verified", verified);
                out.put("sourceChecksum", sourceSha256);
                out.put("remoteChecksum", remoteSha256);
                out.put("remoteSize", remoteBytesRead);
                out.put("smbPath", toForwardSlashPath(cleanSmbFile));
                if (!createdFolder.isEmpty()) {
                    out.put("folderCreated", createdFolder);
                }
                if (!verified) {
                    out.put("error", "Remote SMB verification mismatch (expected size " + sourceBytes + ", read " + remoteBytesRead + ").");
                }
            } catch (Exception e) {
                Log.e(TAG, "smbUploadNativeFile failed: " + e.getMessage());
                try {
                    out.put("success", false);
                    out.put("verified", false);
                    out.put("error", e.getMessage() != null && !e.getMessage().contains("SMB")
                            ? formatSmbException(e, host, port, shareName)
                            : (e.getMessage() != null ? e.getMessage() : "Native SMB upload failed."));
                } catch (Exception ignored) {}
            } finally {
                try { if (share != null) share.close(); } catch (Exception ignored) {}
                try { if (session != null) session.close(); } catch (Exception ignored) {}
                try { if (conn != null) conn.close(); } catch (Exception ignored) {}
                try { if (client != null) client.close(); } catch (Exception ignored) {}
            }
            return out.toString();
        }

        @JavascriptInterface
        public String smbListRemoteFiles(String driveJson, String subPath, int maxDepth) {
            JSONObject out = new JSONObject();
            String host = "";
            int port = 445;
            String shareName = "";
            SMBClient client = null;
            Connection conn = null;
            Session session = null;
            DiskShare share = null;
            try {
                JSONObject cfg = new JSONObject(driveJson);
                host = cfg.optString("host", "").trim();
                port = cfg.optInt("port", 445);
                if (port <= 0) port = 445;
                shareName = cfg.optString("share", "").trim();
                String dialect = cfg.optString("smbDialect", "SMB 3.1.1");
                String targetDir = toSmbBackslashPath(subPath);

                Object[] smbConn = openAuthenticatedSmbSession(dialect, host, port, cfg);
                client = (SMBClient) smbConn[0];
                conn = (Connection) smbConn[1];
                session = (Session) smbConn[2];
                share = (DiskShare) session.connectShare(shareName);

                JSONArray files = new JSONArray();
                boolean exists = targetDir.isEmpty() || share.folderExists(targetDir);
                if (exists) {
                    walkSmbDirectory(share, targetDir, 0, Math.max(1, Math.min(maxDepth, 8)), files);
                }

                out.put("success", true);
                out.put("folderExists", exists);
                out.put("files", files);
            } catch (Exception e) {
                Log.w(TAG, "smbListRemoteFiles failed: " + e.getMessage());
                try {
                    out.put("success", false);
                    out.put("folderExists", false);
                    out.put("files", new JSONArray());
                    out.put("error", formatSmbException(e, host, port, shareName));
                } catch (Exception ignored) {}
            } finally {
                try { if (share != null) share.close(); } catch (Exception ignored) {}
                try { if (session != null) session.close(); } catch (Exception ignored) {}
                try { if (conn != null) conn.close(); } catch (Exception ignored) {}
                try { if (client != null) client.close(); } catch (Exception ignored) {}
            }
            return out.toString();
        }

        @JavascriptInterface
        public String smbDeleteRemoteFile(String driveJson, String remoteRelPath) {
            JSONObject out = new JSONObject();
            String host = "";
            int port = 445;
            String shareName = "";
            SMBClient client = null;
            Connection conn = null;
            Session session = null;
            DiskShare share = null;
            try {
                JSONObject cfg = new JSONObject(driveJson);
                host = cfg.optString("host", "").trim();
                port = cfg.optInt("port", 445);
                if (port <= 0) port = 445;
                shareName = cfg.optString("share", "").trim();
                String dialect = cfg.optString("smbDialect", "SMB 3.1.1");
                String cleanFile = toSmbBackslashPath(remoteRelPath);

                Object[] smbConn = openAuthenticatedSmbSession(dialect, host, port, cfg);
                client = (SMBClient) smbConn[0];
                conn = (Connection) smbConn[1];
                session = (Session) smbConn[2];
                share = (DiskShare) session.connectShare(shareName);

                if (share.fileExists(cleanFile)) {
                    share.rm(cleanFile);
                }
                out.put("success", true);
            } catch (Exception e) {
                try {
                    out.put("success", false);
                    out.put("error", formatSmbException(e, host, port, shareName));
                } catch (Exception ignored) {}
            } finally {
                try { if (share != null) share.close(); } catch (Exception ignored) {}
                try { if (session != null) session.close(); } catch (Exception ignored) {}
                try { if (conn != null) conn.close(); } catch (Exception ignored) {}
                try { if (client != null) client.close(); } catch (Exception ignored) {}
            }
            return out.toString();
        }

        @JavascriptInterface
        public String smbDownloadRemoteFile(String driveJson, String remoteRelPath, long maxBytes) {
            JSONObject out = new JSONObject();
            String host = "";
            int port = 445;
            String shareName = "";
            SMBClient client = null;
            Connection conn = null;
            Session session = null;
            DiskShare share = null;
            try {
                JSONObject cfg = new JSONObject(driveJson);
                host = cfg.optString("host", "").trim();
                port = cfg.optInt("port", 445);
                if (port <= 0) port = 445;
                shareName = cfg.optString("share", "").trim();
                String dialect = cfg.optString("smbDialect", "SMB 3.1.1");
                String cleanFile = toSmbBackslashPath(remoteRelPath);
                long cap = maxBytes > 0 ? maxBytes : (25L * 1024L * 1024L);

                Object[] smbConn = openAuthenticatedSmbSession(dialect, host, port, cfg);
                client = (SMBClient) smbConn[0];
                conn = (Connection) smbConn[1];
                session = (Session) smbConn[2];
                share = (DiskShare) session.connectShare(shareName);

                if (!share.fileExists(cleanFile)) {
                    out.put("success", false);
                    out.put("error", "File not found on SMB share: " + remoteRelPath);
                    return out.toString();
                }

                MessageDigest md = MessageDigest.getInstance("SHA-256");
                ByteArrayOutputStream bos = new ByteArrayOutputStream();
                long total = 0L;
                try (com.hierynomus.smbj.share.File smbFile = share.openFile(
                        cleanFile,
                        EnumSet.of(AccessMask.GENERIC_READ),
                        EnumSet.of(FileAttributes.FILE_ATTRIBUTE_NORMAL),
                        SMB2ShareAccess.ALL,
                        SMB2CreateDisposition.FILE_OPEN,
                        EnumSet.of(SMB2CreateOptions.FILE_NON_DIRECTORY_FILE));
                     InputStream is = smbFile.getInputStream()) {
                    byte[] buf = new byte[32 * 1024];
                    int read;
                    while ((read = is.read(buf)) != -1) {
                        total += read;
                        if (total > cap) {
                            out.put("success", false);
                            out.put("error", "File exceeds direct download buffer limit (" + (cap / (1024 * 1024)) + " MB).");
                            return out.toString();
                        }
                        md.update(buf, 0, read);
                        bos.write(buf, 0, read);
                    }
                }

                out.put("success", true);
                out.put("size", total);
                out.put("checksum", bytesToHex(md.digest()));
                out.put("base64", Base64.encodeToString(bos.toByteArray(), Base64.NO_WRAP));
            } catch (Exception e) {
                try {
                    out.put("success", false);
                    out.put("error", formatSmbException(e, host, port, shareName));
                } catch (Exception ignored) {}
            } finally {
                try { if (share != null) share.close(); } catch (Exception ignored) {}
                try { if (session != null) session.close(); } catch (Exception ignored) {}
                try { if (conn != null) conn.close(); } catch (Exception ignored) {}
                try { if (client != null) client.close(); } catch (Exception ignored) {}
            }
            return out.toString();
        }

        @JavascriptInterface
        public String smbComputeRemoteFileSha256(String driveJson, String remoteRelPath) {
            JSONObject out = new JSONObject();
            String host = "";
            int port = 445;
            String shareName = "";
            SMBClient client = null;
            Connection conn = null;
            Session session = null;
            DiskShare share = null;
            try {
                JSONObject cfg = new JSONObject(driveJson);
                host = cfg.optString("host", "").trim();
                port = cfg.optInt("port", 445);
                if (port <= 0) port = 445;
                shareName = cfg.optString("share", "").trim();
                String dialect = cfg.optString("smbDialect", "SMB 3.1.1");
                String cleanFile = toSmbBackslashPath(remoteRelPath);

                Object[] smbConn = openAuthenticatedSmbSession(dialect, host, port, cfg);
                client = (SMBClient) smbConn[0];
                conn = (Connection) smbConn[1];
                session = (Session) smbConn[2];
                share = (DiskShare) session.connectShare(shareName);

                if (!share.fileExists(cleanFile)) {
                    out.put("success", false);
                    out.put("error", "File not found on SMB share: " + remoteRelPath);
                    return out.toString();
                }

                MessageDigest md = MessageDigest.getInstance("SHA-256");
                long total = 0L;
                try (com.hierynomus.smbj.share.File smbFile = share.openFile(
                        cleanFile,
                        EnumSet.of(AccessMask.GENERIC_READ),
                        EnumSet.of(FileAttributes.FILE_ATTRIBUTE_NORMAL),
                        SMB2ShareAccess.ALL,
                        SMB2CreateDisposition.FILE_OPEN,
                        EnumSet.of(SMB2CreateOptions.FILE_NON_DIRECTORY_FILE));
                     InputStream is = smbFile.getInputStream()) {
                    byte[] buf = new byte[64 * 1024];
                    int read;
                    while ((read = is.read(buf)) != -1) {
                        md.update(buf, 0, read);
                        total += read;
                    }
                }

                out.put("success", true);
                out.put("size", total);
                out.put("checksum", bytesToHex(md.digest()));
            } catch (Exception e) {
                try {
                    out.put("success", false);
                    out.put("error", formatSmbException(e, host, port, shareName));
                } catch (Exception ignored) {}
            } finally {
                try { if (share != null) share.close(); } catch (Exception ignored) {}
                try { if (session != null) session.close(); } catch (Exception ignored) {}
                try { if (conn != null) conn.close(); } catch (Exception ignored) {}
                try { if (client != null) client.close(); } catch (Exception ignored) {}
            }
            return out.toString();
        }

        @JavascriptInterface
        public void acquireWakeLock() {
            try {
                if (mWakeLock == null) {
                    PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
                    mWakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "SMBSyncPro:BackgroundSyncLock");
                }
                if (mWakeLock != null && !mWakeLock.isHeld()) {
                    mWakeLock.acquire(30 * 60 * 1000L);
                    Log.d(TAG, "WakeLock acquired for background sync");
                }
            } catch (Exception e) {
                Log.w(TAG, "Failed to acquire WakeLock: " + e.getMessage());
            }
        }

        @JavascriptInterface
        public void releaseWakeLock() {
            try {
                if (mWakeLock != null && mWakeLock.isHeld()) {
                    mWakeLock.release();
                    Log.d(TAG, "WakeLock released");
                }
            } catch (Exception e) {
                Log.w(TAG, "Failed to release WakeLock: " + e.getMessage());
            }
        }

        @JavascriptInterface
        public boolean saveBackupDocument(final String filename, final String content) {
            if (content == null) return false;
            mPendingBackupContent = content;
            final String safeName = (filename != null && !filename.isEmpty()) ? filename : "smb_syncpro_config.smbsync";
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    try {
                        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                        intent.addCategory(Intent.CATEGORY_OPENABLE);
                        intent.setType("application/json");
                        intent.putExtra(Intent.EXTRA_TITLE, safeName);
                        startActivityForResult(intent, CREATE_BACKUP_REQUEST_CODE);
                    } catch (Exception e) {
                        Log.e(TAG, "Failed to launch document saver: " + e.getMessage());
                        mPendingBackupContent = null;
                    }
                }
            });
            return true;
        }

        @JavascriptInterface
        public String savePersistentConfig(final String json) {
            JSONObject res = new JSONObject();
            final long now = System.currentTimeMillis();
            try {
                boolean hasPayload = json != null && !json.isEmpty();
                if (hasPayload) {
                    mLatestConfigJson = json;
                    SharedPreferences prefs = getSharedPreferences(PERSIST_PREFS, Context.MODE_PRIVATE);
                    SharedPreferences.Editor editor = prefs.edit().putLong(PERSIST_PREF_SAVED_AT_KEY, now);
                    if (json.length() <= 64 * 1024) {
                        editor.putString(PERSIST_PREF_KEY, json);
                    } else {
                        editor.remove(PERSIST_PREF_KEY);
                    }
                    editor.apply();

                    final boolean mounted = Environment.MEDIA_MOUNTED.equals(Environment.getExternalStorageState());
                    final boolean canExt = mounted && hasExternalStoragePermission();
                    mPersistExecutor.execute(new Runnable() {
                        @Override
                        public void run() {
                            if (mLatestConfigJson != json) {
                                return;
                            }
                            synchronized (mPersistFileLock) {
                                writeUtf8File(getInternalPersistentFile(), json);
                                if (canExt) {
                                    writeUtf8File(getPublicPersistentFile(), json);
                                }
                            }
                        }
                    });
                }
                res.put("ok", hasPayload);
                res.put("internalWritten", hasPayload);
                res.put("externalWritten", hasPayload && hasExternalStoragePermission());
                res.put("publicPath", getPublicPersistentFile().getAbsolutePath());
                res.put("internalPath", getInternalPersistentFile().getAbsolutePath());
            } catch (Exception e) {
                Log.e(TAG, "savePersistentConfig error: " + e.getMessage());
            }
            return res.toString();
        }

        @JavascriptInterface
        public String loadPersistentConfig() {
            try {
                String cached = mLatestConfigJson;
                if (cached != null && !cached.isEmpty()) {
                    return cached;
                }

                synchronized (mPersistFileLock) {
                    File pubFile = getPublicPersistentFile();
                    if (hasExternalStoragePermission()) {
                        String pubData = readUtf8File(pubFile);
                        if (pubData != null) {
                            mLatestConfigJson = pubData;
                            return pubData;
                        }
                    }

                    String internalData = readUtf8File(getInternalPersistentFile());
                    if (internalData != null) {
                        mLatestConfigJson = internalData;
                        return internalData;
                    }
                }

                SharedPreferences prefs = getSharedPreferences(PERSIST_PREFS, Context.MODE_PRIVATE);
                String prefData = prefs.getString(PERSIST_PREF_KEY, null);
                if (prefData != null && !prefData.isEmpty()) {
                    mLatestConfigJson = prefData;
                    return prefData;
                }
            } catch (Exception e) {
                Log.w(TAG, "loadPersistentConfig error: " + e.getMessage());
            }
            return "";
        }

        @JavascriptInterface
        public String getPersistentStorageInfo() {
            JSONObject obj = new JSONObject();
            try {
                File pubFile = getPublicPersistentFile();
                File internalFile = getInternalPersistentFile();
                boolean permGranted = hasExternalStoragePermission();
                boolean mounted = Environment.MEDIA_MOUNTED.equals(Environment.getExternalStorageState());
                boolean externalWritable = mounted && permGranted;

                SharedPreferences prefs = getSharedPreferences(PERSIST_PREFS, Context.MODE_PRIVATE);
                long lastSavedAt = prefs.getLong(PERSIST_PREF_SAVED_AT_KEY, 0L);

                long savedBytes = 0L;
                boolean hasSavedSnapshot = false;
                if (pubFile.exists() && pubFile.length() > 0) {
                    savedBytes = pubFile.length();
                    hasSavedSnapshot = true;
                    if (lastSavedAt == 0L) lastSavedAt = pubFile.lastModified();
                } else if (internalFile.exists() && internalFile.length() > 0) {
                    savedBytes = internalFile.length();
                    hasSavedSnapshot = true;
                    if (lastSavedAt == 0L) lastSavedAt = internalFile.lastModified();
                } else {
                    String prefVal = prefs.getString(PERSIST_PREF_KEY, "");
                    if (prefVal != null && !prefVal.isEmpty()) {
                        savedBytes = prefVal.length();
                        hasSavedSnapshot = true;
                    }
                }

                obj.put("publicPath", pubFile.getAbsolutePath());
                obj.put("internalPath", internalFile.getAbsolutePath());
                obj.put("externalWritable", externalWritable);
                obj.put("hasSavedSnapshot", hasSavedSnapshot);
                obj.put("savedBytes", savedBytes);
                obj.put("lastSavedAt", lastSavedAt);
                obj.put("needsStoragePermission", !permGranted && Build.VERSION.SDK_INT >= 23);
            } catch (Exception e) {
                Log.w(TAG, "getPersistentStorageInfo error: " + e.getMessage());
            }
            return obj.toString();
        }

        @JavascriptInterface
        public void requestStoragePermission() {
            if (Build.VERSION.SDK_INT >= 23 && (!hasExternalStoragePermission() || !hasMediaReadPermission())) {
                requestRuntimeMediaAndStoragePermissions();
            }
        }

        private boolean hasPerm(String perm) {
            if (Build.VERSION.SDK_INT < 23) return true;
            return checkSelfPermission(perm) == PackageManager.PERMISSION_GRANTED;
        }

        private boolean canWriteSystemSettings() {
            if (Build.VERSION.SDK_INT < 23) return true;
            try {
                return Settings.System.canWrite(MainActivity.this);
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public String getPhoneBackupPermissionStatus() {
            JSONObject obj = new JSONObject();
            try {
                boolean contactsRead = hasPerm(Manifest.permission.READ_CONTACTS);
                boolean contactsWrite = hasPerm(Manifest.permission.WRITE_CONTACTS);
                boolean callLogRead = hasPerm(Manifest.permission.READ_CALL_LOG);
                boolean callLogWrite = hasPerm(Manifest.permission.WRITE_CALL_LOG);
                boolean smsRead = hasPerm(Manifest.permission.READ_SMS);
                boolean writeSettings = canWriteSystemSettings();
                boolean allFiles = isAllFilesAccessGranted();
                String defaultSmsPkg = "";
                try {
                    if (Build.VERSION.SDK_INT >= 19) {
                        String pkg = Telephony.Sms.getDefaultSmsPackage(MainActivity.this);
                        if (pkg != null) defaultSmsPkg = pkg;
                    }
                } catch (Exception ignored) {}

                obj.put("isNative", true);
                obj.put("sdkInt", Build.VERSION.SDK_INT);
                obj.put("contactsGranted", contactsRead && contactsWrite);
                obj.put("contactsReadGranted", contactsRead);
                obj.put("contactsWriteGranted", contactsWrite);
                obj.put("callLogGranted", callLogRead && callLogWrite);
                obj.put("callLogReadGranted", callLogRead);
                obj.put("callLogWriteGranted", callLogWrite);
                obj.put("smsReadGranted", smsRead);
                obj.put("writeSettingsGranted", writeSettings);
                obj.put("allFilesAccessGranted", allFiles);
                obj.put("isDefaultSmsApp", getPackageName().equals(defaultSmsPkg));
            } catch (Exception ignored) {}
            return obj.toString();
        }

        @JavascriptInterface
        public void requestPhoneBackupPermissions() {
            if (Build.VERSION.SDK_INT < 23) return;
            final String[] perms = new String[]{
                Manifest.permission.READ_CONTACTS,
                Manifest.permission.WRITE_CONTACTS,
                Manifest.permission.READ_CALL_LOG,
                Manifest.permission.WRITE_CALL_LOG,
                Manifest.permission.READ_SMS
            };
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    try {
                        requestPermissions(perms, PHONE_BACKUP_PERMISSION_REQUEST_CODE);
                    } catch (Exception e) {
                        Log.w(TAG, "requestPhoneBackupPermissions error: " + e.getMessage());
                    }
                }
            });
        }

        @JavascriptInterface
        public boolean openWriteSystemSettings() {
            try {
                Intent intent;
                if (Build.VERSION.SDK_INT >= 23) {
                    intent = new Intent("android.settings.action.MANAGE_WRITE_SETTINGS", Uri.parse("package:" + getPackageName()));
                } else {
                    intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName()));
                }
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(intent);
                return true;
            } catch (Exception e) {
                try {
                    Intent fallback = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName()));
                    fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(fallback);
                    return true;
                } catch (Exception ignored) {
                    return false;
                }
            }
        }

        @JavascriptInterface
        public String getMaterialYouPalette() {
            JSONObject obj = new JSONObject();
            try {
                if (Build.VERSION.SDK_INT < 31) {
                    obj.put("supported", false);
                    return obj.toString();
                }
                obj.put("supported", true);
                putAndroidColorHex(obj, "primaryDark", "system_accent1_200");
                putAndroidColorHex(obj, "onPrimaryDark", "system_accent1_800");
                putAndroidColorHex(obj, "primaryContainerDark", "system_accent1_700");
                putAndroidColorHex(obj, "onPrimaryContainerDark", "system_accent1_100");
                putAndroidColorHex(obj, "secondaryContainerDark", "system_accent2_700");
                putAndroidColorHex(obj, "primaryLight", "system_accent1_600");
                putAndroidColorHex(obj, "onPrimaryLight", "system_accent1_0");
                putAndroidColorHex(obj, "primaryContainerLight", "system_accent1_100");
                putAndroidColorHex(obj, "onPrimaryContainerLight", "system_accent1_900");
                putAndroidColorHex(obj, "secondaryContainerLight", "system_accent2_100");
            } catch (Exception e) {
                try { obj.put("supported", false); } catch (Exception ignored) {}
            }
            return obj.toString();
        }

        private void putAndroidColorHex(JSONObject target, String key, String resName) {
            try {
                int id = getResources().getIdentifier(resName, "color", "android");
                if (id != 0) {
                    int color = getResources().getColor(id);
                    target.put(key, String.format("#%06X", (0xFFFFFF & color)));
                }
            } catch (Exception ignored) {}
        }

        @JavascriptInterface
        public void setSystemBarTheme(final boolean isLight, final String hexColor) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    try {
                        if (Build.VERSION.SDK_INT >= 21) {
                            Window win = getWindow();
                            int parsed = Color.parseColor(hexColor != null ? hexColor : "#111318");
                            win.setStatusBarColor(parsed);
                            win.setNavigationBarColor(parsed);
                            if (Build.VERSION.SDK_INT >= 23) {
                                View decor = win.getDecorView();
                                int flags = decor.getSystemUiVisibility();
                                if (isLight) {
                                    flags |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
                                } else {
                                    flags &= ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
                                }
                                decor.setSystemUiVisibility(flags);
                            }
                        }
                    } catch (Exception ignored) {}
                }
            });
        }

        private String sanitizeLocalRelativePath(String rawPath) {
            if (rawPath == null) return "";
            String cleaned = rawPath.replace('\\', '/').trim();
            while (cleaned.startsWith("/")) {
                cleaned = cleaned.substring(1);
            }
            if (cleaned.isEmpty()) return "";
            String[] parts = cleaned.split("/");
            StringBuilder out = new StringBuilder();
            for (String p : parts) {
                if (p == null || p.isEmpty() || ".".equals(p)) continue;
                if ("..".equals(p) || p.indexOf('\0') >= 0) {
                    return "";
                }
                if (out.length() > 0) out.append('/');
                out.append(p);
            }
            return out.toString();
        }

        private String guessMimeFromFilename(String name) {
            if (name == null) return "application/octet-stream";
            int dot = name.lastIndexOf('.');
            if (dot > 0 && dot < name.length() - 1) {
                String ext = name.substring(dot + 1).toLowerCase();
                String mime = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
                if (mime != null && !mime.isEmpty()) return mime;
            }
            return "application/octet-stream";
        }

        private String buildRenamedFileName(String originalName, String suffix) {
            int dot = originalName.lastIndexOf('.');
            if (dot > 0 && dot < originalName.length() - 1) {
                return originalName.substring(0, dot) + suffix + originalName.substring(dot);
            }
            return originalName + suffix;
        }

        private String computeLocalFileSha256(File f) {
            try {
                MessageDigest md = MessageDigest.getInstance("SHA-256");
                try (InputStream in = new BufferedInputStream(new FileInputStream(f))) {
                    byte[] buf = new byte[64 * 1024];
                    int read;
                    while ((read = in.read(buf)) != -1) {
                        md.update(buf, 0, read);
                    }
                }
                return bytesToHex(md.digest());
            } catch (Exception e) {
                return "";
            }
        }

        private JSONArray collectContactsSnapshot(StringBuilder vcfBuilder) {
            JSONArray arr = new JSONArray();
            if (!hasPerm(Manifest.permission.READ_CONTACTS)) return arr;

            Map<Long, JSONObject> byId = new HashMap<Long, JSONObject>();
            List<Long> order = new ArrayList<Long>();
            Cursor cursor = null;
            try {
                cursor = getContentResolver().query(
                        ContactsContract.Data.CONTENT_URI,
                        new String[]{
                            ContactsContract.Data.CONTACT_ID,
                            ContactsContract.Contacts.DISPLAY_NAME,
                            ContactsContract.Data.MIMETYPE,
                            ContactsContract.Data.DATA1,
                            ContactsContract.Data.DATA2,
                            ContactsContract.Data.DATA3,
                            ContactsContract.Data.DATA4
                        },
                        null,
                        null,
                        ContactsContract.Contacts.DISPLAY_NAME + " ASC"
                );
                if (cursor != null) {
                    int cidIdx = cursor.getColumnIndex(ContactsContract.Data.CONTACT_ID);
                    int dispIdx = cursor.getColumnIndex(ContactsContract.Contacts.DISPLAY_NAME);
                    int mimeIdx = cursor.getColumnIndex(ContactsContract.Data.MIMETYPE);
                    int d1Idx = cursor.getColumnIndex(ContactsContract.Data.DATA1);
                    int d2Idx = cursor.getColumnIndex(ContactsContract.Data.DATA2);
                    int d3Idx = cursor.getColumnIndex(ContactsContract.Data.DATA3);
                    int d4Idx = cursor.getColumnIndex(ContactsContract.Data.DATA4);

                    while (cursor.moveToNext()) {
                        long cid = cidIdx >= 0 ? cursor.getLong(cidIdx) : -1L;
                        if (cid < 0) continue;
                        JSONObject item = byId.get(cid);
                        if (item == null) {
                            item = new JSONObject();
                            String disp = (dispIdx >= 0 && cursor.getString(dispIdx) != null) ? cursor.getString(dispIdx) : "";
                            item.put("id", cid);
                            item.put("displayName", disp);
                            item.put("phones", new JSONArray());
                            item.put("emails", new JSONArray());
                            byId.put(cid, item);
                            order.add(cid);
                        }
                        String mime = mimeIdx >= 0 ? cursor.getString(mimeIdx) : "";
                        String d1 = d1Idx >= 0 ? cursor.getString(d1Idx) : null;
                        String d2 = d2Idx >= 0 ? cursor.getString(d2Idx) : null;
                        String d3 = d3Idx >= 0 ? cursor.getString(d3Idx) : null;
                        String d4 = d4Idx >= 0 ? cursor.getString(d4Idx) : null;

                        if (ContactsContract.CommonDataKinds.StructuredName.CONTENT_ITEM_TYPE.equals(mime)) {
                            if (d2 != null) item.put("givenName", d2);
                            if (d3 != null) item.put("familyName", d3);
                            if (d1 != null && item.optString("displayName", "").isEmpty()) {
                                item.put("displayName", d1);
                            }
                        } else if (ContactsContract.CommonDataKinds.Phone.CONTENT_ITEM_TYPE.equals(mime)) {
                            if (d1 != null && !d1.trim().isEmpty()) {
                                JSONObject ph = new JSONObject();
                                ph.put("number", d1.trim());
                                int phType = ContactsContract.CommonDataKinds.Phone.TYPE_MOBILE;
                                try { if (d2 != null) phType = Integer.parseInt(d2); } catch (Exception ignored) {}
                                ph.put("type", phType);
                                if (d3 != null) ph.put("label", d3);
                                item.getJSONArray("phones").put(ph);
                            }
                        } else if (ContactsContract.CommonDataKinds.Email.CONTENT_ITEM_TYPE.equals(mime)) {
                            if (d1 != null && !d1.trim().isEmpty()) {
                                JSONObject em = new JSONObject();
                                em.put("address", d1.trim());
                                int emType = ContactsContract.CommonDataKinds.Email.TYPE_OTHER;
                                try { if (d2 != null) emType = Integer.parseInt(d2); } catch (Exception ignored) {}
                                em.put("type", emType);
                                item.getJSONArray("emails").put(em);
                            }
                        } else if (ContactsContract.CommonDataKinds.Organization.CONTENT_ITEM_TYPE.equals(mime)) {
                            if (d1 != null && !d1.trim().isEmpty()) item.put("organization", d1.trim());
                            if (d4 != null && !d4.trim().isEmpty()) item.put("title", d4.trim());
                        } else if (ContactsContract.CommonDataKinds.Note.CONTENT_ITEM_TYPE.equals(mime)) {
                            if (d1 != null && !d1.trim().isEmpty()) item.put("note", d1);
                        }
                    }
                }
            } catch (Exception e) {
                Log.w(TAG, "collectContactsSnapshot error: " + e.getMessage());
            } finally {
                if (cursor != null) cursor.close();
            }

            for (Long cid : order) {
                JSONObject c = byId.get(cid);
                if (c == null) continue;
                String name = c.optString("displayName", "").trim();
                JSONArray phones = c.optJSONArray("phones");
                JSONArray emails = c.optJSONArray("emails");
                if (name.isEmpty() && (phones == null || phones.length() == 0) && (emails == null || emails.length() == 0)) {
                    continue;
                }
                arr.put(c);
                if (vcfBuilder != null) {
                    vcfBuilder.append("BEGIN:VCARD\r\nVERSION:3.0\r\n");
                    vcfBuilder.append("FN:").append(name.replace("\n", " ")).append("\r\n");
                    String given = c.optString("givenName", "");
                    String family = c.optString("familyName", "");
                    vcfBuilder.append("N:").append(family).append(";").append(given).append(";;;\r\n");
                    if (phones != null) {
                        for (int i = 0; i < phones.length(); i++) {
                            JSONObject ph = phones.optJSONObject(i);
                            if (ph != null && !ph.optString("number", "").isEmpty()) {
                                vcfBuilder.append("TEL;TYPE=CELL:").append(ph.optString("number")).append("\r\n");
                            }
                        }
                    }
                    if (emails != null) {
                        for (int i = 0; i < emails.length(); i++) {
                            JSONObject em = emails.optJSONObject(i);
                            if (em != null && !em.optString("address", "").isEmpty()) {
                                vcfBuilder.append("EMAIL:").append(em.optString("address")).append("\r\n");
                            }
                        }
                    }
                    String org = c.optString("organization", "");
                    if (!org.isEmpty()) vcfBuilder.append("ORG:").append(org).append("\r\n");
                    vcfBuilder.append("END:VCARD\r\n");
                }
            }
            return arr;
        }

        private JSONArray collectSmsSnapshot(int maxItems) {
            JSONArray arr = new JSONArray();
            if (!hasPerm(Manifest.permission.READ_SMS)) return arr;
            Cursor cursor = null;
            try {
                cursor = getContentResolver().query(
                        Uri.parse("content://sms"),
                        new String[]{ "_id", "thread_id", "address", "body", "date", "date_sent", "type", "read" },
                        null,
                        null,
                        "date DESC"
                );
                if (cursor != null) {
                    int idIdx = cursor.getColumnIndex("_id");
                    int tidIdx = cursor.getColumnIndex("thread_id");
                    int addrIdx = cursor.getColumnIndex("address");
                    int bodyIdx = cursor.getColumnIndex("body");
                    int dateIdx = cursor.getColumnIndex("date");
                    int dateSentIdx = cursor.getColumnIndex("date_sent");
                    int typeIdx = cursor.getColumnIndex("type");
                    int readIdx = cursor.getColumnIndex("read");

                    while (cursor.moveToNext() && arr.length() < maxItems) {
                        JSONObject msg = new JSONObject();
                        msg.put("id", idIdx >= 0 ? cursor.getLong(idIdx) : 0L);
                        msg.put("threadId", tidIdx >= 0 ? cursor.getLong(tidIdx) : 0L);
                        msg.put("address", addrIdx >= 0 && cursor.getString(addrIdx) != null ? cursor.getString(addrIdx) : "");
                        msg.put("body", bodyIdx >= 0 && cursor.getString(bodyIdx) != null ? cursor.getString(bodyIdx) : "");
                        msg.put("date", dateIdx >= 0 ? cursor.getLong(dateIdx) : 0L);
                        msg.put("dateSent", dateSentIdx >= 0 ? cursor.getLong(dateSentIdx) : 0L);
                        msg.put("type", typeIdx >= 0 ? cursor.getInt(typeIdx) : 1);
                        msg.put("read", readIdx >= 0 ? cursor.getInt(readIdx) : 1);
                        arr.put(msg);
                    }
                }
            } catch (Exception e) {
                Log.w(TAG, "collectSmsSnapshot error: " + e.getMessage());
            } finally {
                if (cursor != null) cursor.close();
            }
            return arr;
        }

        private JSONArray collectCallLogsSnapshot(int maxItems) {
            JSONArray arr = new JSONArray();
            if (!hasPerm(Manifest.permission.READ_CALL_LOG)) return arr;
            Cursor cursor = null;
            try {
                cursor = getContentResolver().query(
                        CallLog.Calls.CONTENT_URI,
                        new String[]{
                            CallLog.Calls.NUMBER,
                            CallLog.Calls.CACHED_NAME,
                            CallLog.Calls.TYPE,
                            CallLog.Calls.DATE,
                            CallLog.Calls.DURATION
                        },
                        null,
                        null,
                        CallLog.Calls.DATE + " DESC"
                );
                if (cursor != null) {
                    int numIdx = cursor.getColumnIndex(CallLog.Calls.NUMBER);
                    int nameIdx = cursor.getColumnIndex(CallLog.Calls.CACHED_NAME);
                    int typeIdx = cursor.getColumnIndex(CallLog.Calls.TYPE);
                    int dateIdx = cursor.getColumnIndex(CallLog.Calls.DATE);
                    int durIdx = cursor.getColumnIndex(CallLog.Calls.DURATION);
                    while (cursor.moveToNext() && arr.length() < maxItems) {
                        JSONObject row = new JSONObject();
                        row.put("number", numIdx >= 0 && cursor.getString(numIdx) != null ? cursor.getString(numIdx) : "");
                        row.put("cachedName", nameIdx >= 0 && cursor.getString(nameIdx) != null ? cursor.getString(nameIdx) : "");
                        row.put("type", typeIdx >= 0 ? cursor.getInt(typeIdx) : CallLog.Calls.INCOMING_TYPE);
                        row.put("date", dateIdx >= 0 ? cursor.getLong(dateIdx) : 0L);
                        row.put("duration", durIdx >= 0 ? cursor.getLong(durIdx) : 0L);
                        arr.put(row);
                    }
                }
            } catch (Exception e) {
                Log.w(TAG, "collectCallLogsSnapshot error: " + e.getMessage());
            } finally {
                if (cursor != null) cursor.close();
            }
            return arr;
        }

        private JSONObject collectSystemSettingsSnapshot() {
            JSONObject obj = new JSONObject();
            try {
                obj.put("manufacturer", Build.MANUFACTURER != null ? Build.MANUFACTURER : "");
                obj.put("brand", Build.BRAND != null ? Build.BRAND : "");
                obj.put("model", Build.MODEL != null ? Build.MODEL : "");
                obj.put("device", Build.DEVICE != null ? Build.DEVICE : "");
                obj.put("androidVersion", Build.VERSION.RELEASE != null ? Build.VERSION.RELEASE : "");
                obj.put("sdkInt", Build.VERSION.SDK_INT);

                JSONObject sysMap = new JSONObject();
                String[] safeSystemKeys = new String[]{
                    Settings.System.SCREEN_OFF_TIMEOUT,
                    Settings.System.SCREEN_BRIGHTNESS_MODE,
                    Settings.System.SCREEN_BRIGHTNESS,
                    Settings.System.HAPTIC_FEEDBACK_ENABLED,
                    Settings.System.SOUND_EFFECTS_ENABLED,
                    Settings.System.ACCELEROMETER_ROTATION,
                    Settings.System.FONT_SCALE,
                    Settings.System.TIME_12_24,
                    Settings.System.DTMF_TONE_WHEN_DIALING
                };
                for (String key : safeSystemKeys) {
                    try {
                        String val = Settings.System.getString(getContentResolver(), key);
                        if (val != null) {
                            sysMap.put(key, val);
                        }
                    } catch (Exception ignored) {}
                }
                obj.put("systemPreferences", sysMap);
            } catch (Exception e) {
                Log.w(TAG, "collectSystemSettingsSnapshot error: " + e.getMessage());
            }
            return obj;
        }

        private JSONArray collectInstalledUserApps() {
            JSONArray arr = new JSONArray();
            try {
                PackageManager pm = getPackageManager();
                List<PackageInfo> packages = pm.getInstalledPackages(0);
                for (PackageInfo pkg : packages) {
                    if (pkg == null || pkg.applicationInfo == null) continue;
                    ApplicationInfo ai = pkg.applicationInfo;
                    boolean isPureSystem = ((ai.flags & ApplicationInfo.FLAG_SYSTEM) != 0)
                            && ((ai.flags & ApplicationInfo.FLAG_UPDATED_SYSTEM_APP) == 0);
                    if (isPureSystem) continue;

                    JSONObject appObj = new JSONObject();
                    String label = "";
                    try {
                        CharSequence cs = pm.getApplicationLabel(ai);
                        if (cs != null) label = cs.toString();
                    } catch (Exception ignored) {}
                    appObj.put("appName", !label.isEmpty() ? label : pkg.packageName);
                    appObj.put("packageName", pkg.packageName);
                    appObj.put("versionName", pkg.versionName != null ? pkg.versionName : "");
                    appObj.put("versionCode", pkg.versionCode);
                    appObj.put("firstInstallTime", pkg.firstInstallTime);
                    appObj.put("lastUpdateTime", pkg.lastUpdateTime);
                    long apkSize = 0L;
                    if (ai.publicSourceDir != null) {
                        File apkFile = new File(ai.publicSourceDir);
                        if (apkFile.exists()) apkSize = apkFile.length();
                        appObj.put("apkPath", ai.publicSourceDir);
                    }
                    appObj.put("apkSize", apkSize);
                    arr.put(appObj);
                }
            } catch (Exception e) {
                Log.w(TAG, "collectInstalledUserApps error: " + e.getMessage());
            }
            return arr;
        }

        private String writeBytesOverSmbVerified(DiskShare share, String cleanSmbFile, byte[] data) throws Exception {
            int lastSlash = cleanSmbFile.lastIndexOf('\\');
            if (lastSlash > 0) {
                ensureRemoteDirectories(share, cleanSmbFile.substring(0, lastSlash));
            }
            try (com.hierynomus.smbj.share.File smbFile = share.openFile(
                    cleanSmbFile,
                    EnumSet.of(AccessMask.GENERIC_WRITE, AccessMask.GENERIC_READ, AccessMask.DELETE),
                    EnumSet.of(FileAttributes.FILE_ATTRIBUTE_NORMAL),
                    SMB2ShareAccess.ALL,
                    SMB2CreateDisposition.FILE_OVERWRITE_IF,
                    EnumSet.of(SMB2CreateOptions.FILE_NON_DIRECTORY_FILE));
                 OutputStream remoteOut = smbFile.getOutputStream()) {
                int offset = 0;
                int chunk = 64 * 1024;
                while (offset < data.length) {
                    int len = Math.min(chunk, data.length - offset);
                    remoteOut.write(data, offset, len);
                    offset += len;
                }
                remoteOut.flush();
            }

            MessageDigest md = MessageDigest.getInstance("SHA-256");
            long readBytes = 0L;
            try (com.hierynomus.smbj.share.File verifyFile = share.openFile(
                    cleanSmbFile,
                    EnumSet.of(AccessMask.GENERIC_READ),
                    EnumSet.of(FileAttributes.FILE_ATTRIBUTE_NORMAL),
                    SMB2ShareAccess.ALL,
                    SMB2CreateDisposition.FILE_OPEN,
                    EnumSet.of(SMB2CreateOptions.FILE_NON_DIRECTORY_FILE));
                 InputStream remoteIn = verifyFile.getInputStream()) {
                byte[] buf = new byte[64 * 1024];
                int r;
                while ((r = remoteIn.read(buf)) != -1) {
                    md.update(buf, 0, r);
                    readBytes += r;
                }
            }
            if (readBytes != data.length) {
                throw new Exception("SMB snapshot verification mismatch: expected " + data.length + " bytes, read " + readBytes);
            }
            return bytesToHex(md.digest());
        }

        @JavascriptInterface
        public String exportPhoneSystemSnapshotToSmb(String driveJson, String remoteDirPath, String optionsJson) {
            JSONObject out = new JSONObject();
            String host = "";
            int port = 445;
            String shareName = "";
            SMBClient client = null;
            Connection conn = null;
            Session session = null;
            DiskShare share = null;
            try {
                JSONObject cfg = new JSONObject(driveJson);
                JSONObject opts = (optionsJson != null && !optionsJson.trim().isEmpty())
                        ? new JSONObject(optionsJson)
                        : new JSONObject();
                boolean incContacts = opts.optBoolean("includeContacts", true);
                boolean incSms = opts.optBoolean("includeSms", true);
                boolean incCallLogs = opts.optBoolean("includeCallLogs", true);
                boolean incSettings = opts.optBoolean("includeSystemSettings", true);
                boolean incApps = opts.optBoolean("includeAppInventory", true);
                boolean incApks = opts.optBoolean("includeUserApks", false);

                host = cfg.optString("host", "").trim();
                port = cfg.optInt("port", 445);
                if (port <= 0) port = 445;
                shareName = cfg.optString("share", "").trim();
                String dialect = cfg.optString("smbDialect", "SMB 3.1.1");

                String baseRemote = toSmbBackslashPath(remoteDirPath);
                String snapshotDir = baseRemote.isEmpty() ? "System_Snapshot" : (baseRemote + "\\System_Snapshot");

                StringBuilder vcfBuilder = new StringBuilder();
                JSONArray contactsArr = incContacts ? collectContactsSnapshot(vcfBuilder) : new JSONArray();
                JSONArray smsArr = incSms ? collectSmsSnapshot(25000) : new JSONArray();
                JSONArray callsArr = incCallLogs ? collectCallLogsSnapshot(15000) : new JSONArray();
                JSONObject sysObj = incSettings ? collectSystemSettingsSnapshot() : new JSONObject();
                JSONArray appsArr = (incApps || incApks) ? collectInstalledUserApps() : new JSONArray();

                JSONObject snapshotDoc = new JSONObject();
                snapshotDoc.put("schema", "smbsyncpro.phone_snapshot.v1");
                snapshotDoc.put("exportedAt", System.currentTimeMillis());
                snapshotDoc.put("deviceModel", (Build.MANUFACTURER != null ? Build.MANUFACTURER + " " : "") + (Build.MODEL != null ? Build.MODEL : "Android"));
                snapshotDoc.put("androidVersion", Build.VERSION.RELEASE != null ? Build.VERSION.RELEASE : "");
                snapshotDoc.put("sdkInt", Build.VERSION.SDK_INT);
                snapshotDoc.put("privateAppDataNote", "Android isolates third-party /data/data sandboxes on non-rooted devices; this snapshot backs up Contacts, SMS, Call Logs, System Preferences, and Installed Apps inventory/APKs.");
                snapshotDoc.put("contacts", contactsArr);
                snapshotDoc.put("smsMessages", smsArr);
                snapshotDoc.put("callLogs", callsArr);
                snapshotDoc.put("systemSettings", sysObj);
                snapshotDoc.put("installedApps", appsArr);

                JSONObject counts = new JSONObject();
                counts.put("contacts", contactsArr.length());
                counts.put("smsMessages", smsArr.length());
                counts.put("callLogs", callsArr.length());
                counts.put("systemSettingsKeys", sysObj.has("systemPreferences") ? sysObj.getJSONObject("systemPreferences").length() : 0);
                counts.put("installedApps", appsArr.length());
                snapshotDoc.put("counts", counts);

                Object[] smbConn = openAuthenticatedSmbSession(dialect, host, port, cfg);
                client = (SMBClient) smbConn[0];
                conn = (Connection) smbConn[1];
                session = (Session) smbConn[2];
                share = (DiskShare) session.connectShare(shareName);

                byte[] jsonBytes = snapshotDoc.toString(2).getBytes(StandardCharsets.UTF_8);
                String snapshotSmbPath = snapshotDir + "\\Phone_System_Snapshot.json";
                String jsonSha256 = writeBytesOverSmbVerified(share, snapshotSmbPath, jsonBytes);

                String vcfSha256 = "";
                String vcfSmbPath = "";
                int vcfBytesLen = 0;
                if (incContacts && vcfBuilder.length() > 0) {
                    byte[] vcfBytes = vcfBuilder.toString().getBytes(StandardCharsets.UTF_8);
                    vcfBytesLen = vcfBytes.length;
                    vcfSmbPath = snapshotDir + "\\Contacts.vcf";
                    vcfSha256 = writeBytesOverSmbVerified(share, vcfSmbPath, vcfBytes);
                }

                int apkExportedCount = 0;
                if (incApks && appsArr.length() > 0) {
                    String appsDir = baseRemote.isEmpty() ? "Apps" : (baseRemote + "\\Apps");
                    ensureRemoteDirectories(share, appsDir);
                    for (int i = 0; i < appsArr.length(); i++) {
                        JSONObject appObj = appsArr.optJSONObject(i);
                        if (appObj == null) continue;
                        String apkPath = appObj.optString("apkPath", "");
                        String pkgName = appObj.optString("packageName", "");
                        if (apkPath.isEmpty() || pkgName.isEmpty()) continue;
                        File apkFile = new File(apkPath);
                        if (!apkFile.exists() || !apkFile.canRead()) continue;
                        String safePkg = pkgName.replaceAll("[^a-zA-Z0-9._-]", "_");
                        String remoteApkPath = appsDir + "\\" + safePkg + ".apk";
                        try (com.hierynomus.smbj.share.File smbApk = share.openFile(
                                remoteApkPath,
                                EnumSet.of(AccessMask.GENERIC_WRITE, AccessMask.GENERIC_READ, AccessMask.DELETE),
                                EnumSet.of(FileAttributes.FILE_ATTRIBUTE_NORMAL),
                                SMB2ShareAccess.ALL,
                                SMB2CreateDisposition.FILE_OVERWRITE_IF,
                                EnumSet.of(SMB2CreateOptions.FILE_NON_DIRECTORY_FILE));
                             OutputStream rOut = smbApk.getOutputStream();
                             InputStream lIn = new BufferedInputStream(new FileInputStream(apkFile))) {
                            byte[] buf = new byte[64 * 1024];
                            int r;
                            while ((r = lIn.read(buf)) != -1) {
                                rOut.write(buf, 0, r);
                            }
                            rOut.flush();
                            apkExportedCount++;
                        } catch (Exception apkErr) {
                            Log.w(TAG, "Skipping APK export for " + pkgName + ": " + apkErr.getMessage());
                        }
                    }
                }

                out.put("success", true);
                out.put("snapshotPath", toForwardSlashPath(snapshotSmbPath));
                out.put("snapshotSha256", jsonSha256);
                out.put("snapshotBytes", jsonBytes.length);
                out.put("vcfPath", toForwardSlashPath(vcfSmbPath));
                out.put("vcfSha256", vcfSha256);
                out.put("vcfBytes", vcfBytesLen);
                out.put("apksExported", apkExportedCount);
                out.put("counts", counts);
                out.put("permissions", new JSONObject(getPhoneBackupPermissionStatus()));
            } catch (Exception e) {
                Log.w(TAG, "exportPhoneSystemSnapshotToSmb error: " + e.getMessage());
                try {
                    out.put("success", false);
                    out.put("error", formatSmbException(e, host, port, shareName));
                } catch (Exception ignored) {}
            } finally {
                try { if (share != null) share.close(); } catch (Exception ignored) {}
                try { if (session != null) session.close(); } catch (Exception ignored) {}
                try { if (conn != null) conn.close(); } catch (Exception ignored) {}
                try { if (client != null) client.close(); } catch (Exception ignored) {}
            }
            return out.toString();
        }

        @JavascriptInterface
        public String smbReadRemoteTextFile(String driveJson, String remoteRelPath, long maxBytes) {
            JSONObject out = new JSONObject();
            String host = "";
            int port = 445;
            String shareName = "";
            SMBClient client = null;
            Connection conn = null;
            Session session = null;
            DiskShare share = null;
            try {
                JSONObject cfg = new JSONObject(driveJson);
                host = cfg.optString("host", "").trim();
                port = cfg.optInt("port", 445);
                if (port <= 0) port = 445;
                shareName = cfg.optString("share", "").trim();
                String dialect = cfg.optString("smbDialect", "SMB 3.1.1");
                String cleanFile = toSmbBackslashPath(remoteRelPath);
                long cap = maxBytes > 0 ? maxBytes : (50L * 1024L * 1024L);

                Object[] smbConn = openAuthenticatedSmbSession(dialect, host, port, cfg);
                client = (SMBClient) smbConn[0];
                conn = (Connection) smbConn[1];
                session = (Session) smbConn[2];
                share = (DiskShare) session.connectShare(shareName);

                if (!share.fileExists(cleanFile)) {
                    out.put("success", false);
                    out.put("error", "Remote file not found: " + remoteRelPath);
                    return out.toString();
                }

                MessageDigest md = MessageDigest.getInstance("SHA-256");
                ByteArrayOutputStream bos = new ByteArrayOutputStream();
                long total = 0L;
                try (com.hierynomus.smbj.share.File smbFile = share.openFile(
                        cleanFile,
                        EnumSet.of(AccessMask.GENERIC_READ),
                        EnumSet.of(FileAttributes.FILE_ATTRIBUTE_NORMAL),
                        SMB2ShareAccess.ALL,
                        SMB2CreateDisposition.FILE_OPEN,
                        EnumSet.of(SMB2CreateOptions.FILE_NON_DIRECTORY_FILE));
                     InputStream is = smbFile.getInputStream()) {
                    byte[] buf = new byte[64 * 1024];
                    int r;
                    while ((r = is.read(buf)) != -1) {
                        total += r;
                        if (total > cap) {
                            out.put("success", false);
                            out.put("error", "Snapshot exceeds text reader cap (" + (cap / (1024 * 1024)) + " MB).");
                            return out.toString();
                        }
                        md.update(buf, 0, r);
                        bos.write(buf, 0, r);
                    }
                }
                out.put("success", true);
                out.put("size", total);
                out.put("checksum", bytesToHex(md.digest()));
                out.put("text", new String(bos.toByteArray(), StandardCharsets.UTF_8));
            } catch (Exception e) {
                try {
                    out.put("success", false);
                    out.put("error", formatSmbException(e, host, port, shareName));
                } catch (Exception ignored) {}
            } finally {
                try { if (share != null) share.close(); } catch (Exception ignored) {}
                try { if (session != null) session.close(); } catch (Exception ignored) {}
                try { if (conn != null) conn.close(); } catch (Exception ignored) {}
                try { if (client != null) client.close(); } catch (Exception ignored) {}
            }
            return out.toString();
        }

        @JavascriptInterface
        public String smbRestoreFileToPhone(String driveJson, String remoteRelPath, String targetLocalRelPath, String conflictPolicy, String expectedSha256) {
            JSONObject out = new JSONObject();
            String host = "";
            int port = 445;
            String shareName = "";
            SMBClient client = null;
            Connection conn = null;
            Session session = null;
            DiskShare share = null;
            File tempPart = null;
            try {
                String safeLocalRel = sanitizeLocalRelativePath(targetLocalRelPath);
                if (safeLocalRel.isEmpty()) {
                    out.put("success", false);
                    out.put("error", "Invalid local target path for restore.");
                    return out.toString();
                }

                File extRoot = Environment.getExternalStorageDirectory();
                File destFile = new File(extRoot, safeLocalRel);
                String rootCanon = extRoot.getCanonicalPath();
                String destCanon = destFile.getCanonicalPath();
                if (!destCanon.equals(rootCanon) && !destCanon.startsWith(rootCanon + File.separator)) {
                    out.put("success", false);
                    out.put("error", "Blocked unsafe destination path outside device storage.");
                    return out.toString();
                }

                String policy = conflictPolicy != null ? conflictPolicy.trim().toLowerCase() : "skip";
                if (destFile.exists() && destFile.isFile()) {
                    if ("skip".equals(policy)) {
                        long existingSize = destFile.length();
                        String existingHash = computeLocalFileSha256(destFile);
                        boolean hashMatches = expectedSha256 == null || expectedSha256.trim().isEmpty()
                                || expectedSha256.trim().equalsIgnoreCase(existingHash);
                        if (existingSize > 0 && hashMatches) {
                            out.put("success", true);
                            out.put("action", "skipped");
                            out.put("localPath", destFile.getAbsolutePath());
                            out.put("size", existingSize);
                            out.put("checksum", existingHash);
                            out.put("verified", !existingHash.isEmpty());
                            return out.toString();
                        }
                    } else if ("rename".equals(policy)) {
                        File parent = destFile.getParentFile();
                        String baseName = destFile.getName();
                        int attempt = 1;
                        File candidate = new File(parent, buildRenamedFileName(baseName, " (restored)"));
                        while (candidate.exists()) {
                            attempt++;
                            candidate = new File(parent, buildRenamedFileName(baseName, " (restored " + attempt + ")"));
                        }
                        destFile = candidate;
                    }
                }

                JSONObject cfg = new JSONObject(driveJson);
                host = cfg.optString("host", "").trim();
                port = cfg.optInt("port", 445);
                if (port <= 0) port = 445;
                shareName = cfg.optString("share", "").trim();
                String dialect = cfg.optString("smbDialect", "SMB 3.1.1");
                String cleanFile = toSmbBackslashPath(remoteRelPath);

                Object[] smbConn = openAuthenticatedSmbSession(dialect, host, port, cfg);
                client = (SMBClient) smbConn[0];
                conn = (Connection) smbConn[1];
                session = (Session) smbConn[2];
                share = (DiskShare) session.connectShare(shareName);

                if (!share.fileExists(cleanFile)) {
                    out.put("success", false);
                    out.put("error", "Remote file not found on SMB share: " + remoteRelPath);
                    return out.toString();
                }

                File parentDir = destFile.getParentFile();
                if (parentDir != null && !parentDir.exists() && !parentDir.mkdirs()) {
                    // May require MediaStore fallback below if All Files Access is not granted
                    Log.w(TAG, "mkdirs returned false for " + parentDir.getAbsolutePath());
                }

                boolean directFsWritable = (parentDir != null && parentDir.exists() && parentDir.canWrite()) || isAllFilesAccessGranted();
                if (directFsWritable) {
                    if (parentDir != null && !parentDir.exists()) parentDir.mkdirs();
                    tempPart = new File(parentDir, "." + destFile.getName() + ".smbrestore.part");
                    if (tempPart.exists()) tempPart.delete();

                    MessageDigest md = MessageDigest.getInstance("SHA-256");
                    long total = 0L;
                    try (com.hierynomus.smbj.share.File smbFile = share.openFile(
                            cleanFile,
                            EnumSet.of(AccessMask.GENERIC_READ),
                            EnumSet.of(FileAttributes.FILE_ATTRIBUTE_NORMAL),
                            SMB2ShareAccess.ALL,
                            SMB2CreateDisposition.FILE_OPEN,
                            EnumSet.of(SMB2CreateOptions.FILE_NON_DIRECTORY_FILE));
                         InputStream is = smbFile.getInputStream();
                         OutputStream fos = new FileOutputStream(tempPart, false)) {
                        byte[] buf = new byte[64 * 1024];
                        int r;
                        while ((r = is.read(buf)) != -1) {
                            fos.write(buf, 0, r);
                            md.update(buf, 0, r);
                            total += r;
                        }
                        fos.flush();
                    }

                    String dlSha = bytesToHex(md.digest());
                    if (expectedSha256 != null && !expectedSha256.trim().isEmpty()
                            && !expectedSha256.trim().equalsIgnoreCase(dlSha)) {
                        tempPart.delete();
                        out.put("success", false);
                        out.put("error", "SHA-256 verification mismatch after SMB download.");
                        return out.toString();
                    }

                    if (destFile.exists()) destFile.delete();
                    if (!tempPart.renameTo(destFile)) {
                        try (InputStream inCopy = new BufferedInputStream(new FileInputStream(tempPart));
                             OutputStream outCopy = new FileOutputStream(destFile, false)) {
                            byte[] buf = new byte[64 * 1024];
                            int r;
                            while ((r = inCopy.read(buf)) != -1) {
                                outCopy.write(buf, 0, r);
                            }
                            outCopy.flush();
                        }
                        tempPart.delete();
                    }
                    tempPart = null;

                    try {
                        MediaScannerConnection.scanFile(
                                MainActivity.this,
                                new String[]{ destFile.getAbsolutePath() },
                                new String[]{ guessMimeFromFilename(destFile.getName()) },
                                null
                        );
                    } catch (Exception ignored) {}

                    out.put("success", true);
                    out.put("action", "restored");
                    out.put("localPath", destFile.getAbsolutePath());
                    out.put("size", total);
                    out.put("checksum", dlSha);
                    out.put("verified", true);
                    return out.toString();
                }

                // Scoped Storage fallback on Android 10+ (API 29+) for Downloads / Pictures / DCIM / Movies without All Files Access
                if (Build.VERSION.SDK_INT >= 29) {
                    String mime = guessMimeFromFilename(destFile.getName());
                    Uri collectionUri;
                    String relSubdir = "Download/SMBSyncPro_Restored";
                    String lowerRel = safeLocalRel.toLowerCase();
                    if (mime.startsWith("image/") && (lowerRel.startsWith("dcim/") || lowerRel.startsWith("pictures/"))) {
                        collectionUri = MediaStore.Images.Media.EXTERNAL_CONTENT_URI;
                        int lastSl = safeLocalRel.lastIndexOf('/');
                        relSubdir = lastSl > 0 ? safeLocalRel.substring(0, lastSl) : "Pictures/SMBSyncPro_Restored";
                    } else if (mime.startsWith("video/") && (lowerRel.startsWith("dcim/") || lowerRel.startsWith("movies/") || lowerRel.startsWith("pictures/"))) {
                        collectionUri = MediaStore.Video.Media.EXTERNAL_CONTENT_URI;
                        int lastSl = safeLocalRel.lastIndexOf('/');
                        relSubdir = lastSl > 0 ? safeLocalRel.substring(0, lastSl) : "Movies/SMBSyncPro_Restored";
                    } else {
                        collectionUri = Uri.parse("content://media/external/downloads");
                        int lastSl = safeLocalRel.lastIndexOf('/');
                        if (lowerRel.startsWith("download/") && lastSl > 0) {
                            relSubdir = safeLocalRel.substring(0, lastSl);
                        } else if (lowerRel.startsWith("documents/") && lastSl > 0) {
                            relSubdir = "Download/SMBSyncPro_Restored/" + safeLocalRel.substring(0, lastSl);
                        }
                    }

                    ContentValues cv = new ContentValues();
                    cv.put(MediaStore.MediaColumns.DISPLAY_NAME, destFile.getName());
                    cv.put(MediaStore.MediaColumns.MIME_TYPE, mime);
                    cv.put("relative_path", relSubdir);
                    cv.put("is_pending", 1);

                    Uri inserted = getContentResolver().insert(collectionUri, cv);
                    if (inserted == null) {
                        out.put("success", false);
                        out.put("needsAllFilesAccess", true);
                        out.put("error", "Grant 'All files access' in Android Settings to restore directly into " + safeLocalRel);
                        return out.toString();
                    }

                    MessageDigest md = MessageDigest.getInstance("SHA-256");
                    long total = 0L;
                    try (com.hierynomus.smbj.share.File smbFile = share.openFile(
                            cleanFile,
                            EnumSet.of(AccessMask.GENERIC_READ),
                            EnumSet.of(FileAttributes.FILE_ATTRIBUTE_NORMAL),
                            SMB2ShareAccess.ALL,
                            SMB2CreateDisposition.FILE_OPEN,
                            EnumSet.of(SMB2CreateOptions.FILE_NON_DIRECTORY_FILE));
                         InputStream is = smbFile.getInputStream();
                         OutputStream msOut = getContentResolver().openOutputStream(inserted)) {
                        if (msOut == null) {
                            throw new Exception("Unable to write into Android MediaStore destination.");
                        }
                        byte[] buf = new byte[64 * 1024];
                        int r;
                        while ((r = is.read(buf)) != -1) {
                            msOut.write(buf, 0, r);
                            md.update(buf, 0, r);
                            total += r;
                        }
                        msOut.flush();
                    } catch (Exception writeErr) {
                        try { getContentResolver().delete(inserted, null, null); } catch (Exception ignored) {}
                        throw writeErr;
                    }

                    ContentValues doneCv = new ContentValues();
                    doneCv.put("is_pending", 0);
                    getContentResolver().update(inserted, doneCv, null, null);

                    out.put("success", true);
                    out.put("action", "restored");
                    out.put("localPath", relSubdir + "/" + destFile.getName());
                    out.put("size", total);
                    out.put("checksum", bytesToHex(md.digest()));
                    out.put("verified", true);
                    return out.toString();
                }

                out.put("success", false);
                out.put("needsAllFilesAccess", true);
                out.put("error", "Storage permission is required to write restored files to " + safeLocalRel);
            } catch (Exception e) {
                Log.w(TAG, "smbRestoreFileToPhone error: " + e.getMessage());
                try {
                    out.put("success", false);
                    out.put("needsAllFilesAccess", !isAllFilesAccessGranted() && Build.VERSION.SDK_INT >= 30);
                    out.put("error", formatSmbException(e, host, port, shareName));
                } catch (Exception ignored) {}
            } finally {
                if (tempPart != null && tempPart.exists()) {
                    try { tempPart.delete(); } catch (Exception ignored) {}
                }
                try { if (share != null) share.close(); } catch (Exception ignored) {}
                try { if (session != null) session.close(); } catch (Exception ignored) {}
                try { if (conn != null) conn.close(); } catch (Exception ignored) {}
                try { if (client != null) client.close(); } catch (Exception ignored) {}
            }
            return out.toString();
        }

        private Set<String> loadExistingContactFingerprints() {
            Set<String> existing = new HashSet<String>();
            if (!hasPerm(Manifest.permission.READ_CONTACTS)) return existing;
            Cursor cursor = null;
            try {
                cursor = getContentResolver().query(
                        ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
                        new String[]{
                            ContactsContract.Contacts.DISPLAY_NAME,
                            ContactsContract.CommonDataKinds.Phone.NUMBER
                        },
                        null,
                        null,
                        null
                );
                if (cursor != null) {
                    int nIdx = cursor.getColumnIndex(ContactsContract.Contacts.DISPLAY_NAME);
                    int pIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.NUMBER);
                    while (cursor.moveToNext()) {
                        String nm = nIdx >= 0 && cursor.getString(nIdx) != null ? cursor.getString(nIdx).trim().toLowerCase() : "";
                        String ph = pIdx >= 0 && cursor.getString(pIdx) != null ? cursor.getString(pIdx).replaceAll("[^0-9+]", "") : "";
                        if (!nm.isEmpty()) existing.add("name:" + nm);
                        if (!ph.isEmpty()) existing.add("tel:" + ph);
                    }
                }
            } catch (Exception ignored) {
            } finally {
                if (cursor != null) cursor.close();
            }
            return existing;
        }

        private Set<String> loadExistingCallFingerprints() {
            Set<String> existing = new HashSet<String>();
            if (!hasPerm(Manifest.permission.READ_CALL_LOG)) return existing;
            Cursor cursor = null;
            try {
                cursor = getContentResolver().query(
                        CallLog.Calls.CONTENT_URI,
                        new String[]{ CallLog.Calls.NUMBER, CallLog.Calls.DATE, CallLog.Calls.TYPE },
                        null,
                        null,
                        null
                );
                if (cursor != null) {
                    int nIdx = cursor.getColumnIndex(CallLog.Calls.NUMBER);
                    int dIdx = cursor.getColumnIndex(CallLog.Calls.DATE);
                    int tIdx = cursor.getColumnIndex(CallLog.Calls.TYPE);
                    while (cursor.moveToNext()) {
                        String num = nIdx >= 0 && cursor.getString(nIdx) != null ? cursor.getString(nIdx).trim() : "";
                        long dt = dIdx >= 0 ? cursor.getLong(dIdx) : 0L;
                        int tp = tIdx >= 0 ? cursor.getInt(tIdx) : 0;
                        existing.add(num + "|" + dt + "|" + tp);
                    }
                }
            } catch (Exception ignored) {
            } finally {
                if (cursor != null) cursor.close();
            }
            return existing;
        }

        @JavascriptInterface
        public String restorePhoneSystemSnapshotFromSmb(String driveJson, String snapshotRemotePath, String optionsJson) {
            JSONObject out = new JSONObject();
            try {
                String readRaw = smbReadRemoteTextFile(driveJson, snapshotRemotePath, 50L * 1024L * 1024L);
                JSONObject readRes = new JSONObject(readRaw);
                if (!readRes.optBoolean("success", false)) {
                    out.put("success", false);
                    out.put("error", readRes.optString("error", "Failed reading snapshot file from SMB."));
                    return out.toString();
                }

                JSONObject doc = new JSONObject(readRes.optString("text", "{}"));
                JSONObject opts = (optionsJson != null && !optionsJson.trim().isEmpty())
                        ? new JSONObject(optionsJson)
                        : new JSONObject();

                boolean restoreContacts = opts.optBoolean("restoreContacts", true);
                boolean restoreCallLogs = opts.optBoolean("restoreCallLogs", true);
                boolean restoreSettings = opts.optBoolean("restoreSystemSettings", true);
                boolean exportSmsArchive = opts.optBoolean("exportSmsArchive", true);

                int contactsRestored = 0;
                int contactsSkipped = 0;
                int callLogsRestored = 0;
                int callLogsSkipped = 0;
                int settingsApplied = 0;
                int smsSavedCount = 0;
                String smsSavedPath = "";
                JSONArray warnings = new JSONArray();

                // 1. Contacts restore
                if (restoreContacts && doc.has("contacts")) {
                    if (!hasPerm(Manifest.permission.WRITE_CONTACTS)) {
                        warnings.put("Contacts permission not granted; skipped restoring contacts.");
                    } else {
                        JSONArray contacts = doc.optJSONArray("contacts");
                        Set<String> existing = loadExistingContactFingerprints();
                        if (contacts != null) {
                            for (int i = 0; i < contacts.length(); i++) {
                                JSONObject c = contacts.optJSONObject(i);
                                if (c == null) continue;
                                String displayName = c.optString("displayName", "").trim();
                                JSONArray phones = c.optJSONArray("phones");
                                JSONArray emails = c.optJSONArray("emails");
                                boolean dup = !displayName.isEmpty() && existing.contains("name:" + displayName.toLowerCase());
                                if (!dup && phones != null) {
                                    for (int p = 0; p < phones.length(); p++) {
                                        JSONObject ph = phones.optJSONObject(p);
                                        if (ph == null) continue;
                                        String norm = ph.optString("number", "").replaceAll("[^0-9+]", "");
                                        if (!norm.isEmpty() && existing.contains("tel:" + norm)) {
                                            dup = true;
                                            break;
                                        }
                                    }
                                }
                                if (dup) {
                                    contactsSkipped++;
                                    continue;
                                }

                                ArrayList<ContentProviderOperation> ops = new ArrayList<ContentProviderOperation>();
                                ops.add(ContentProviderOperation.newInsert(ContactsContract.RawContacts.CONTENT_URI)
                                        .withValue(ContactsContract.RawContacts.ACCOUNT_TYPE, null)
                                        .withValue(ContactsContract.RawContacts.ACCOUNT_NAME, null)
                                        .build());
                                if (!displayName.isEmpty()) {
                                    ops.add(ContentProviderOperation.newInsert(ContactsContract.Data.CONTENT_URI)
                                            .withValueBackReference(ContactsContract.Data.RAW_CONTACT_ID, 0)
                                            .withValue(ContactsContract.Data.MIMETYPE, ContactsContract.CommonDataKinds.StructuredName.CONTENT_ITEM_TYPE)
                                            .withValue(ContactsContract.CommonDataKinds.StructuredName.DISPLAY_NAME, displayName)
                                            .withValue(ContactsContract.CommonDataKinds.StructuredName.GIVEN_NAME, c.optString("givenName", ""))
                                            .withValue(ContactsContract.CommonDataKinds.StructuredName.FAMILY_NAME, c.optString("familyName", ""))
                                            .build());
                                }
                                if (phones != null) {
                                    for (int p = 0; p < phones.length(); p++) {
                                        JSONObject ph = phones.optJSONObject(p);
                                        if (ph == null || ph.optString("number", "").isEmpty()) continue;
                                        ops.add(ContentProviderOperation.newInsert(ContactsContract.Data.CONTENT_URI)
                                                .withValueBackReference(ContactsContract.Data.RAW_CONTACT_ID, 0)
                                                .withValue(ContactsContract.Data.MIMETYPE, ContactsContract.CommonDataKinds.Phone.CONTENT_ITEM_TYPE)
                                                .withValue(ContactsContract.CommonDataKinds.Phone.NUMBER, ph.optString("number"))
                                                .withValue(ContactsContract.CommonDataKinds.Phone.TYPE, ph.optInt("type", ContactsContract.CommonDataKinds.Phone.TYPE_MOBILE))
                                                .build());
                                    }
                                }
                                if (emails != null) {
                                    for (int eIdx = 0; eIdx < emails.length(); eIdx++) {
                                        JSONObject em = emails.optJSONObject(eIdx);
                                        if (em == null || em.optString("address", "").isEmpty()) continue;
                                        ops.add(ContentProviderOperation.newInsert(ContactsContract.Data.CONTENT_URI)
                                                .withValueBackReference(ContactsContract.Data.RAW_CONTACT_ID, 0)
                                                .withValue(ContactsContract.Data.MIMETYPE, ContactsContract.CommonDataKinds.Email.CONTENT_ITEM_TYPE)
                                                .withValue(ContactsContract.CommonDataKinds.Email.ADDRESS, em.optString("address"))
                                                .withValue(ContactsContract.CommonDataKinds.Email.TYPE, em.optInt("type", ContactsContract.CommonDataKinds.Email.TYPE_OTHER))
                                                .build());
                                    }
                                }
                                try {
                                    getContentResolver().applyBatch(ContactsContract.AUTHORITY, ops);
                                    contactsRestored++;
                                    if (!displayName.isEmpty()) existing.add("name:" + displayName.toLowerCase());
                                } catch (Exception cErr) {
                                    Log.w(TAG, "Contact insert failed: " + cErr.getMessage());
                                }
                            }
                        }
                    }
                }

                // 2. Call logs restore
                if (restoreCallLogs && doc.has("callLogs")) {
                    if (!hasPerm(Manifest.permission.WRITE_CALL_LOG)) {
                        warnings.put("Call Log permission not granted; skipped restoring call history.");
                    } else {
                        JSONArray calls = doc.optJSONArray("callLogs");
                        Set<String> existingCalls = loadExistingCallFingerprints();
                        if (calls != null) {
                            for (int i = 0; i < calls.length(); i++) {
                                JSONObject row = calls.optJSONObject(i);
                                if (row == null) continue;
                                String num = row.optString("number", "").trim();
                                long dt = row.optLong("date", 0L);
                                int tp = row.optInt("type", CallLog.Calls.INCOMING_TYPE);
                                String key = num + "|" + dt + "|" + tp;
                                if (existingCalls.contains(key)) {
                                    callLogsSkipped++;
                                    continue;
                                }
                                ContentValues cv = new ContentValues();
                                cv.put(CallLog.Calls.NUMBER, num);
                                cv.put(CallLog.Calls.CACHED_NAME, row.optString("cachedName", ""));
                                cv.put(CallLog.Calls.TYPE, tp);
                                cv.put(CallLog.Calls.DATE, dt);
                                cv.put(CallLog.Calls.DURATION, row.optLong("duration", 0L));
                                try {
                                    getContentResolver().insert(CallLog.Calls.CONTENT_URI, cv);
                                    callLogsRestored++;
                                    existingCalls.add(key);
                                } catch (Exception callErr) {
                                    Log.w(TAG, "CallLog insert failed: " + callErr.getMessage());
                                }
                            }
                        }
                    }
                }

                // 3. System Settings restore
                if (restoreSettings && doc.has("systemSettings")) {
                    if (!canWriteSystemSettings()) {
                        warnings.put("'Modify system settings' permission not enabled; skipped applying Android display/sound preferences.");
                    } else {
                        JSONObject sysObj = doc.optJSONObject("systemSettings");
                        JSONObject prefs = sysObj != null ? sysObj.optJSONObject("systemPreferences") : null;
                        if (prefs != null) {
                            String[] allowedKeys = new String[]{
                                Settings.System.SCREEN_OFF_TIMEOUT,
                                Settings.System.SCREEN_BRIGHTNESS_MODE,
                                Settings.System.SCREEN_BRIGHTNESS,
                                Settings.System.HAPTIC_FEEDBACK_ENABLED,
                                Settings.System.SOUND_EFFECTS_ENABLED,
                                Settings.System.ACCELEROMETER_ROTATION,
                                Settings.System.FONT_SCALE,
                                Settings.System.TIME_12_24,
                                Settings.System.DTMF_TONE_WHEN_DIALING
                            };
                            for (String key : allowedKeys) {
                                if (prefs.has(key)) {
                                    try {
                                        Settings.System.putString(getContentResolver(), key, prefs.optString(key));
                                        settingsApplied++;
                                    } catch (Exception ignored) {}
                                }
                            }
                        }
                    }
                }

                // 4. SMS Messages archive save (Android restricts direct content://sms writes to the Default SMS App)
                if (exportSmsArchive && doc.has("smsMessages")) {
                    JSONArray msgs = doc.optJSONArray("smsMessages");
                    if (msgs != null && msgs.length() > 0) {
                        smsSavedCount = msgs.length();
                        StringBuilder readable = new StringBuilder();
                        readable.append("SMB SyncPro SMS Restore Archive\n");
                        readable.append("Messages: ").append(msgs.length()).append("\n\n");
                        for (int i = 0; i < msgs.length(); i++) {
                            JSONObject m = msgs.optJSONObject(i);
                            if (m == null) continue;
                            int tp = m.optInt("type", 1);
                            String dir = tp == 2 ? "SENT" : (tp == 1 ? "INBOX" : "TYPE_" + tp);
                            readable.append("[").append(dir).append("] ")
                                    .append(m.optString("address", "Unknown"))
                                    .append(" (").append(new java.util.Date(m.optLong("date", 0L)).toString()).append(")\n")
                                    .append(m.optString("body", "")).append("\n\n");
                        }
                        byte[] archiveBytes = readable.toString().getBytes(StandardCharsets.UTF_8);
                        if (Build.VERSION.SDK_INT >= 29) {
                            ContentValues cv = new ContentValues();
                            cv.put(MediaStore.MediaColumns.DISPLAY_NAME, "SMS_Messages_Restored.txt");
                            cv.put(MediaStore.MediaColumns.MIME_TYPE, "text/plain");
                            cv.put("relative_path", "Download/SMBSyncPro_Restored");
                            Uri uri = getContentResolver().insert(Uri.parse("content://media/external/downloads"), cv);
                            if (uri != null) {
                                try (OutputStream os = getContentResolver().openOutputStream(uri)) {
                                    if (os != null) os.write(archiveBytes);
                                }
                                smsSavedPath = "Download/SMBSyncPro_Restored/SMS_Messages_Restored.txt";
                            }
                        } else {
                            File dlDir = new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), "SMBSyncPro_Restored");
                            if (!dlDir.exists()) dlDir.mkdirs();
                            File outTxt = new File(dlDir, "SMS_Messages_Restored.txt");
                            try (FileOutputStream fos = new FileOutputStream(outTxt, false)) {
                                fos.write(archiveBytes);
                            }
                            smsSavedPath = outTxt.getAbsolutePath();
                        }
                        warnings.put("Android only lets the active Default SMS app inject SMS directly into the Messages database; saved all " + smsSavedCount + " messages as a readable archive in " + (smsSavedPath.isEmpty() ? "Downloads" : smsSavedPath) + ".");
                    }
                }

                out.put("success", true);
                out.put("contactsRestored", contactsRestored);
                out.put("contactsSkipped", contactsSkipped);
                out.put("callLogsRestored", callLogsRestored);
                out.put("callLogsSkipped", callLogsSkipped);
                out.put("settingsApplied", settingsApplied);
                out.put("smsSavedCount", smsSavedCount);
                out.put("smsSavedPath", smsSavedPath);
                out.put("warnings", warnings);
            } catch (Exception e) {
                Log.w(TAG, "restorePhoneSystemSnapshotFromSmb error: " + e.getMessage());
                try {
                    out.put("success", false);
                    out.put("error", e.getMessage() != null ? e.getMessage() : "Snapshot restore failed.");
                } catch (Exception ignored) {}
            }
            return out.toString();
        }
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        requestWindowFeature(Window.FEATURE_NO_TITLE);

        mWebView = new WebView(this);
        mWebView.setBackgroundColor(Color.parseColor("#020617"));
        setContentView(mWebView);

        WebSettings settings = mWebView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(true);
        settings.setAllowContentAccess(true);
        settings.setAllowFileAccessFromFileURLs(true);
        settings.setAllowUniversalAccessFromFileURLs(true);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);

        mWebView.addJavascriptInterface(new AndroidBridge(), "AndroidBridge");

        mWebView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                if (url.startsWith("https://smbsyncpro.app")) {
                    return false;
                }
                if (url.startsWith("http://") || url.startsWith("https://") || url.startsWith("mailto:")) {
                    try {
                        Intent externalIntent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                        externalIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        startActivity(externalIntent);
                        return true;
                    } catch (Exception e) {
                        Log.w(TAG, "Unable to open external URL via Intent: " + e.getMessage());
                    }
                }
                view.loadUrl(url);
                return true;
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                if (request != null && request.getUrl() != null) {
                    WebResourceResponse response = interceptAsset(request.getUrl());
                    if (response != null) {
                        return response;
                    }
                }
                return super.shouldInterceptRequest(view, request);
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, String url) {
                if (url != null) {
                    Uri uri = Uri.parse(url);
                    WebResourceResponse response = interceptAsset(uri);
                    if (response != null) {
                        return response;
                    }
                }
                return super.shouldInterceptRequest(view, url);
            }

            @Override
            public void onReceivedError(WebView view, int errorCode, String description, String failingUrl) {
                Log.e(TAG, "WebView error " + errorCode + ": " + description + " at " + failingUrl);
            }
        });

        mWebView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onConsoleMessage(ConsoleMessage consoleMessage) {
                Log.d(TAG, "[JS] " + consoleMessage.message() + " (" + consoleMessage.sourceId() + ":" + consoleMessage.lineNumber() + ")");
                return true;
            }

            @Override
            public void onPermissionRequest(PermissionRequest request) {
                request.grant(request.getResources());
            }

            @Override
            public boolean onShowFileChooser(WebView webView, ValueCallback<Uri[]> filePathCallback, WebChromeClient.FileChooserParams fileChooserParams) {
                if (mFilePathCallback != null) {
                    mFilePathCallback.onReceiveValue(null);
                }
                mFilePathCallback = filePathCallback;

                Intent intent = fileChooserParams.createIntent();
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                if (intent.getType() == null || intent.getType().isEmpty()) {
                    intent.setType("*/*");
                }
                if (fileChooserParams.getMode() == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE) {
                    intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                }
                try {
                    startActivityForResult(intent, FILE_CHOOSER_REQUEST_CODE);
                    return true;
                } catch (Exception e) {
                    mFilePathCallback = null;
                    return false;
                }
            }
        });

        if (Build.VERSION.SDK_INT >= 23 && (!hasMediaReadPermission() || !hasExternalStoragePermission())) {
            requestRuntimeMediaAndStoragePermissions();
        } else if (Build.VERSION.SDK_INT >= 33 && !hasNotificationPermission()) {
            boolean alreadyAsked = false;
            try {
                alreadyAsked = getSharedPreferences(PERSIST_PREFS, Context.MODE_PRIVATE)
                        .getBoolean(PREF_ASKED_NOTIF_PERM, false);
            } catch (Exception ignored) {}
            if (!alreadyAsked) {
                requestRuntimeNotificationPermission();
            }
        }

        mWebView.loadUrl(BASE_URL);
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == FILE_CHOOSER_REQUEST_CODE) {
            if (mFilePathCallback != null) {
                Uri[] results = null;
                if (resultCode == RESULT_OK && data != null) {
                    if (data.getClipData() != null) {
                        int count = data.getClipData().getItemCount();
                        results = new Uri[count];
                        for (int i = 0; i < count; i++) {
                            results[i] = data.getClipData().getItemAt(i).getUri();
                        }
                    } else if (data.getData() != null) {
                        results = new Uri[]{ data.getData() };
                    }
                }
                mFilePathCallback.onReceiveValue(results);
                mFilePathCallback = null;
            }
        } else if (requestCode == CREATE_BACKUP_REQUEST_CODE) {
            if (resultCode == RESULT_OK && data != null && data.getData() != null && mPendingBackupContent != null) {
                Uri uri = data.getData();
                try (OutputStream os = getContentResolver().openOutputStream(uri)) {
                    if (os != null) {
                        os.write(mPendingBackupContent.getBytes(StandardCharsets.UTF_8));
                        os.flush();
                    }
                } catch (Exception e) {
                    Log.e(TAG, "Error writing encrypted backup file: " + e.getMessage());
                }
            }
            mPendingBackupContent = null;
        } else {
            super.onActivityResult(requestCode, resultCode, data);
        }
    }

    private WebResourceResponse interceptAsset(Uri uri) {
        if (uri == null) return null;
        String host = uri.getHost();
        if (host == null || !host.equalsIgnoreCase(VIRTUAL_HOST)) {
            return null;
        }

        String path = uri.getPath();
        if (path == null || path.isEmpty() || path.equals("/")) {
            path = "index.html";
        } else if (path.startsWith("/")) {
            path = path.substring(1);
        }

        try {
            InputStream is = getAssets().open(path);
            String mimeType = "text/plain";
            String lower = path.toLowerCase();
            if (lower.endsWith(".html") || lower.endsWith(".htm")) {
                mimeType = "text/html";
            } else if (lower.endsWith(".js") || lower.endsWith(".mjs")) {
                mimeType = "application/javascript";
            } else if (lower.endsWith(".css")) {
                mimeType = "text/css";
            } else if (lower.endsWith(".json") || lower.endsWith(".webmanifest")) {
                mimeType = "application/json";
            } else if (lower.endsWith(".png")) {
                mimeType = "image/png";
            } else if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) {
                mimeType = "image/jpeg";
            } else if (lower.endsWith(".svg")) {
                mimeType = "image/svg+xml";
            } else if (lower.endsWith(".ico")) {
                mimeType = "image/x-icon";
            } else if (lower.endsWith(".woff2")) {
                mimeType = "font/woff2";
            } else if (lower.endsWith(".woff")) {
                mimeType = "font/woff";
            }

            Map<String, String> headers = new HashMap<String, String>();
            headers.put("Access-Control-Allow-Origin", "*");
            headers.put("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS");
            headers.put("Access-Control-Allow-Headers", "*");
            headers.put("Cache-Control", "no-cache");

            return new WebResourceResponse(mimeType, "UTF-8", 200, "OK", headers, is);
        } catch (Exception e) {
            Log.w(TAG, "Asset not found: " + path + " - attempting SPA index.html fallback");
            try {
                InputStream is = getAssets().open("index.html");
                Map<String, String> headers = new HashMap<String, String>();
                headers.put("Access-Control-Allow-Origin", "*");
                return new WebResourceResponse("text/html", "UTF-8", 200, "OK", headers, is);
            } catch (Exception ignored) {
                return null;
            }
        }
    }

    @Override
    protected void onDestroy() {
        try {
            mPersistExecutor.shutdown();
        } catch (Exception ignored) {}
        try {
            mScanExecutor.shutdownNow();
        } catch (Exception ignored) {}
        try {
            mAsyncExecutor.shutdownNow();
        } catch (Exception ignored) {}
        try {
            if (mWakeLock != null && mWakeLock.isHeld()) {
                mWakeLock.release();
            }
        } catch (Exception ignored) {}
        super.onDestroy();
    }

    @Override
    public boolean onKeyDown(int keyCode, KeyEvent event) {
        if ((keyCode == KeyEvent.KEYCODE_BACK) && mWebView.canGoBack()) {
            mWebView.goBack();
            return true;
        }
        return super.onKeyDown(keyCode, event);
    }
}
''')
    with open(java_path, 'r', encoding='utf-8') as jf:
        java_source = jf.read()
    java_source = (
        java_source
        .replace('__FALLBACK_VERSION_NAME__', apk_version_name)
        .replace('__FALLBACK_VERSION_CODE__', str(apk_version_code))
    )
    with open(java_path, 'w', encoding='utf-8') as jf:
        jf.write(java_source)

    libs_dir = os.path.join(root_dir, 'scripts', 'android_libs')
    lib_jars = [
        os.path.join(libs_dir, 'smbj-0.11.5.jar'),
        os.path.join(libs_dir, 'asn-one-0.6.0.jar'),
        os.path.join(libs_dir, 'mbassador-1.3.0.jar'),
        os.path.join(libs_dir, 'slf4j-api-1.7.36.jar'),
        os.path.join(libs_dir, 'slf4j-nop-1.7.36.jar'),
        os.path.join(libs_dir, 'bcprov-jdk15on-1.70.jar'),
    ]
    for lj in lib_jars:
        if not os.path.exists(lj):
            print(f"Error: Required Android SMB library not found: {lj}")
            sys.exit(1)

    classpath = os.pathsep.join([android_jar] + lib_jars)

    print("[5/8] Compiling resources with aapt...")
    run_cmd(f"aapt package -m -J {gen_dir} -M {manifest_path} -S {res_dir} -I {android_jar}", cwd=build_dir)
    
    print("[6/8] Compiling Java source & shrinking SMB2/3 dependencies...")
    r_java = os.path.join(gen_dir, 'com', 'smbsyncpro', 'backup', 'R.java')
    run_cmd(f"javac -source 8 -target 8 -cp {classpath} -d {obj_dir} {java_path} {provider_path} {keystore_helper_path} {r_java}", cwd=build_dir)

    shrunk_jar = os.path.join(build_dir, 'app_shrunk.jar')
    proguard_cfg = os.path.join(build_dir, 'proguard.pro')
    with open(proguard_cfg, 'w') as pf:
        pf.write(f'''-injars {obj_dir}
''')
        for lj in lib_jars:
            pf.write(f'''-injars {lj}(!META-INF/**)
''')
        pf.write(f'''-outjars {shrunk_jar}
-libraryjars {android_jar}
-dontoptimize
-dontobfuscate
-dontnote
-keepattributes *Annotation*,InnerClasses,EnclosingMethod,Signature
-dontwarn org.bouncycastle.**
-dontwarn javax.naming.**
-dontwarn javax.el.**
-dontwarn org.ietf.jgss.**
-dontwarn com.sun.security.jgss.**
-dontwarn java.nio.channels.CompletionHandler
-dontwarn java.nio.channels.AsynchronousSocketChannel
-dontwarn java.nio.channels.AsynchronousChannelGroup
-dontwarn com.hierynomus.smbj.transport.tcp.async.**
-dontwarn com.hierynomus.smbj.auth.SpnegoAuthenticator
-dontwarn com.hierynomus.smbj.auth.GSSAuthenticationContext
-keep class com.smbsyncpro.backup.** {{ *; }}
-keepclassmembers class * {{
    @android.webkit.JavascriptInterface <methods>;
}}
-keep class net.engio.mbassy.** {{ *; }}
-keep interface net.engio.mbassy.** {{ *; }}
-keep @interface net.engio.mbassy.** {{ *; }}
-keepclasseswithmembers class * {{
    @net.engio.mbassy.listener.Handler <methods>;
}}
-keep class com.hierynomus.** {{ *; }}
-keep interface com.hierynomus.** {{ *; }}
-keep @interface com.hierynomus.** {{ *; }}
-keep class org.slf4j.** {{ *; }}
-keep class org.bouncycastle.crypto.** {{ *; }}
''')
    run_cmd(f"proguard @{proguard_cfg}", cwd=build_dir)

    print("[7/8] Translating bytecode to Dalvik DEX...")
    classes_dex = os.path.join(build_dir, 'classes.dex')
    run_cmd(f"/usr/bin/dalvik-exchange --dex --output={classes_dex} {shrunk_jar}", cwd=build_dir)
    
    print("[8/8] Packaging, aligning and signing APK...")
    unaligned_apk = os.path.join(build_dir, 'unaligned.apk')
    run_cmd(f"aapt package -f -M {manifest_path} -S {res_dir} -A {assets_dir} -I {android_jar} -F {unaligned_apk}", cwd=build_dir)
    
    run_cmd(f"aapt add {unaligned_apk} classes.dex", cwd=build_dir)
    
    aligned_apk = os.path.join(build_dir, 'aligned.apk')
    run_cmd(f"zipalign -v -p 4 {unaligned_apk} {aligned_apk}", cwd=build_dir)
    
    keystore_path = persistent_ks_path
    if not os.path.exists(keystore_path):
        os.makedirs(os.path.dirname(keystore_path), exist_ok=True)
        run_cmd(f'keytool -genkey -v -keystore {keystore_path} -alias {key_alias} -keyalg RSA -keysize 2048 -validity 10000 -storepass {ks_pass} -keypass {key_pass} -dname "CN=SMB SyncPro, OU=Mobile, O=Sync, L=City, S=State, C=US"')
        print(f"[KEYSTORE] Generated new persistent keystore at {keystore_path}")
        
    final_apk = os.path.join(public_dir, 'SMB_SyncPro_v2.4.apk')
    run_cmd(f"apksigner sign --ks {keystore_path} --ks-pass pass:{ks_pass} --ks-key-alias {key_alias} --key-pass pass:{key_pass} --out {final_apk} {aligned_apk}")
    
    verify_output = run_cmd(f"apksigner verify -v --print-certs {final_apk}")
    print("[VERIFY] " + verify_output.strip())
    cert_sha_match = re.search(r"SHA-256 digest:\s*([0-9a-fA-F]{64})", verify_output)
    signing_cert_sha256 = cert_sha_match.group(1).lower() if cert_sha_match else ""
    
    final_size = os.path.getsize(final_apk)
    print(f"\nSUCCESS! Real compiled Android APK generated at:\n  -> {final_apk}\n  -> Size: {final_size / (1024*1024):.2f} MB ({final_size} bytes)")

    import hashlib
    import json
    from datetime import datetime, timezone
    with open(final_apk, "rb") as f:
        apk_bytes = f.read()
    apk_sha256 = hashlib.sha256(apk_bytes).hexdigest()
    manifest_payload = {
        "appName": "SMB SyncPro",
        "version": apk_version_name,
        "versionCode": apk_version_code,
        "apkFileName": "SMB_SyncPro_v2.4.apk",
        "apkUrl": "/SMB_SyncPro_v2.4.apk",
        "apkSize": final_size,
        "sha256": apk_sha256,
        "signingCertSha256": signing_cert_sha256,
        "builtAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "releaseNotes": os.environ.get(
            "APK_RELEASE_NOTES",
            "Signed SMB SyncPro Android APK with persistent signing key, auto-incrementing versionCode, and direct updater."
        ),
    }
    version_manifest_path = os.path.join(public_dir, "version.json")
    with open(version_manifest_path, "w") as vf:
        json.dump(manifest_payload, vf, indent=2)
        vf.write("\n")
    print(f"Updated {version_manifest_path} (v{apk_version_name}, code {apk_version_code}).")

    # Update embedded Base64 module so in-app downloader serves the new APK
    b64 = base64.b64encode(apk_bytes).decode("ascii")
    apk_b64_file = os.path.join(root_dir, 'src', 'data', 'apkBase64.ts')
    with open(apk_b64_file, "w") as f:
        f.write(f'// Embedded verified Android APK package ({final_size:,} bytes)\nexport const EMBEDDED_APK_BASE64 = "{b64}";\n')
    print(f"Updated {apk_b64_file} with latest APK binary.")

if __name__ == '__main__':
    build_apk()
