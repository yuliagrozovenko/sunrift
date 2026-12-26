#!/usr/bin/env python3
"""Sunrift. Локальная поставка без подключения к кабинетам."""
import argparse
import csv
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import stat
import subprocess
import tempfile
import time
import sys
from datetime import datetime, timezone
from zipfile import ZipFile, BadZipFile, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parents[1]
DOC = ROOT / 'docs/publishing'
EXPORT = ROOT / 'dist'
CHANNELS = {'platforms': ['yandex', 'vk', 'ok', 'web', 'rustore'],
            'languages': ['ru'], 'devices': ['desktop', 'mobile']}
TEXTS = {
    'release.md': 'passport', 'sources/rights.md': 'rights',
    'qa/links.md': 'links', 'qa/results.md': 'qa', 'commerce/tests.md': 'commerce',
    'vk/launch.md': 'vk', 'ok/launch.md': 'ok', 'ok/payments.md': 'ok-payments',
    'web/deploy.md': 'web', 'web/legal/terms.md': 'terms', 'web/legal/privacy.md': 'privacy',
    'rustore/technical.md': 'android', 'rustore/faq.md': 'faq',
}
CLIENTS = {'yandex/build/game.zip': 'yandex-ads.zip', 'vk/build/vk-cloud.zip': 'vk-cloud.zip',
           'ok/build/ok.zip': 'ok.zip', 'web/build/site.zip': 'site.zip',
           'web/offline/Sunrift.html': 'Sunrift.html'}
CAPTURES = ['01-start.jpg', '02-arena.jpg', '03-campaign.jpg']
VIDEOS = {
    'yandex/ru/gameplay-16x9.mp4': 'gameplay.mp4',
    'yandex/ru/gameplay-9x16.mp4': 'portrait.mp4',
    'yandex/ru/ad-16x9.mp4': 'social/gameplay-ad.mp4',
    'yandex/ru/ad-9x16.mp4': 'social/portrait-ad.mp4',
    'vk/video/promo.mp4': 'gameplay.mp4', 'vk/video/highlight.mp4': 'social/silent.mp4',
}
RELEASE = 'rustore/build/*.{apk,aab}'
REFERENCE = 'Xsenus/realm-guardians@da4f57acb43af3461f4304b339389a6ca3fbf1ee'
PRIVATE = re.compile(r'(?:^|/)(?:\.env(?:\.[^/]*)?|[^/]*\.(?:p12|pfx|jks|keystore|dpapi|key|pem))$', re.I)
MEDIA = {'.png', '.jpg', '.jpeg', '.webp', '.mp4', '.wav'}
MEDIA_TABLE = 'qa/media.tsv'
EDITABLE = {'checklist.tsv', 'qa/history.tsv', 'qa/submissions.tsv', 'qa/uploads.tsv',
            'files.sha256', 'report.tsv', 'payload.tsv'}



def require(condition, message):
    if not condition:
        raise ValueError(message)


