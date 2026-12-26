from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from zipfile import ZipFile, ZipInfo

import publication as pub


class Publication(unittest.TestCase):
    def setUp(self):
        work = TemporaryDirectory()
        self.addCleanup(work.cleanup)
        self.root = Path(work.name)

    def test_inventory(self):
        rules = list(pub.rules())
        self.assertEqual(len(rules), 64)
        self.assertEqual({r['channel'] for r in rules}, {'common', *pub.CHANNELS['platforms']})
        self.assertEqual(sum(r['path'] == pub.RELEASE for r in rules), 1)
        self.assertEqual(sum(r['path'].startswith('yandex/ru/') for r in rules), 7)
        pub.initialise(self.root / 'new')
        with self.assertRaises(FileExistsError):
            pub.initialise(self.root / 'new')
        with self.assertRaises(ValueError):
            pub.validate(self.root / 'new', draft=True)

    def test_patterns_and_duplicates(self):
        for file in ['a.jpg', 'b.jpeg', 'c.mp4', 'unused.txt']:
            pub.write(self.root / file, 'same')
        (self.root / 'd.png').touch()
        files = pub.matches(self.root, '*.{jpg,jpeg,png,mp4}')
        self.assertEqual(len(files), 3)
        self.assertEqual(len({pub.digest(f) for f in files}), 1)

    def test_room_and_zip_private_names_do_not_replace_previous_report(self):
        for name in ['.env', '.env.dev', '.ENV.test', 'a.P12', 'a.pfx', 'a.jks', 'a.KEYSTORE', 'a.dpapi', 'a.key', 'a.pem']:
            for zipped in [False, True]:
                with self.subTest(name=name, zipped=zipped), TemporaryDirectory(dir=self.root) as work:
                    base=Path(work)/'draft'; pub.initialise(base)
                    report=base/'report.tsv'; pub.write(report,'last approved report')
                    if zipped:
                        with ZipFile(base/'yandex/build/game.zip','w') as archive:
                            archive.writestr('index.html','game')
                            archive.writestr('assets/'+name,'synthetic placeholder only')
                    else:
                        pub.write(base/'outside-inventory'/name,'synthetic placeholder only')
                    with self.assertRaisesRegex(ValueError,'ключ или настройки'):
                        pub.validate(base, draft=True)
                    self.assertEqual(report.read_text(),'last approved report\n')

    def test_exact_slot_names_and_case_insensitive_extensions(self):
        for name in ['terms.HTML','terms-old.html','terms.', 'IMG.JPEG', 'offline.HTML','ignored.png.bak', 'hero-mobile.PNG', '.hidden.JPEG']:
            pub.write(self.root/name,'fixture')
        self.assertEqual([p.name for p in pub.matches(self.root,'terms.*')],['terms.HTML'])
        self.assertEqual([p.name for p in pub.matches(self.root,'*.{jpg,jpeg,png}')],['IMG.JPEG','hero-mobile.PNG'])
        self.assertEqual([p.name for p in pub.matches(self.root,'hero-mobile.{jpg,png}')],['hero-mobile.PNG'])
        self.assertEqual([p.name for p in pub.matches(self.root,'*.html')],['offline.HTML','terms-old.html','terms.HTML'])

    def test_invalid_archive(self):
        path = self.root / 'test.zip'
        for name in ['Index.HTML', '../game', '/game', r'assets\icon.png', 'assets//icon',
                     '.env', 'server/app.js', 'test.db', 'a b', 'дубль']:
            with self.subTest(name=name):
                with ZipFile(path, 'w') as archive:
                    archive.writestr('index.html', '<h1>Sunrift</h1>')
                    # Keep the exact fixture path even on Windows.
                    info = ZipInfo()
                    info.filename = name
                    archive.writestr(info, 'not a client asset')
                with self.assertRaises(ValueError):
                    pub.check_zip(path)

    def test_index_and_crc(self):
        path = self.root / 'test.zip'
        with ZipFile(path, 'w') as archive:
            archive.writestr('nested/index.html', 'wrong')
        with self.assertRaises(ValueError):
            pub.check_zip(path)
        with ZipFile(path, 'w') as archive:
            archive.writestr('index.html', 'ok game')
        pub.check_zip(path)
        path.write_bytes(path.read_bytes().replace(b'ok game', b'bad crc'))
        with self.assertRaises(ValueError):
            pub.check_zip(path)

    def test_symlink_never_followed(self):
        folder = self.root / 'draft'
        pub.initialise(folder)
        target = self.root / 'keep'
        pub.write(target, 'private')
        (folder / 'report.tsv').symlink_to(target)
        with self.assertRaises(ValueError):
            pub.validate(folder)
        self.assertEqual(target.read_text(), 'private\n')

    def test_missing_signature_is_never_an_approval(self):
        with self.assertRaises(ValueError):
            pub.check_apk(self.root / 'demo.aab')


if __name__ == '__main__':
    unittest.main()
