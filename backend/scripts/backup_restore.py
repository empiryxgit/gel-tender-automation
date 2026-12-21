"""
Database Backup & Recovery utility for GEL Tender Compliance Assistant.
Supports:
  1. SQLite hot online backup (`sqlite3.Connection.backup`) + SHA-256 verification manifest
  2. PostgreSQL (`pg_dump -Fc` / `pg_restore --clean`) + SHA-256 verification manifest
"""
import argparse
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import shutil
import sqlite3
import subprocess


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open('rb') as f:
        for chunk in iter(lambda: f.read(65536), b''):
            h.update(chunk)
    return h.hexdigest()


def backup_sqlite(source_db: Path, backup_dir: Path) -> dict:
    if not source_db.exists():
        raise FileNotFoundError(f'Source SQLite database not found: {source_db}')
    backup_dir.mkdir(parents=True, exist_ok=True)
    ts = datetime.now(timezone.utc).strftime('%Y%m%d_%H%M%S')
    dest = backup_dir / f'gel_backup_{ts}.sqlite'

    src_conn = sqlite3.connect(str(source_db))
    dst_conn = sqlite3.connect(str(dest))
    try:
        src_conn.backup(dst_conn)
    finally:
        dst_conn.close()
        src_conn.close()

    digest = sha256_file(dest)
    manifest = {
        'engine': 'sqlite',
        'createdAtUtc': datetime.now(timezone.utc).isoformat(),
        'source': str(source_db),
        'backupFile': str(dest),
        'sizeBytes': dest.stat().st_size,
        'sha256': digest,
    }
    manifest_path = dest.with_suffix('.manifest.json')
    manifest_path.write_text(json.dumps(manifest, indent=2), encoding='utf-8')
    return manifest


def restore_sqlite(backup_file: Path, target_db: Path, manifest_file: Path | None = None) -> dict:
    if not backup_file.exists():
        raise FileNotFoundError(f'Backup file not found: {backup_file}')
    actual_hash = sha256_file(backup_file)
    if manifest_file and manifest_file.exists():
        expected = json.loads(manifest_file.read_text(encoding='utf-8')).get('sha256')
        if expected and expected != actual_hash:
            raise ValueError(f'Backup integrity check failed: expected {expected}, got {actual_hash}')

    target_db.parent.mkdir(parents=True, exist_ok=True)
    src_conn = sqlite3.connect(str(backup_file))
    dst_conn = sqlite3.connect(str(target_db))
    try:
        src_conn.backup(dst_conn)
    finally:
        dst_conn.close()
        src_conn.close()

    # Integrity PRAGMA check on restored database
    check_conn = sqlite3.connect(str(target_db))
    try:
        res = check_conn.execute('PRAGMA integrity_check').fetchone()
        integrity = res[0] if res else 'unknown'
    finally:
        check_conn.close()
    if integrity != 'ok':
        raise RuntimeError(f'Restored SQLite failed PRAGMA integrity_check: {integrity}')

    return {
        'engine': 'sqlite',
        'restoredTo': str(target_db),
        'sha256Verified': actual_hash,
        'integrityCheck': integrity,
    }


def backup_postgres(database_url: str, backup_dir: Path) -> dict:
    pg_dump = shutil.which('pg_dump')
    if not pg_dump:
        raise EnvironmentError('pg_dump CLI binary not found on PATH. Install PostgreSQL client tools.')
    backup_dir.mkdir(parents=True, exist_ok=True)
    ts = datetime.now(timezone.utc).strftime('%Y%m%d_%H%M%S')
    dest = backup_dir / f'gel_pg_backup_{ts}.dump'
    clean_url = database_url.replace('postgresql+psycopg://', 'postgresql://')
    subprocess.run([pg_dump, '-Fc', '-f', str(dest), clean_url], check=True)
    digest = sha256_file(dest)
    manifest = {
        'engine': 'postgresql',
        'createdAtUtc': datetime.now(timezone.utc).isoformat(),
        'backupFile': str(dest),
        'sizeBytes': dest.stat().st_size,
        'sha256': digest,
    }
    dest.with_suffix('.manifest.json').write_text(json.dumps(manifest, indent=2), encoding='utf-8')
    return manifest


def restore_postgres(backup_file: Path, database_url: str) -> dict:
    pg_restore = shutil.which('pg_restore')
    if not pg_restore:
        raise EnvironmentError('pg_restore CLI binary not found on PATH. Install PostgreSQL client tools.')
    clean_url = database_url.replace('postgresql+psycopg://', 'postgresql://')
    subprocess.run(
        [pg_restore, '--clean', '--if-exists', '--no-owner', '-d', clean_url, str(backup_file)],
        check=True,
    )
    return {'engine': 'postgresql', 'restoredFrom': str(backup_file), 'sha256': sha256_file(backup_file)}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description='GEL Compliance DB Backup & Restore Utility')
    sub = parser.add_subparsers(dest='cmd', required=True)

    b = sub.add_parser('backup-sqlite')
    b.add_argument('--source', type=Path, default=Path('gel_compliance_dev.db'))
    b.add_argument('--dest-dir', type=Path, default=Path('.backups'))

    r = sub.add_parser('restore-sqlite')
    r.add_argument('--backup-file', type=Path, required=True)
    r.add_argument('--target', type=Path, default=Path('gel_compliance_restored.db'))
    r.add_argument('--manifest', type=Path, default=None)

    pb = sub.add_parser('backup-postgres')
    pb.add_argument('--database-url', required=True)
    pb.add_argument('--dest-dir', type=Path, default=Path('.backups'))

    pr = sub.add_parser('restore-postgres')
    pr.add_argument('--backup-file', type=Path, required=True)
    pr.add_argument('--database-url', required=True)

    args = parser.parse_args()
    if args.cmd == 'backup-sqlite':
        print(json.dumps(backup_sqlite(args.source, args.dest_dir), indent=2))
    elif args.cmd == 'restore-sqlite':
        print(json.dumps(restore_sqlite(args.backup_file, args.target, args.manifest), indent=2))
    elif args.cmd == 'backup-postgres':
        print(json.dumps(backup_postgres(args.database_url, args.dest_dir), indent=2))
    elif args.cmd == 'restore-postgres':
        print(json.dumps(restore_postgres(args.backup_file, args.database_url), indent=2))
