"""Журнал не должен пропускать номера, менять коммит или принимать испорченные логи."""
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest

spec = importlib.util.spec_from_file_location('series',Path(__file__).with_name('qa-series.py'))
series = importlib.util.module_from_spec(spec)
spec.loader.exec_module(series)


class History(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.root=Path(self.temp.name)
        self.case=self.root/'01'
        self.case.mkdir()
        (self.case/'full.log').write_bytes(b'actual log')
        (self.root/'fingerprints.json').write_text('{}')
        self.record={'cycle':1,'commit':'a'*40,'tree':'b'*40,'status':'PASS','rawLogSha256':series.sha(b'actual log')}
        self.write()

    def tearDown(self):
        self.temp.cleanup()

    def write(self):
        (self.case/'PASS.json').write_text(json.dumps(self.record))

    def test_exact_verified_journal(self):
        series.verify_history(self.root,1,'a'*40,'b'*40)

    def test_altered_raw_log_rejected(self):
        (self.case/'full.log').write_bytes(b'changed')
        with self.assertRaises(ValueError):
            series.verify_history(self.root,1,'a'*40,'b'*40)

    def test_other_source_or_failed_state_rejected(self):
        for key in ['commit','tree','status','cycle']:
            with self.subTest(key=key):
                old=self.record[key];self.record[key]='different';self.write()
                with self.assertRaises(ValueError):
                    series.verify_history(self.root,1,'a'*40,'b'*40)
                self.record[key]=old;self.write()

    def test_missing_pass_or_fingerprints_rejected(self):
        with self.assertRaises(FileNotFoundError):
            series.verify_history(self.root,2,'a'*40,'b'*40)
        (self.root/'fingerprints.json').unlink()
        with self.assertRaises(ValueError):
            series.verify_history(self.root,1,'a'*40,'b'*40)


if __name__ == '__main__':
    unittest.main()
