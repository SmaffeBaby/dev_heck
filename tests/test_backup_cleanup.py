"""Linux only. Exercise the remote worker on temporary files without SSH or sudo."""
import fcntl
import json
import runpy
import tempfile
import unittest
from pathlib import Path


scripts = Path(__file__).resolve().parents[1] / 'scripts'
worker = runpy.run_path(str(scripts / 'backup-cleanup.py'))
scanner = runpy.run_path(str(scripts / 'storage-inventory.py'))


class BackupCleanup(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.cache = Path(tmp.name)
        self.root = self.cache / 'backups'
        self.root.mkdir()
        worker['BACKUP_ROOTS']['test'] = (str(self.root),)

    def scan(self, *paths):
        items = [{'path': str(path), 'bytes': path.lstat().st_size} for path in paths]
        volumes = {'/': {'partial': False, 'backups': items}}
        worker['mark_backups']('test', volumes)
        (self.cache / 'storage.json').write_text(json.dumps({
            'backupVersion': worker['BACKUP_VERSION'], 'value': volumes,
        }))
        return items

    def delete(self, *keys):
        result = worker['delete_backups']('test', keys, self.cache)
        return [result[key] for key in keys]

    def test_batch_and_replay(self):
        a = self.root / 'one.dump'
        a.write_text('a')
        b = self.root / 'two'
        (b / 'nested').mkdir(parents=True)
        (b / 'nested' / 'db.dump').write_text('b')
        keep = self.root / 'keep'
        keep.write_text('keep')
        items = self.scan(a, b, keep)
        self.assertEqual(items[1]['fileCount'], 1)
        keys = [entry['deleteId'] for entry in items[:2]]
        self.assertEqual(self.delete(*keys), ['deleted', 'deleted'])
        self.assertFalse(a.exists() or b.exists())
        self.assertEqual(keep.read_text(), 'keep')
        a.write_text('replacement')
        self.assertEqual(self.delete(*keys), ['changed', 'changed'])
        self.assertEqual(a.read_text(), 'replacement')

    def test_changed_subtree_and_busy_file(self):
        folder = self.root / 'archive'
        folder.mkdir()
        nested = folder / 'db'
        nested.write_text('before')
        busy = self.root / 'other.dump'
        busy.write_text('data')
        good = self.root / 'old.dump'
        good.write_text('old')
        items = self.scan(folder, busy, good)
        nested.write_text('after')
        with busy.open():
            self.assertEqual(self.delete(*(item['deleteId'] for item in items)), ['changed', 'busy', 'deleted'])
        self.assertEqual(nested.read_text(), 'after')
        self.assertTrue(busy.exists())

    def test_refuse_unsafe_entries(self):
        outside = self.cache / 'outside.bak'
        outside.write_text('protected')
        symlink = self.root / 'symlink'
        symlink.symlink_to(outside)
        linked = self.root / 'link'
        linked.hardlink_to(outside)
        folder = self.root / 'archive'
        folder.mkdir()
        (folder / 'redirect').symlink_to(self.cache)
        for item in self.scan(outside, folder, symlink, linked, self.root):
            self.assertNotIn('deleteId', item)
        self.assertFalse(worker['managed_backup']('test', str(self.root) + '/../outside.bak'))
        self.assertFalse(worker['managed_backup']('test', str(self.root / 'latest')))
        self.assertFalse(worker['managed_backup']('dev', '/etc/test.bak'))
        self.assertFalse(worker['managed_backup']('dev', '/var/backups/voting'))
        self.assertEqual(scanner['storage_backup']('/var/backups/voting/test/db', False), '/var/backups/voting/test')
        self.assertEqual(outside.read_text(), 'protected')

    def test_selection_validation_and_lock(self):
        item = self.root / 'first'
        item.write_text('data')
        key = self.scan(item)[0]['deleteId']
        for bad in [(), (key, key), ('/etc',), ('f' * 64,) * 201]:
            with self.assertRaises(ValueError):
                self.delete(*bad)
        self.assertEqual(self.delete(key, '0' * 64), ['changed', 'changed'])
        with (self.cache / 'scan.lock').open('a') as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            self.assertEqual(self.delete(key), ['busy'])
        (self.root / 'latest').symlink_to(item)
        self.assertEqual(self.delete(key), ['protected'])
        self.assertTrue(item.exists())

    def test_mounted_or_replaced(self):
        item = self.root / 'archive'
        item.mkdir()
        guard = self.cache / 'protected'
        guard.mkdir()
        entry = self.scan(item)[0]
        self.assertEqual(worker['delete_backup']('test', entry, {str(item / 'mount')}, set()), 'changed')
        item.rmdir()
        item.symlink_to(guard)
        self.assertEqual(self.delete(entry['deleteId']), ['changed'])
        self.assertTrue(guard.exists())


if __name__ == '__main__':
    unittest.main()
