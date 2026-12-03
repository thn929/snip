#!/usr/bin/env python3
"""Sign a built release APK with a persistent key stored outside the repository."""
import hashlib
import json
import os
import shutil
from pathlib import Path
import secrets
import subprocess

root = Path(__file__).resolve().parents[1]
sdk = Path(os.environ['ANDROID_HOME'])
build_tools = sdk / 'build-tools' / '35.0.0'
key_dir = Path.home() / '.local' / 'share' / 'snip' / 'signing'
key_dir.mkdir(parents=True, exist_ok=True, mode=0o700)
password_file = key_dir / 'password'
if not password_file.exists():
    password_file.write_text(secrets.token_urlsafe(32))
    password_file.chmod(0o600)
env = dict(os.environ, SNIP_KEY_PASSWORD=password_file.read_text().strip())
key = key_dir / 'release.jks'
java_bin = Path(os.environ['JAVA_HOME']) / 'bin'
if not key.exists():
    subprocess.run([str(java_bin / 'keytool'), '-genkeypair', '-keystore', str(key),
                    '-storepass:env', 'SNIP_KEY_PASSWORD', '-keypass:env', 'SNIP_KEY_PASSWORD',
                    '-alias', 'snip', '-keyalg', 'RSA', '-keysize', '3072', '-validity', '10000',
                    '-dname', 'CN=Snip'], env=env, check=True)
    key.chmod(0o600)
output = root / 'output'
output.mkdir(exist_ok=True)
aligned = output / 'snip-aligned.apk'
metadata = json.loads((root / 'app/build/outputs/apk/release/output-metadata.json').read_text())
artifact = metadata['elements'][0]
version = artifact['versionName']
final = output / f'snip-{version}.apk'
subprocess.run([str(build_tools / 'zipalign'), '-f', '-p', '4',
                str(root / 'app/build/outputs/apk/release/app-release-unsigned.apk'), str(aligned)], check=True)
subprocess.run([str(build_tools / 'apksigner'), 'sign', '--ks', str(key), '--ks-key-alias', 'snip',
                '--ks-pass', 'env:SNIP_KEY_PASSWORD', '--key-pass', 'env:SNIP_KEY_PASSWORD',
                '--out', str(final), str(aligned)], env=env, check=True)
subprocess.run([str(build_tools / 'apksigner'), 'verify', '--verbose', str(final)], check=True)
aligned.unlink()
# The signed, verified artifact is the sole source for both download names.
release_dir = root / 'release-assets'
shutil.copy2(final, release_dir / final.name)
(release_dir / 'release.json').write_text(json.dumps({
    'filename': final.name,
    'versionCode': artifact['versionCode'],
    'versionName': version,
    'sha256': hashlib.sha256(final.read_bytes()).hexdigest(),
}, indent=2) + '\n')
downloads = root / 'web/downloads'
downloads.mkdir(exist_ok=True)
for name in (final.name, 'snip-latest.apk'):
    shutil.copy2(final, downloads / name)
print(final)
