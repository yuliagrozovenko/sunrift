#!/usr/bin/env python3
"""Последовательная приёмка одного коммита: журнал переносится между хостами GitHub."""
import argparse
import csv
import hashlib
import io
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
import time
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'dist'
SHASUM = 'SHA256SUMS.txt'
VOLATILE = {'BUILD.json', 'files.sha256', 'qa/evidence/local.json', 'checklist.tsv', 'payload.tsv'}


def require(ok, message):
    if not ok:
        raise ValueError(message)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def git(*args):
    return subprocess.check_output(['git', *args], cwd=ROOT, text=True).strip()


def save(path, doc):
    path.write_text(json.dumps(doc, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def records(archive, name):
    return list(csv.reader(io.StringIO(archive.read(name).decode()), delimiter='\t'))


def manifest(archive, name):
    lines = [line.split('  ', 1) for line in archive.read(name).decode().splitlines()]
    result = {path: checksum for checksum, path in lines}
    require(len(result) == len(lines) and set(archive.namelist()) == set(result) | {name}, 'состав ' + name)
    for path, digest in result.items():
        require(sha(archive.read(path)) == digest, 'SHA-256: ' + path)
    return result


def inspect_packages(commit):
    stable = {}
    with (ZipFile(OUT/'Sunrift-publication-draft.zip') as kit, ZipFile(OUT/'Sunrift-upload-files.zip') as upload,
          ZipFile(OUT/'Sunrift-API.zip') as api):
        for z in [kit, upload, api]:
            require(z.testzip() is None, 'CRC: ' + z.filename)
        dossier = manifest(kit, 'files.sha256')
        clean = manifest(upload, SHASUM)
        require(json.loads(kit.read('BUILD.json'))['commit'] == commit, 'чужая ревизия досье')
        states = [r[2] for r in records(kit, 'report.tsv')[1:]]
        require(states.count('LOCAL') == 53 and states.count('N/A') == 10 and states.count('BLOCKED') == 1
                and len(states) == 64, 'неожиданный статус готовности')
        gates = json.loads(kit.read('qa/evidence/local.json'))['checks']
        require(len(gates) == 5 and all(g['status'] == 'PASS' for g in gates), 'неполный набор проверок')
        media = records(kit, 'qa/media.tsv')[1:]
        require([r[:2] for r in records(kit, 'qa/uploads.tsv')[1:]] == [[r[0],r[-1]] for r in media],
                'кросс-ссылки медиа')
        for r in media:
            require(sha(kit.read(r[0])) == r[-1], 'медиа: ' + r[0])
        slots = records(kit, 'qa/submissions.tsv')[1:]
        require(len(slots) == 5 and all(r[4] == commit and r[11] == 'не подано' and not r[10] for r in slots),
                'локальная проверка не является подачей')
        for n,digest in clean.items():
            require(n.startswith(('vk/','ok/','web/','yandex/','rustore/')) and dossier[n] == digest, 'поставка: '+n)
            stable['upload/'+n] = digest
        for n in api.namelist():
            if n != 'BUILD.json':
                stable['api/'+n] = sha(api.read(n))
        for n,digest in dossier.items():
            if n not in VOLATILE:
                stable['dossier/'+n] = digest
        with tempfile.TemporaryDirectory() as tmp:
            kit.extractall(tmp)
            check = subprocess.run(['python3','scripts/publication.py','check',tmp], cwd=ROOT, capture_output=True,text=True)
            require(check.returncode == 1 and check.stderr.strip().endswith('rustore/build/*.{apk,aab}'),
                    'строгая поставка должна останавливаться только на отсутствии подписи издателя: '+check.stderr)
        counts = dict(dossier=len(dossier), upload=len(clean), media=len(media), api=len(api.namelist()))
    for file in sorted((ROOT/'release').iterdir()):
        if file.is_file():
            stable['release/'+file.name] = sha(file.read_bytes())
    # DEX, манифест и игровой HTML сверяются. Одноразовая тестовая подпись по замыслу меняется.
    for variant in ['unsigned','preview','demo']:
        with ZipFile(OUT/'rustore'/f'sunrift-{variant}.apk') as apk:
            require(apk.testzip() is None, 'APK: '+variant)
            for n in apk.namelist():
                if not n.startswith('META-INF/'):
                    stable[f'android/{variant}/{n}'] = sha(apk.read(n))
    return counts, stable


def verify_history(folder, end, commit, tree):
    for i in range(1,end+1):
        p = folder/f'{i:02d}'
        r = json.loads((p/'PASS.json').read_text())
        require((r['cycle'],r['commit'],r['tree'],r['status']) == (i,commit,tree,'PASS'), 'рывок в журнале')
        require(sha((p/'full.log').read_bytes()) == r['rawLogSha256'], 'повреждён журнал '+str(i))
    if end:
        require((folder/'fingerprints.json').exists(), 'нет эталонных отпечатков')


def run(args):
    first,last,folder,commit = args.first,args.last,args.journal.resolve(),args.commit
    require(1 <= first <= last <= 50, 'диапазон 1..50')
    require(not folder.is_relative_to(ROOT), 'журнал должен быть вне рабочей копии')
    require(re.fullmatch('[a-f0-9]{40}',commit) and git('rev-parse','HEAD') == commit, 'не тот HEAD')
    tree = git('rev-parse','HEAD^{tree}')
    folder.mkdir(parents=True,exist_ok=True)
    verify_history(folder,first-1,commit,tree)
    require(not (folder/f'{first:02d}').exists(), 'повторная запись одного номера')
    for i in range(first,last+1):
        path = folder/f'{i:02d}'
        path.mkdir()
        log = path/'full.log'
        started = time.time()
        try:
            require(not git('status','--porcelain'), 'рабочая копия изменена до прогона')
            with log.open('wb') as stream:
                subprocess.run(['npm','run','verify:publication'],cwd=ROOT,stdout=stream,
                               stderr=subprocess.STDOUT,check=True,env={**os.environ,'SUNRIFT_PASS':str(i)})
            full = log.read_text()
            require('QA-подпись не принимается: OK' in full and '"measuredBars":4000' in full
                    and 'Live WebGL resize: 8 viewport/DPR/motion states, touch pause/resume OK' in full
                    and '"directPackages":9' in full and re.search(r'(?:ℹ |# )fail 0\b',full),
                    'нет полного результата')
            require(not re.search(r'(?:ℹ |# )(?:skipped|fail|cancelled) [1-9]',full), 'пропущенный тест')
            camp = [json.loads(line) for line in full.splitlines() if line.startswith('{') and '"campButtons":' in line]
            require(len(camp)==4 and all(r['pass']==i and r['level']==1+((i-1)*73%500)
                      and r['campButtons']==9 and r['status']=='PASS' for r in camp), 'проверка меню')
            counts,stable = inspect_packages(commit)
            reference = folder/'fingerprints.json'
            if i==1:
                save(reference,stable)
            else:
                require(stable == json.loads(reference.read_text()), 'изменилась полезная нагрузка между прогонами')
            require(git('rev-parse','HEAD')==commit and git('rev-parse','HEAD^{tree}')==tree
                    and not git('status','--porcelain'), 'дерево изменено во время прогона')
            item=dict(cycle=i,commit=commit,tree=tree,status='PASS',start=started,finish=time.time(),camp=camp,
                      rawLogSha256=sha(log.read_bytes()),payloadCount=len(stable),counts=counts)
            save(path/'PASS.json',item)
            print(f'PASS {i}/50: {len(stable)} отпечатков, {time.time()-started:.1f} с',flush=True)
        except Exception as exc:
            save(path/'FAIL.json',dict(cycle=i,commit=commit,tree=tree,status='FAIL',error=str(exc),start=started))
            raise
    verify_history(folder,last,commit,tree)
    save(folder/'SUMMARY.json',dict(completed=last,requested=50,commit=commit,tree=tree,status='PASS' if last==50 else 'IN_PROGRESS'))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--first',type=int,required=True)
    parser.add_argument('--last',type=int,required=True)
    parser.add_argument('--journal',type=Path,required=True)
    parser.add_argument('--commit',required=True)
    run(parser.parse_args())