def command(*args):
    if args[0] in ('apksigner', 'aapt'):
        sdk = os.environ.get('ANDROID_HOME') or os.environ.get('ANDROID_SDK_ROOT')
        if sdk:
            args = (Path(sdk) / 'build-tools/36.0.0' / args[0], *args[1:])
    return subprocess.check_output(args, cwd=ROOT, text=True).strip()


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def write(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(data.rstrip() + '\n', encoding='utf-8')


def tab(path, rows):
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open('w', encoding='utf-8', newline='') as stream:
        csv.writer(stream, delimiter='\t', lineterminator='\n').writerows(rows)


def rules():
    with (DOC / 'inventory.tsv').open(encoding='utf-8') as stream:
        rows = list(csv.DictReader(stream, delimiter='\t'))
    require(len(rows) == len(set(r['path'] for r in rows)) == 64, 'inventory.tsv')
    for row in rows:
        row['path'] = row['path'].replace('{lang}', 'ru')
        yield row


def matches(base, pattern):
    # Сравнение по имени, не по префиксу: terms-old.html не является terms.*.
    folder = base / Path(pattern).parent
    if not folder.is_dir():
        return []
    mask = Path(pattern).name
    extensions = re.fullmatch(r'(.*)\.\{([a-z0-9,]+)\}', mask)
    def accepted(name):
        stem, sep, ext = name.rpartition('.')
        if extensions:
            prefix = extensions[1]
            return stem and sep and (prefix == '*' or stem == prefix) and ext.lower() in extensions[2].split(',')
        if mask.startswith('*.'):
            return stem and sep and ext.lower() == mask[2:].lower()
        if mask.endswith('.*'):
            return name.startswith(mask[:-1]) and len(name) > len(mask) - 1
        return mask == '*' or mask == name
    # Compare actual filenames, independent of Path's host-specific collation.
    files = (f for f in folder.iterdir() if not f.name.startswith('.') and accepted(f.name)
             and not f.is_symlink() and f.is_file() and f.stat().st_size)
    return sorted(files, key=lambda f: f.name)


def preflight(base):
    # Не менять старые отчёты при обнаружении закрытого материала даже вне ведомости.
    require(base.is_dir() and not base.is_symlink(), 'проверьте папку')
    for path in base.rglob('*'):
        require(not path.is_symlink(), 'символические ссылки запрещены')
        if not path.is_file():
            continue
        require(not PRIVATE.search(path.name), 'ключ или настройки в комплекте')
        if path.suffix.lower() in {'.zip', '.apk', '.aab'}:
            require(path.relative_to(base).as_posix() in CLIENTS or path.parent == base / 'rustore/build',
                    'посторонний архив')
            with ZipFile(path) as archive:
                for item in archive.infolist():
                    require(not PRIVATE.search(item.orig_filename.replace(chr(92), '/')), 'ключ или настройки в архиве')
                    require(not item.filename.lower().endswith(('.zip', '.apk', '.aab')), 'лишний вложенный архив')


def initialise(base):
    base.mkdir(parents=True, exist_ok=False)
    write(base / 'channels.json', json.dumps(CHANNELS, indent=2))
    shutil.copyfile(DOC / 'passport.md', base / 'release.md')
    for row in rules():
        (base / row['path']).parent.mkdir(parents=True, exist_ok=True)
    checklist(base, False)


def checklist(base, populated):
    stamp = datetime.now(timezone.utc).isoformat(timespec='seconds')
    rows = [['channel', 'rule', 'path', 'min', 'check', 'owner', 'status', 'evidence',
             'saved_in_console', 'processed_in_console']]
    for row in rules():
        path, note = row['path'], row['check']
        files = matches(base, path) if populated else []
        if note.startswith('-'):
            owner, state, evidence = 'издатель', 'пропуск', note[1:]
        elif path == RELEASE:
            owner, state, evidence = 'издатель', 'блокер', note[1:]
        else:
            owner, state = 'QA', 'локальный проект' if files else 'открыто'
            evidence = ('; '.join(str(f.relative_to(base)) for f in files) + '; BUILD.json') if files else ''
        rows.append([*row.values(), owner, state, stamp + ' ' + evidence, 'нет', 'нет'])
    tab(base / 'checklist.tsv', rows)


def card_texts(base):
    listing = json.loads((ROOT / 'promo/listing.ru.json').read_text(encoding='utf-8'))
    android = json.loads((ROOT / 'promo/rustore/listing.ru.json').read_text(encoding='utf-8'))
    for key, lo, hi in [('title', 1, 29), ('slogan', 1, 32), ('short', 1, 70), ('seo', 50, 160),
                        ('about', 100, 1000), ('howToPlay', 100, 1000)]:
        require(lo <= len(listing[key].strip()) <= hi, key)
    tags = ', '.join(listing['tags'])
    require(tags == tags.lower() and len(tags) <= 100 and not tags.endswith('.'), 'tags')
    common = '# {title}\n\nЭкшен · одиночный аренный шутер · ru · 12+ (до решения анкеты)\n'.format(**listing)
    fields = ['short', 'about', 'howToPlay']
    labels = {'slogan': 'Слоган', 'short': 'Кратко', 'seo': 'SEO', 'about': 'Об игре',
              'howToPlay': 'Управление'}
    for channel, file in [('yandex', 'yandex/ru/card.md'), ('vk', 'vk/card.md'),
                          ('ok', 'ok/card.md'), ('site', 'web/card.md')]:
        keys = (['seo'] if channel == 'yandex' else ['slogan']) + fields
        note = listing['moderatorNote'] + ' ' + listing['moderatorByBuild'][channel]
        require(len(note) <= 2048, 'moderator note')
        body = common + '\nКомпьютер и сенсорный экран. Рекомендуется альбомная ориентация. '
        body += ('Профиль сайта по желанию. Касса выключена.' if channel == 'site'
                 else 'Реклама зависит от доступности. Новых покупок нет.')
        for key in keys:
            body += f"\n\n## {labels[key]} ({len(listing[key])})\n\n{listing[key]}"
        body += f"\n\n## Теги и ключевые слова ({len(tags)} с пробелами)\n\n{tags}\n\n## Модератору\n\n{note}"
        if channel == 'ok':
            body += ('\n\nИз ВК предполагается наследование общих текстов, иконок, сниппета и галереи.'
                     ' Проверить каждый слот и оригинальную квадратную иконку без скругления в ОК.'
                     ' Поддержка, запуск и ссылки требуют отдельной проверки в самой сети.')
        write(base / file, body)
    facts = common + '\n{about}\n\n{howToPlay}\n\n'.format(**listing)
    facts += ('Нажмите «В бой». При нуле здоровья бой проигран. Пауза открывает карту и настройки; '
              'повтор нужен для недостающих целей. В обычной игре все 500 арен доступны без оплаты. '
              'Профиль и реклама зависят от варианта. На Яндексе завершённый ролик даёт 40 осколков, '
              'отказ не даёт награды. У гостя прогресс локальный. Сезонов и дат окончания нет.')
    write(base / 'copy/ru/facts.md', facts)
    review = (ROOT / 'promo/rustore/review.md').read_text(encoding='utf-8')
    write(base / 'qa/review.md', listing['moderatorNote'] + '\n\n' + review)
    write(base / 'rustore/card.md', (
        '# {title}\n\nМобильная игра · {categoryCandidate} · {language} · {ageCandidate} (проект). '
        '{ageReview}\n\nНет рекламы, покупок и регистрации. Телефоны и планшеты с касанием, '
        'альбомный режим. Не для ТВ. Поддержка, регион, маркировка и публичный адрес политики '
        'не подтверждены.\n\n## Кратко\n\n{short}\n\n## Об игре\n\n{full}\n\n## Обновление\n\n{whatsNew}'
    ).format(**android) + '\n\nТеги: ' + ', '.join(android['tagCandidates']) + '\n\n' + review.split('##')[0])


def catalog(base):
    products = json.loads(command('node', '--input-type=module', '-e',
                                  "import {catalog} from './src/product.js'; console.log(JSON.stringify(catalog))"))
    rows = [['channel', 'currency', 'mode', 'id', 'language', 'title', 'description',
             'icon', 'unit', 'quantity', 'repeatable', 'price', 'restore', 'refund']]
    for channel, unit in [('web', 'RUB'), ('vk', 'голоса'), ('ok', 'ОКи'), ('yandex', 'SDK')]:
        for sku, product in products.items():
            n = product['amount']
            if channel == 'web' and n:
                continue
            rows.append([channel, unit, 'test only', sku, 'ru', product['name'],
                         product.get('description', 'Набор для оформления луча'), f'icons/{sku}.png',
                         'осколки' if n else 'оформление', n or 1, 'да' if n else 'нет',
                         'не утверждена', 'остаток' if n else 'право', 'сверка продавца, не проверено'])
    tab(base / 'commerce/products.tsv', rows)
    return products


def populate(base, evidence_runs):
    def copy(source, destination):
        path = base / destination
        path.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(ROOT / source, path)

    for name, src in TEXTS.items():
        copy(f'docs/publishing/{src}.md', name)
    for name, src in CLIENTS.items():
        copy('release/' + src, name)
    for name, src in VIDEOS.items():
        copy('promo/' + src, name)
    for path in ['src/models.js', 'src/campaign.js', 'src/expedition.js', 'scripts/render-key-art.mjs', 'src/art/sky.webp']:
        copy(path, 'sources/art/' + Path(path).name)
    for name in ['gameplay.mp4', 'portrait.mp4']:
        copy('promo/' + name, 'sources/gameplay/ru/' + name)
    copy('release/screens/score-samples/sunrift-arena-500.wav', 'sources/gameplay/ru/score.wav')
    copy('scripts/promo-cuts.sh', 'sources/gameplay/ru/promo-cuts.sh')
    for dest, name in {
        'brand/developer.png': 'social/developer.png',
        'yandex/common/icon.png': 'icon.png', 'yandex/common/cover.png': 'cover.png',
        'yandex/common/hero-desktop.png': 'social/hero.png',
        'yandex/common/hero-mobile.png': 'social/hero-mobile.png',
        'yandex/common/maskable.png': 'social/maskable.png',
        'vk/icons/universal-576.png': 'social/vk-universal.png',
        'vk/icons/catalog-278.png': 'social/vk-catalog.png', 'vk/icons/small-150.png': 'social/vk-small.png',
        'vk/icons/favicon-32.png': 'social/favicon.png', 'vk/images/snippet-1120.png': 'social/snippet.png',
        'vk/attachments/atlas.jpg': 'atlas.jpg', 'vk/launch/animated.json': 'social/animated.json',
        'web/preview/favicon.png': 'social/favicon.png', 'web/preview/icon.png': 'icon.png',
        'web/preview/snippet.png': 'social/snippet.png', 'rustore/icon.png': 'icon.png',
        'rustore/legal/privacy.md': 'rustore/privacy-draft.md',
    }.items():
        copy('promo/' + name, dest)
    for name in ['gameplay.jpg', 'action.jpg', 'gameplay-3.jpg', 'mobile.jpg', 'mobile-2.jpg', 'mobile-3.jpg']:
        device = 'mobile' if name.startswith('mobile') else 'desktop'
        copy('promo/' + name, f'yandex/ru/{device}/{name}')
    for i in range(1, 6):
        copy(f'promo/social/battle-0{i}.jpg', f'vk/screenshots/battle-0{i}.jpg')
    for name in CAPTURES:
        copy('promo/rustore/' + name, 'rustore/phone/' + name)
        copy('promo/rustore/tablet/' + name, 'rustore/tablet/' + name)
    for sku in catalog(base):
        copy(f'promo/social/{sku}.png', f'commerce/icons/{sku}.png')
    card_texts(base)
    meta = dict(commit=command('git', 'rev-parse', 'HEAD'), tree=command('git', 'rev-parse', 'HEAD^{tree}'),
                modified=bool(command('git', 'status', '--porcelain')),
                created=datetime.now(timezone.utc).isoformat(timespec='seconds'), node=command('node', '-v'),
                source=REFERENCE, clientVersion=json.loads((ROOT / 'package.json').read_text())['version'],
                apiCommit=command('git', 'rev-parse', 'HEAD'),
                approval=False, releaseSignature=False)
    write(base / 'BUILD.json', json.dumps(meta, indent=2))
    tab(base / 'qa/history.tsv', [['channel', 'version', 'date', 'device', 'action', 'expected',
                                   'observed', 'owner', 'decision', 'next']])
    evidence = {'commit': meta['commit'], 'note': 'Локальная проверка. Нет подтверждений кабинетов.',
                'checks': evidence_runs,
                'sourcePayloads': {key: {'size': (base / key).stat().st_size, 'sha256': digest(base / key)}
                                   for key in [*CLIENTS, *VIDEOS]}}
    write(base / 'qa/evidence/local.json', json.dumps(evidence, indent=2, ensure_ascii=False))
    checklist(base, True)
    registers(base, meta)


def media_record(path):
    if path.name == 'animated.json':
        data = json.loads(path.read_text(encoding='utf-8'))
        return data['w'], data['h'], round((data['op'] - data['ip']) / data['fr'], 3), 'нет'
    result = json.loads(command('ffprobe', '-v', 'error', '-show_entries',
                                'stream=codec_type,codec_name,width,height:format=duration', '-of', 'json', path))
    image = next((v for v in result['streams'] if v['codec_type'] == 'video'), {})
    audio = next((a['codec_name'] for a in result['streams'] if a['codec_type'] == 'audio'), 'нет')
    return image.get('width', ''), image.get('height', ''), result['format'].get('duration', ''), audio


def device(name):
    if '/phone/' in name or '/mobile/' in name or '9x16.' in name or 'portrait' in name or 'hero-mobile.' in name:
        return 'телефон'
    if '/tablet/' in name:
        return 'планшет'
    if '/desktop/' in name or '16x9.' in name or 'hero-desktop.' in name:
        return 'компьютер'
    if name.startswith('rustore/'):
        return 'телефон, планшет'
    return 'общее'


def candidates(base, meta):
    for channel in CHANNELS['platforms']:
        mobile = channel == 'rustore'
        path = next((name for name in CLIENTS if name.startswith(channel+'/build/')), '')
        yield [channel, 'ru', 'телефон, планшет' if mobile else 'компьютер, телефон',
               '1.0.0 (1)' if mobile else meta['clientVersion'], meta['commit'], path or 'нет подписи',
               str((base / path).stat().st_size) if path else '', digest(base / path) if path else '']


def registers(base, meta):
    media = [['path','lang','device','bytes','width','height','duration_s','audio','sha256']]
    uploads = [['path','sha256','uploaded','processed','reopened_at_tz','preview','reviewer']]
    for path in sorted(base.rglob('*')):
        if not path.is_file() or (path.suffix.lower() not in MEDIA and path.name != 'animated.json'):
            continue
        name = path.relative_to(base).as_posix()
        sha = digest(path)
        media.append([name,'ru',device(name),path.stat().st_size,*media_record(path),sha])
        status = 'внутренний' if name.startswith(('sources/', 'commerce/', 'brand/')) else 'нет'
        uploads.append([name,sha,status,status,'не открывали','не проверено','издатель'])
    tab(base / MEDIA_TABLE, media)
    tab(base / 'qa/uploads.tsv', uploads)
    submissions = [['channel','lang','devices','candidate_version','commit','candidate_path','bytes',
                    'candidate_sha256','submitted_at_tz','submitted_version','submitted_sha256',
                    'status','last_dialog','rollout','percent','public_url','ordinary_user','owner','next_check']]
    for ref in candidates(base, meta):
        submissions.append([*ref,'','','','не подано','не открывали','вручную после решения','0','','не проверено',
                            'издатель','после подтверждения прав и внешних проверок'])
    tab(base / 'qa/submissions.tsv', submissions)


def check_registers(base):
    def rows(name):
        with (base / name).open(encoding='utf-8') as stream:
            return list(csv.reader(stream, delimiter='\t'))[1:]
    media = rows(MEDIA_TABLE)
    require(media and [[r[0],r[-1]] for r in media if r] == [r[:2] for r in rows('qa/uploads.tsv')],
            'нарушена привязка файлов к слотам')
    meta = json.loads((base / 'BUILD.json').read_text(encoding='utf-8'))
    require([r[:8] for r in rows('qa/submissions.tsv')] == list(candidates(base,meta)), 'подменён кандидат')



def check_zip(path):
    with ZipFile(path) as archive:
        seen, size = set(), 0
        for item in archive.infolist():
            name = item.filename
            require(name == item.orig_filename and re.fullmatch(r'[A-Za-z0-9_./-]+', name), name)
            require(not PRIVATE.search(name), 'ключ или настройки в игровом ZIP')
            parts = name.removesuffix('/').split('/')
            require(all(part and not part.startswith('.') and not part.endswith('.') for part in parts), name)
            require(not any(p.lower() in ('server', 'node_modules') for p in parts), name)
            require(not re.search(r'\.(db|sqlite|pem|jks|log|map|key|p12|apk|zip)$', name, re.I), name)
            require(not stat.S_ISLNK(item.external_attr >> 16) and not item.flag_bits & 1, name)
            require(name.lower() not in seen, 'дубликат ' + name)
            seen.add(name.lower())
            size += item.file_size
            require(size <= 100_000_000, 'превышен размер до сжатия')
        require('index.html' in archive.namelist() and archive.getinfo('index.html').file_size,
                'нет корневого index.html')
        require(archive.testzip() is None, 'CRC')


def check_apk(file):
    # Самоподписанный локальный пакет не является разрешённой подписью издателя.
    fingerprint = os.environ.get('SUNRIFT_CERT_SHA256', '').lower()
    require(file.suffix.lower() == '.apk' and re.fullmatch(r'[a-f0-9]{64}', fingerprint),
            'издатель должен подтвердить SHA-256 публичного сертификата для основного APK')
    signer = command('apksigner', 'verify', '--print-certs', file)
    manifest = command('aapt', 'dump', 'badging', file)
    require(f'Signer #1 certificate SHA-256 digest: {fingerprint}' in signer and
            not re.search(r'Sunrift-Test-Only|Android Debug|Signer #2', signer, re.I), 'чужая или тестовая подпись')
    code = json.loads((ROOT / 'promo/rustore/listing.ru.json').read_text(encoding='utf-8'))['versionCodeCandidate']
    version = json.loads((ROOT / 'package.json').read_text(encoding='utf-8'))['version']
    require(type(code) is int and code > 0 and re.fullmatch(r'\d+\.\d+\.\d+', version), 'некорректная версия кандидата')
    require(f"package: name='ru.yuliagrozovenko.sunrift' versionCode='{code}' versionName='{version}'" in manifest
            and "sdkVersion:'26'" in manifest and "targetSdkVersion:'36'" in manifest
            and 'uses-permission' not in manifest and 'application-debuggable' not in manifest, 'неверный пакет или разрешения')
    with ZipFile(EXPORT / 'rustore/sunrift-unsigned.apk') as expected, ZipFile(file) as signed:
        payload = [p for p in signed.namelist() if not p.startswith('META-INF/')]
        require(sorted(payload) == sorted(expected.namelist()) and
                all(expected.read(p) == signed.read(p) for p in payload), 'изменилось содержимое APK')


def validate(base, draft=False):
    preflight(base)
    require(json.loads((base / 'channels.json').read_text(encoding='utf-8')) == CHANNELS, 'channels.json')
    for path in ['checklist.tsv', 'release.md']:
        require((base / path).stat().st_size, path)
    rows = [['channel', 'path', 'status', 'count', 'unique', 'detail']]
    failures = []
    for row in rules():
        pattern, note = row['path'], row['check']
        files = matches(base, pattern)
        unique = len({digest(f) for f in files})
        status = 'LOCAL'
        if pattern == RELEASE and not files:
            status = 'BLOCKED'
            if not draft:
                failures.append(pattern)
        elif not files and note.startswith('-'):
            status = 'N/A'
        elif unique < int(row['min']) or unique != len(files) or note.startswith('-'):
            status = 'ERROR'
            failures.append(pattern)
        elif pattern == RELEASE:
            require(not draft and len(files) == 1, 'неожиданный пакет Android')
            check_apk(files[0])
            status = 'CERTIFICATE'
        rows.append([row['channel'], pattern, status, len(files), unique, note.lstrip('!-')])
    if (base / 'BUILD.json').exists():
        check_registers(base)
    tab(base / 'report.tsv', rows)
    if failures and failures != [RELEASE]:
        raise ValueError('не закрыты: ' + ', '.join(failures))
    for file, src in CLIENTS.items():
        dest = base / file
        require(list(dest.parent.iterdir()) == [dest], 'посторонний файл ' + str(dest.parent))
        if dest.suffix == '.zip':
            check_zip(dest)
        require(digest(dest) == digest(ROOT / 'release' / src), 'неверная версия ' + file)
    android = list((base / 'rustore/build').glob('*'))
    require(len(android) == (0 if draft or failures else 1), 'лишние файлы Android')
    for name, source in VIDEOS.items():
        require(digest(base / name) == digest(ROOT / 'promo' / source), name)
    # Не подменять согласованный экспорт другим файлом того же размера.
    with (base / 'payload.tsv').open(encoding='utf-8') as stream:
        manifest = {row['file']: row['sha256'] for row in csv.DictReader(stream, delimiter='\t')}
    actual = payload(base)
    require(actual == manifest, 'материалы изменились: пересоберите поставку')
    files = sorted(p for p in base.rglob('*') if p.is_file() and p != base / 'files.sha256')
    write(base / 'files.sha256', '\n'.join(f'{digest(f)}  {f.relative_to(base).as_posix()}' for f in files))
    require(not failures, 'не закрыты: ' + ', '.join(failures))
    print('64 позиции:', sum(r[2] == 'LOCAL' for r in rows), 'локально,',
          sum(r[2] == 'N/A' for r in rows), 'не применяются;',
          'BLOCKED: нет release-подписи' if draft else 'APK проверен', '|', len(files), 'файлов. Не допуск.')


def payload(base):
    return {f.relative_to(base).as_posix(): digest(f) for f in sorted(base.rglob('*'))
            if f.is_file() and f.relative_to(base).as_posix() not in EDITABLE
            and f.parent != base / 'rustore/build'}


def archive(name, content):
    path = EXPORT / name
    with ZipFile(path, 'w', compression=ZIP_DEFLATED) as out:
        for key, source in content.items():
            out.write(source, key)
    with ZipFile(path) as result:
        require(result.testzip() is None and sorted(result.namelist()) == sorted(content), 'ошибка ' + name)
    write(path.with_suffix('.zip.sha256'), f'{digest(path)}  {name}')
    print(digest(path), name)


def build(base, evidence_runs=None):
    EXPORT.mkdir(exist_ok=True)
    initialise(base)
    populate(base, evidence_runs or [])
    preflight(base)
    tab(base / 'payload.tsv', [['file', 'sha256'], *payload(base).items()])
    validate(base, draft=True)
    pack = {p.relative_to(base).as_posix(): p for p in sorted(base.rglob('*')) if p.is_file()}
    archive('Sunrift-publication-draft.zip', pack)
    # Отдельный белый список: ни исходников, ни серверных настроек, ни неподписанного APK.
    ready = {p: source for p,source in pack.items()
             if (p in CLIENTS and '/build/' in p) or p in VIDEOS
             or p in {'vk/launch/animated.json','rustore/card.md','web/card.md','ok/card.md','vk/card.md'}
             or p.startswith(('yandex/common/', 'yandex/ru/', 'vk/screenshots/', 'vk/icons/', 'vk/images/',
                              'vk/attachments/', 'web/preview/', 'rustore/phone/', 'rustore/tablet/'))
             or p == 'rustore/icon.png'}
    sums = EXPORT / 'UPLOAD-SHA256.txt'
    write(sums, '\n'.join(f'{digest(ready[p])}  {p}' for p in sorted(ready)))
    archive('Sunrift-upload-files.zip', {**ready, 'SHA256SUMS.txt':sums})
    api = ['package.json', 'src/product.js', 'src/campaign.js', 'src/expedition.js',
           'server/http.js', 'server/identity.js', 'server/index.js', 'server/orders.js',
           'server/web.js', 'server/service.js', 'server/shop.js']
    archive('Sunrift-API.zip', {**{p: ROOT / p for p in api}, 'BUILD.json': base / 'BUILD.json',
                                'DEPLOY.md': base / 'web/deploy.md'})


def verify():
    records = []
    sha = command('git', 'rev-parse', 'HEAD')
    browser = os.environ.get('CHROMIUM')
    for args in [['npm', 'run', 'verify:rustore'], ['npm', 'run', 'audit:layout'],
                 ['node', 'scripts/audit-maps.mjs'], ['node', 'scripts/audit-pcm.mjs'],
                 ['node', 'scripts/check-promo.mjs', '--video', '--social', '--publication']]:
        started = datetime.now(timezone.utc).isoformat(timespec='seconds')
        start = time.monotonic()
        subprocess.run(args, cwd=ROOT, check=True)
        records.append(dict(step=' '.join(args), status='PASS', started=started,
                            durationSeconds=round(time.monotonic() - start, 3),
                            browser=command(browser, '--version') if browser else 'auto'))
    require(command('git', 'rev-parse', 'HEAD') == sha, 'ревизия изменилась во время проверок')
    require(not command('git', 'status', '--porcelain'), 'сначала сохраните проверенные изменения в Git')
    EXPORT.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=EXPORT) as work:
        base = Path(work) / 'kit'
        build(base, records)
        validate(base, draft=True)
        with ZipFile(EXPORT / 'Sunrift-API.zip') as server:
            server.extractall(Path(work) / 'service')
        subprocess.run(['node', ROOT / 'scripts/smoke-api.mjs', Path(work) / 'service'], cwd=ROOT, check=True)
        # Отдельный отрицательный тест: даже переименованный preview не должен пройти проверку.
        with (base / 'rustore/build/Sunrift.apk').open('xb') as copy:
            copy.write((EXPORT / 'rustore/sunrift-preview.apk').read_bytes())
        try:
            # Передаём отпечаток самой локальной сборки: тестовая подпись всё равно запрещена.
            from unittest.mock import patch
            signed = base / 'rustore/build/Sunrift.apk'
            info = command('apksigner', 'verify', '--print-certs', signed)
            fingerprint = re.search(r'Signer #1 certificate SHA-256 digest: ([0-9a-f]{64})', info)
            require(fingerprint, 'нет отпечатка тестового APK')
            with patch.dict(os.environ, {'SUNRIFT_CERT_SHA256': fingerprint[1]}):
                validate(base)
        except ValueError as error:
            require('издатель' in str(error) or 'подпись' in str(error), str(error))
            print('QA-подпись не принимается: OK')
        else:
            raise ValueError('тестовая подпись принята вместо издателя')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action', choices=['init', 'build', 'check', 'check-draft', 'verify'])
    parser.add_argument('folder', type=Path, nargs='?')
    args = parser.parse_args()
    if bool(args.folder) == (args.action == 'verify'):
        parser.error('папка требуется для всех команд, кроме verify')
    try:
        if args.action == 'verify':
            verify()
            return 0
        base = args.folder.absolute()
        if args.action == 'init':
            initialise(base)
        elif args.action == 'build':
            build(base)
        else:
            validate(base, args.action == 'check-draft')
    except (ValueError, BadZipFile) as e:
        print('STOP:', e, file=sys.stderr)
        return 1
    except (OSError, subprocess.CalledProcessError) as e:
        print('ERROR:', e, file=sys.stderr)
        return 2
    return 0


if __name__ == '__main__':
    sys.exit(main())
