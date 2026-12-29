#!/usr/bin/env python3
# Literature pipeline: search open-access papers and keep their full text locally for reading.
#   python3 -I research/lit.py search "power grasp finger joint angles" [-n 8]   -> ranked list (all sources)
#   python3 -I research/lit.py get <id> ...      ids: arXiv:2310.11599, PMC1234567, doi:10.xxx/yyy, W123 (OpenAlex)
# Sources reachable from this session: OpenAlex, Crossref (metadata), Europe PMC (full text XML of PMC open-access
# papers), PMC, arXiv. Full text lands in research/papers/<id>.txt and research/index.json. Not for the artifact.
import json, os, re, subprocess, sys, urllib.parse, urllib.request, html

HERE = os.path.dirname(os.path.abspath(__file__)); PAP = os.path.join(HERE, 'papers'); os.makedirs(PAP, exist_ok=True)
IDX = os.path.join(HERE, 'index.json')
UA = {'User-Agent': 'research-client/1.0'}

def fetch(url, binary=False, timeout=40):
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=timeout) as r:
        b = r.read(); return b if binary else b.decode('utf-8', 'replace')

def search(q, n=8):
    out = []
    try:
        j = json.loads(fetch('https://api.openalex.org/works?' + urllib.parse.urlencode({'search': q, 'per-page': n, 'filter': 'is_oa:true',
            'select': 'id,doi,title,publication_year,cited_by_count,best_oa_location,ids'})))
        for w in j['results']:
            ids = w.get('ids') or {}; pmc = (ids.get('pmcid') or '').rsplit('/', 1)[-1]
            out.append({'src': 'openalex', 'id': pmc or ('doi:' + w['doi'].split('doi.org/')[-1] if w.get('doi') else w['id'].rsplit('/', 1)[-1]),
                        'year': w.get('publication_year'), 'cites': w.get('cited_by_count'), 'title': w.get('title'),
                        'pdf': ((w.get('best_oa_location') or {}).get('pdf_url'))})
    except Exception as e: print('openalex:', e, file=sys.stderr)
    try:
        j = json.loads(fetch('https://www.ebi.ac.uk/europepmc/webservices/rest/search?' + urllib.parse.urlencode({'query': q + ' AND OPEN_ACCESS:y', 'format': 'json', 'pageSize': n, 'resultType': 'lite'})))
        for r in j['resultList']['result']:
            if r.get('pmcid'): out.append({'src': 'europepmc', 'id': r['pmcid'], 'year': r.get('pubYear'), 'cites': r.get('citedByCount'), 'title': r.get('title')})
    except Exception as e: print('europepmc:', e, file=sys.stderr)
    try:
        x = fetch('http://export.arxiv.org/api/query?' + urllib.parse.urlencode({'search_query': 'all:' + q, 'max_results': n}))
        for e in re.findall(r'<entry>(.*?)</entry>', x, re.S):
            aid = re.search(r'<id>http://arxiv.org/abs/([^<v]+)', e); t = re.search(r'<title>(.*?)</title>', e, re.S); y = re.search(r'<published>(\d{4})', e)
            if aid: out.append({'src': 'arxiv', 'id': 'arXiv:' + aid.group(1), 'year': y and y.group(1), 'title': ' '.join(t.group(1).split()) if t else ''})
    except Exception as e: print('arxiv:', e, file=sys.stderr)
    seen, res = set(), []
    for r in out:
        k = (r['title'] or '').lower()[:60]
        if k and k not in seen: seen.add(k); res.append(r)
    return res

def pdf_text(b):
    p = os.path.join(PAP, '_tmp.pdf'); open(p, 'wb').write(b)
    t = subprocess.run(['pdftotext', '-layout', p, '-'], capture_output=True, text=True).stdout; os.remove(p); return t

def get(pid):
    if pid.startswith('arXiv:'):
        return pdf_text(fetch('https://arxiv.org/pdf/' + pid[6:], binary=True))
    if pid.startswith('PMC'):
        x = fetch('https://www.ebi.ac.uk/europepmc/webservices/rest/%s/fullTextXML' % pid)
        x = re.sub(r'<(table-wrap|ref-list)[\s\S]*?</\1>', '', x); x = re.sub(r'</(p|title|sec)>', '\n', x)
        return html.unescape(re.sub(r'<[^>]+>', '', x))
    if pid.startswith('doi:') or pid.startswith('W'):
        w = json.loads(fetch('https://api.openalex.org/works/' + (('doi:' + pid[4:]) if pid.startswith('doi:') else pid)))
        pmc = ((w.get('ids') or {}).get('pmcid') or '').rsplit('/', 1)[-1]
        if not pmc and w.get('doi'):   # Europe PMC often holds an author manuscript the publisher site does not serve
            try:
                j = json.loads(fetch('https://www.ebi.ac.uk/europepmc/webservices/rest/search?' + urllib.parse.urlencode({'query': 'DOI:"%s"' % w['doi'].split('doi.org/')[-1], 'format': 'json', 'resultType': 'lite'})))
                pmc = next((r['pmcid'] for r in j['resultList']['result'] if r.get('pmcid')), '')
            except Exception: pass
        if pmc: return get(pmc)
        for loc in [w.get('best_oa_location')] + (w.get('locations') or []):
            u = (loc or {}).get('pdf_url')
            if u:
                try: return pdf_text(fetch(u, binary=True))
                except Exception as e: print('  pdf blocked:', u, e, file=sys.stderr)
        ab = w.get('abstract_inverted_index')
        if ab:
            pos = sorted((i, k) for k, v in ab.items() for i in v); return 'ABSTRACT ONLY\n' + ' '.join(k for _, k in pos)
    raise RuntimeError('no open full text reachable')

if __name__ == '__main__':
    cmd, args = sys.argv[1], sys.argv[2:]
    if cmd == 'search':
        n = 8
        if '-n' in args: i = args.index('-n'); n = int(args[i + 1]); del args[i:i + 2]
        for r in search(' '.join(args), n): print('%-28s %-5s %-6s %s' % (r['id'], r.get('year') or '', r.get('cites') or '', (r['title'] or '')[:110]))
    elif cmd == 'get':
        idx = json.load(open(IDX)) if os.path.exists(IDX) else {}
        for pid in args:
            try:
                t = get(pid); fn = re.sub(r'[^A-Za-z0-9._-]', '_', pid) + '.txt'; open(os.path.join(PAP, fn), 'w').write(t)
                idx[pid] = {'file': 'papers/' + fn, 'chars': len(t), 'full': not t.startswith('ABSTRACT ONLY')}
                print('OK  ', pid, len(t), 'chars', '(abstract only)' if t.startswith('ABSTRACT ONLY') else '')
            except Exception as e: print('FAIL', pid, e)
        json.dump(idx, open(IDX, 'w'), indent=1)
