#!/usr/bin/env python3
"""Build the app's question files from the verified bank index files.

Usage: python3 tools/build_bank.py VERSION P1.json P2.json [P3.json ...]

VERSION is a whole number that must go up with every release of the bank, for
example 2026122901 (date plus a two-digit counter). Installed apps compare it to
decide whether the website holds a newer bank.

Writes public/data/questions.json, public/data/bank_version.json and
src/data/batches.json. Question wording, options, answers, quotes are copied
unchanged. Study topic and difficulty labels are made uniform, and internal
remarks are left out of the notes.
"""
import collections
import json
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
FIELDS = ['id', 'batch', 'category', 'topic', 'source_topic', 'subtopic', 'difficulty', 'question', 'options',
          'correct_option_index', 'explanation', 'notes', 'source_abbr', 'source_document_title', 'revision',
          'section', 'page', 'pdf_page', 'source_quote', 'review_status']
LEVELS = {'Easy': 'Basic', 'Medium': 'Intermediate', 'Hard': 'Advanced'}
REQUIRED = ['id', 'question', 'explanation', 'source_abbr', 'source_document_title', 'section', 'page', 'source_quote']


def public_note(text):
    """Notes are shown in the app, so leave out who decided and internal document numbers."""
    text = re.sub(r' \(Rameez, [^)]*\)', '', text)
    text = text.replace('Rameez decided', 'It was decided')
    return re.sub(r' per FEEDBACK-\d+', '', text)


def study_topic(q, phase1_topics, by_source, mixed, labels):
    label = q.get('topic') or ''
    if label in phase1_topics:
        return label
    src = q['source_abbr']
    if src in by_source:
        return by_source[src]
    if src in mixed:
        return labels.get(label, mixed[src])
    raise SystemExit(f"{q['id']}: source {src!r} has no study topic. Add it to tools/topic_map.json.")


def main():
    version, files = int(sys.argv[1]), sys.argv[2:]
    tm = json.loads((ROOT / 'tools/topic_map.json').read_text())
    by_source = {s: t for t, l in tm['sources'].items() for s in l}
    raw = [q for f in files for q in json.loads(pathlib.Path(f).read_text())]
    # Phase 1 questions (IDs below HSE-10501) already carry the final study topics
    num = lambda q: int(q['id'].split('-')[1])
    phase1_topics = {q['topic'] for q in raw if num(q) < 10501}

    out, seen = [], set()
    for q in raw:
        if q['id'] in seen:
            raise SystemExit(f"Repeated ID {q['id']}")
        seen.add(q['id'])
        bad = [k for k in REQUIRED if not str(q.get(k) or '').strip()]
        o = q['options']
        if bad or len(o) != 4 or len(set(o)) != 4 or not all(isinstance(x, str) and x.strip() for x in o) \
                or q['correct_option_index'] not in range(4):
            raise SystemExit(f"{q['id']}: incomplete question {bad}")
        r = {k: (q.get(k) if q.get(k) is not None else '') for k in FIELDS}
        r['topic'] = study_topic(q, phase1_topics, by_source, tm['mixed'], tm['labels'])
        r['source_topic'] = q.get('source_topic') or q.get('topic') or q.get('subtopic') or ''
        r['difficulty'] = LEVELS.get(q['difficulty'], q['difficulty'])
        r['notes'] = public_note(r['notes'])
        out.append(r)
    out.sort(key=num)

    groups = collections.OrderedDict()
    for r in out:
        # A few batches were saved without their number; list those by source document
        groups.setdefault(r['batch'] or r['source_abbr'], []).append(r)
    batches = []
    for name, l in groups.items():
        docs = list(dict.fromkeys(r['source_document_title'] for r in l))
        first, last = l[0]['id'], l[-1]['id']
        batches.append({'batchId': name, 'sourceDoc': docs[0] + (f' and {len(docs) - 1} more' if len(docs) > 1 else ''),
                        'idRange': first if first == last else f'{first} to {last}', 'loadedCount': len(l), 'status': 'approved'})

    dump = lambda p, d, **k: (ROOT / p).write_text(json.dumps(d, ensure_ascii=False, **k) + '\n')
    # One question per line: small file, and changes stay readable in git
    (ROOT / 'public/data/questions.json').write_text(
        '[\n' + ',\n'.join(json.dumps(r, ensure_ascii=False, separators=(',', ':')) for r in out) + '\n]\n')
    dump('public/data/bank_version.json', {'version': version, 'count': len(out)})
    dump('src/data/batches.json', batches, indent=1)
    print(len(out), 'questions,', len(batches), 'batches')
    for t, n in collections.Counter(r['topic'] for r in out).most_common():
        print(f'{n:5} {t}')


main()
