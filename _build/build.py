#!/usr/bin/env python3
"""AI 수준 트래커 웹사이트 빌드.

data.js(트래커 숫자와 소식)와 _build/src/index.html(트래커 화면)로
검색엔진이 읽을 수 있는 페이지를 만든다.

  python3 -I _build/build.py

만드는 것
  index.html          트래커 화면 + 검색용 head(제목, 설명, 공유 이미지, 구조화 데이터)
  news/               소식 모음과 소식 한 개마다 페이지, RSS(news/feed.xml)
  jobs/               직업별 AI 활용도 모음과 직업 한 개마다 페이지
  about/, privacy/    소개, 개인정보 처리방침
  404.html, robots.txt, sitemap.xml, ads.txt(애드센스 번호가 있을 때)
  assets/tracker.css  트래커 화면의 스타일을 그대로 꺼낸 것(하위 페이지가 같이 씀)

설정은 _build/config.json. site_url만 바꾸면 주소가 전부 따라 바뀐다.
"""
import datetime
import html
import json
import pathlib
import re
import urllib.parse

ROOT = pathlib.Path(__file__).resolve().parent.parent
BUILD = ROOT / '_build'
CFG = json.loads((BUILD / 'config.json').read_text(encoding='utf-8'))
SITE = CFG['site_url'].rstrip('/')
BASE = (urllib.parse.urlparse(SITE).path.rstrip('/') or '') + '/'
NAME = CFG.get('site_name', 'AI 수준 트래커')
INSTA = CFG.get('instagram', 'https://www.instagram.com/by.graduation/')
ADS = (CFG.get('adsense_client') or '').strip()
# 캐시 무효화: 파일 내용이 바뀌면 주소 뒤 ?v= 값도 바뀌어서 브라우저가 옛 data.js를 쓰지 않는다.
# (날짜로 하면 같은 날 두 번 올리거나 서울과 UTC 날짜가 다를 때 옛 파일이 그대로 보인다.)
import hashlib
def _hash(*names):
    h = hashlib.sha1()
    for n in names:
        f = ROOT / n
        if f.exists():
            h.update(f.read_bytes())
    return h.hexdigest()[:10]
ASSET_V = _hash('data.js', 'app.js', 'assets/page.css', '_build/src/index.html')
DATA_V = _hash('data.js')

# 직업 주소: SOC 코드 -> 짧은 영어 이름. 새 직업이 data.js에 생기면 여기 한 줄 넣는다(없으면 영어 직업명으로 만든다).
JOB_SLUG = {
    '15-1252': 'software-developer', '15-1254': 'web-developer', '15-2051': 'data-scientist',
    '15-1212': 'security-analyst', '17-2061': 'hardware-engineer', '15-1255': 'game-designer',
    '27-1024': 'graphic-designer', '27-1014': 'animator', '27-4032': 'video-editor',
    '27-4021': 'photographer', '27-1025': 'interior-designer', '27-3043': 'writer',
    '27-3023': 'journalist', '27-3091': 'translator', '27-3031': 'pr-specialist',
    '27-2011': 'actor', '27-2042': 'musician', '25-2021': 'elementary-teacher',
    '25-2022': 'middle-school-teacher', '25-2031': 'high-school-teacher', '21-1012': 'school-counselor',
    '19-3033': 'psychologist', '29-1215': 'doctor', '29-1141': 'nurse', '29-1051': 'pharmacist',
    '29-1021': 'dentist', '29-1123': 'physical-therapist', '19-1042': 'medical-scientist',
    '23-1011': 'lawyer', '13-2011': 'accountant', '13-1161': 'marketer', '13-2051': 'financial-analyst',
    '43-9061': 'office-clerk', '17-1011': 'architect', '17-2141': 'mechanical-engineer',
    '47-2111': 'electrician', '49-3023': 'auto-mechanic', '43-4051': 'customer-service',
    '41-2031': 'retail-salesperson', '35-1011': 'chef', '39-5012': 'hairdresser', '33-3051': 'police-officer',
}
# 같은 SOC를 두 직업이 같이 쓰면 영어 이름으로 구분한다.
JOB_SLUG_BY_EN = {'Web and Digital Interface Designers': 'ui-designer'}

SRC = {
    'labor': ('Anthropic, 「Labor market impacts of AI」(2026.3.5)', 'https://www.anthropic.com/research/labor-market-impacts'),
    'aei': ('Anthropic Economic Index 자료(2026.6.26 공개)', 'https://huggingface.co/datasets/Anthropic/EconomicIndex'),
    'stanford': ('Stanford Digital Economy Lab, 2026년 8월', 'https://digitaleconomy.stanford.edu/news/canariesaug26/'),
    'bok': ('한국은행 BOK 이슈노트 제2026-19호 「청년고용 위축, AI탓인가?」, 2026년 8월',
            'https://www.bok.or.kr/portal/bbs/P0002353/view.do?menuNo=200433&nttId=11063845'),
}
JOB_MIN_SHARE = 0.05  # app.js와 같은 기준: 대화가 이보다 적으면 맡기기/같이 하기 비율을 보여 주지 않는다.

e = lambda s: html.escape(str(s), quote=True)


# ---------------------------------------------------------------- 자료
def load_data():
    s = (ROOT / 'data.js').read_text(encoding='utf-8')
    return json.loads(s[s.index('{'):s.rindex('}') + 1])


def lines(body):
    return [x.strip() for x in str(body or '').split('\n') if x.strip()]


NUM_RE = r'(?<![\w.\-])\d[\d,]*(?:\.\d+)?(?:%p|%|점|배|개월|개|편|시간|달러|분|명)'
MARK_RE = re.compile(NUM_RE + r'|\(추측\)|추측:', re.ASCII)


def rich(s):
    """app.js의 richText와 같다: 단위가 붙은 숫자는 형광펜, 추측은 빨간 펜."""
    out, last = [], 0
    s = str(s)
    for m in MARK_RE.finditer(s):
        out.append(e(s[last:m.start()]))
        t = m.group(0)
        if '추측' in t:
            out.append(f'<span class="ait-pen">{e(t.replace("(", "").replace(")", ""))}</span>')
        else:
            out.append(f'<b class="ait-num">{e(t)}</b>')
        last = m.end()
    out.append(e(s[last:]))
    return ''.join(out)


def plain(s, n=150):
    s = re.sub(r'\s+', ' ', str(s)).strip()
    return s if len(s) <= n else s[:n - 1].rstrip() + '…'


def kdate(iso):
    y, m, d = (int(x) for x in iso.split('-'))
    return f'{y}년 {m}월 {d}일'


def news_items(data):
    """최신이 앞. 주소는 날짜, 같은 날 두 번째부터 -2, -3. data.js는 새 소식을 앞에 넣으므로 뒤(오래된 것)부터 번호를 준다."""
    ups = data.get('updates', [])
    seen, ids = {}, [None] * len(ups)
    for i in range(len(ups) - 1, -1, -1):
        dt = ups[i]['date']
        seen[dt] = seen.get(dt, 0) + 1
        ids[i] = dt if seen[dt] == 1 else f'{dt}-{seen[dt]}'
    items = [dict(u, id=ids[i], _i=i) for i, u in enumerate(ups)]
    items.sort(key=lambda r: (r['date'], -r['_i']), reverse=True)
    return items


def job_slug(j):
    if j.get('en') in JOB_SLUG_BY_EN:
        return JOB_SLUG_BY_EN[j['en']]
    return JOB_SLUG.get(j.get('soc')) or re.sub(r'[^a-z0-9]+', '-', j['en'].lower()).strip('-')


def josa(word, with_final, without_final):
    """마지막 한글 글자에 받침이 있으면 앞의 조사(은/이), 없으면 뒤의 조사(는/가)."""
    word = re.sub(r'\([^)]*\)\s*$', '', str(word))  # 괄호 안 설명은 건너뛰고 읽는다: 의사(가정의학)는
    for ch in reversed(word):
        if '가' <= ch <= '힣':
            return with_final if (ord(ch) - 0xAC00) % 28 else without_final
    return without_final


def pct(x):
    return None if x is None else round(x * 100)


# ---------------------------------------------------------------- 공통 틀
def url(path):
    return SITE + BASE + path.lstrip('/') if path else SITE + BASE


def href(path):
    return BASE + path.lstrip('/')


def head_common(title, desc, path, og_type='website', jsonld=None, extra=''):
    canon = url(path)
    parts = [
        f'<title>{e(title)}</title>',
        f'<meta name="description" content="{e(desc)}">',
        f'<link rel="canonical" href="{e(canon)}">',
        '<meta name="theme-color" content="#F3F5F4">',
        f'<meta property="og:type" content="{og_type}">',
        f'<meta property="og:site_name" content="{e(NAME)}">',
        f'<meta property="og:title" content="{e(title)}">',
        f'<meta property="og:description" content="{e(desc)}">',
        f'<meta property="og:url" content="{e(canon)}">',
        f'<meta property="og:image" content="{e(url("og.png"))}">',
        '<meta property="og:image:width" content="1200">',
        '<meta property="og:image:height" content="630">',
        '<meta property="og:locale" content="ko_KR">',
        '<meta name="twitter:card" content="summary_large_image">',
        f'<link rel="icon" href="{href("favicon.svg")}" type="image/svg+xml">',
        f'<link rel="icon" href="{href("favicon-48.png")}" sizes="48x48" type="image/png">',
        f'<link rel="apple-touch-icon" href="{href("apple-touch-icon.png")}">',
        f'<link rel="alternate" type="application/rss+xml" title="{e(NAME)} 소식" href="{href("news/feed.xml")}">',
    ]
    if CFG.get('google_site_verification'):
        parts.append(f'<meta name="google-site-verification" content="{e(CFG["google_site_verification"])}">')
    if CFG.get('naver_site_verification'):
        parts.append(f'<meta name="naver-site-verification" content="{e(CFG["naver_site_verification"])}">')
    if ADS:
        parts.append(f'<meta name="google-adsense-account" content="{e(ADS)}">')
        parts.append(f'<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client={e(ADS)}" crossorigin="anonymous"></script>')
    for ld in (jsonld or []):
        parts.append('<script type="application/ld+json">' + json.dumps(ld, ensure_ascii=False).replace('</', '<\\/') + '</script>')
    return '\n'.join(parts) + extra


PUBLISHER = {'@type': 'Organization', 'name': '졸업할 때쯤', 'url': INSTA}

FOOTER_LINKS = lambda: (
    '<p class="ait-footer-links">'
    f'<a href="{href("")}">트래커</a>'
    f'<a href="{href("news/")}">AI 소식 모음</a>'
    f'<a href="{href("jobs/")}">직업별 AI 활용도</a>'
    f'<a href="{href("pricing/")}">AI 요금제 비교</a>'
    f'<a href="{href("about/")}">소개</a>'
    f'<a href="{href("privacy/")}">개인정보 처리방침</a>'
    '</p>')


def footer():
    return f'''<footer class="ait-footer">
    <p class="ait-footer-main">만든 사람: 졸업할 때쯤 <a href="{e(INSTA)}" target="_blank" rel="noopener">@by.graduation</a></p>
    <p>AI 시대 진로·취업 이야기를 인스타그램에서 근거와 함께 정리하고 있어요. 틀린 곳은 인스타그램 DM으로 알려 주세요.</p>
    {FOOTER_LINKS()}
  </footer>'''


def nav(current):
    tabs = [('', '트래커', 'home'), ('news/', '소식', 'news'), ('jobs/', '직업별 AI', 'jobs'), ('pricing/', '요금제', 'pricing'), ('about/', '소개', 'about')]
    t = ''.join(
        f'<a class="ait-tab" href="{href(p)}"{" aria-current=\"page\"" if k == current else ""}>{label}</a>'
        for p, label, k in tabs)
    return f'''<nav class="ait-nav" aria-label="사이트 메뉴">
    <a class="ait-brand" href="{href("")}">{e(NAME)}</a>
    <div class="ait-tabs">{t}</div>
  </nav>'''


def page(path, title, desc, body, current='', og_type='website', jsonld=None, crumbs=None):
    ld = list(jsonld or [])
    if crumbs:
        ld.append({'@context': 'https://schema.org', '@type': 'BreadcrumbList', 'itemListElement': [
            {'@type': 'ListItem', 'position': i + 1, 'name': n, 'item': url(p)} for i, (n, p) in enumerate(crumbs)]})
    crumb_html = ''
    if crumbs and len(crumbs) > 1:
        crumb_html = '<p class="pg-crumbs">' + ' <span aria-hidden="true">/</span> '.join(
            f'<a href="{href(p)}">{e(n)}</a>' for n, p in crumbs[:-1]) + '</p>'
    doc = f'''<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
{head_common(title, desc, path, og_type, ld)}
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/pretendard@1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Nanum+Pen+Script&display=swap">
<link rel="stylesheet" href="{href("assets/tracker.css")}?v={ASSET_V}">
<link rel="stylesheet" href="{href("assets/page.css")}?v={ASSET_V}">
</head>
<body>
<div class="pub">
<div class="ait pg">
  {nav(current)}
  <main class="pg-main">
  {crumb_html}
{body}
  </main>
  {footer()}
</div>
</div>
</body>
</html>
'''
    out = ROOT / path / 'index.html' if path and path.endswith('/') else ROOT / (path or 'index.html')
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(doc, encoding='utf-8')
    return out


def src_link(key):
    label, u = SRC[key]
    return f'<a href="{e(u)}" target="_blank" rel="noopener">{e(label)}</a>'


# ---------------------------------------------------------------- 소식
def news_body_lists(r):
    out = []
    for title, key, cls in (('확인된 사실', 'facts', 'ait-log-facts'), ('해석', 'interpretation', 'ait-log-read')):
        items = lines(r.get(key))
        if items:
            out.append(f'<div class="{cls}"><h2 class="pg-h4">{title}</h2><ul>' +
                       ''.join(f'<li>{rich(x)}</li>' for x in items) + '</ul></div>')
    links = lines(r.get('links'))
    if links:
        ps = []
        for s in links:
            label, _, u = s.partition('|')
            org, _, rest = label.strip().partition(' · ')
            inner = f'<b>{e(org)}</b> {e(rest)}' if rest else e(org if u else s)
            u = u.strip()
            ps.append(f'<a href="{e(u)}" target="_blank" rel="noopener">{inner}</a>' if re.match(r'^https?://', u)
                      else f'<span class="ait-log-src">{inner}</span>')
        out.append('<p class="ait-log-links"><span class="ait-log-links-h">출처</span>' + ''.join(ps) + '</p>')
    return '\n'.join(out)


def build_news(data):
    items = news_items(data)
    paths = []
    for i, r in enumerate(items):
        path = f'news/{r["id"]}/'
        desc = plain(lines(r.get('facts'))[0] if lines(r.get('facts')) else r['title'])
        newer = items[i - 1] if i > 0 else None
        older = items[i + 1] if i + 1 < len(items) else None
        pager = '<nav class="pg-pager" aria-label="다른 소식">'
        pager += (f'<a class="pg-prev" href="{href("news/" + older["id"] + "/")}"><span>이전 소식</span>{e(older["title"])}</a>' if older else '<span></span>')
        pager += (f'<a class="pg-next" href="{href("news/" + newer["id"] + "/")}"><span>다음 소식</span>{e(newer["title"])}</a>' if newer else '<span></span>')
        pager += '</nav>'
        body = f'''  <article class="ait-log-item is-latest pg-article">
    <p class="ait-log-date"><time datetime="{r["date"]}">{kdate(r["date"])}</time></p>
    <div class="ait-log-body">
      <h1 class="pg-news-h">{e(r["title"])}</h1>
{news_body_lists(r)}
    </div>
  </article>
  {pager}
  <section class="ait-block pg-cta">
    <h2 class="pg-h3">이 소식, 그래프로 보면 어디쯤일까요?</h2>
    <p>트래커에서 지금 가장 앞선 AI가 혼자 해내는 일의 길이와 종합 점수를 같이 볼 수 있어요.</p>
    <div class="ait-actions">
      <a class="ait-btn" href="{href("")}">트래커 보기</a>
      <a class="ait-btn is-quiet" href="{href("jobs/")}">내 희망 직업 찾아보기</a>
      <a class="ait-btn is-quiet" href="{href("news/")}">소식 모두 보기</a>
    </div>
  </section>'''
        ld = [{'@context': 'https://schema.org', '@type': 'Article', 'headline': r['title'][:110],
               'datePublished': r['date'], 'dateModified': r['date'], 'inLanguage': 'ko',
               'description': desc, 'image': [url('og.png')], 'mainEntityOfPage': url(path),
               'author': PUBLISHER, 'publisher': PUBLISHER}]
        page(path, f'{r["title"]} | {NAME}', desc, body, 'news', 'article', ld,
             [(NAME, ''), ('소식', 'news/'), (r['title'], path)])
        paths.append((path, r['date']))

    # 모음
    rows = []
    for r in items:
        first = lines(r.get('facts'))[0] if lines(r.get('facts')) else ''
        rows.append(f'''    <li class="pg-news-row">
      <p class="ait-log-date"><time datetime="{r["date"]}">{kdate(r["date"])}</time></p>
      <div><h2 class="pg-h3"><a href="{href("news/" + r["id"] + "/")}">{e(r["title"])}</a></h2>
      <p>{rich(first)}</p></div>
    </li>''')
    body = f'''  <header class="ait-vh pg-head">
    <h1 class="ait-h2">AI 소식 모음</h1>
    <p class="ait-lede">새 AI 모델, 연구 결과, 일자리 통계 가운데 원문으로 확인한 것만 날짜순으로 모았어요. 소식마다 확인된 사실과 해석을 나눠 적고, 추측에는 빨간 글씨로 <span class="ait-pen">추측</span>을 붙여요.</p>
  </header>
  <ol class="pg-news-list">
{chr(10).join(rows)}
  </ol>'''
    latest = items[0]['date'] if items else CFG['pages_updated']
    page('news/', f'AI 소식 모음 | {NAME}',
         '새 AI 모델, 연구 결과, 일자리 통계 가운데 원문으로 확인한 소식만 날짜순으로 정리했어요. 중고등학생 눈높이로 사실과 해석을 나눠 적어요.',
         body, 'news', jsonld=[], crumbs=[(NAME, ''), ('소식', 'news/')])
    paths.insert(0, ('news/', latest))

    # RSS
    def rfc822(iso):
        d = datetime.datetime.strptime(iso, '%Y-%m-%d').replace(hour=9, tzinfo=datetime.timezone(datetime.timedelta(hours=9)))
        return d.strftime('%a, %d %b %Y %H:%M:%S +0900')
    feed = ['<?xml version="1.0" encoding="UTF-8"?>', '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel>',
            f'<title>{e(NAME)} 소식</title>', f'<link>{e(url("news/"))}</link>',
            '<description>AI 모델, 연구, 일자리 통계 가운데 원문으로 확인한 소식</description>', '<language>ko</language>',
            f'<atom:link href="{e(url("news/feed.xml"))}" rel="self" type="application/rss+xml"/>']
    for r in items[:30]:
        u = url(f'news/{r["id"]}/')
        d = '\n'.join(lines(r.get('facts')))
        feed.append(f'<item><title>{e(r["title"])}</title><link>{e(u)}</link><guid isPermaLink="true">{e(u)}</guid>'
                    f'<pubDate>{rfc822(r["date"])}</pubDate><description>{e(d)}</description></item>')
    feed.append('</channel></rss>')
    (ROOT / 'news' / 'feed.xml').write_text('\n'.join(feed) + '\n', encoding='utf-8')
    return items, paths


# ---------------------------------------------------------------- 직업
READ_HOW = f'''<ul>
      <li><b>AI가 실제로 쓰이는 일:</b> 그 직업이 하는 일 가운데 실제 업무에서 AI(Claude)가 쓰이고 있는 일의 비중이에요. 일에 쓰는 시간으로 가중했고, 통째로 맡긴 경우는 1, 같이 한 경우는 0.5로 셌어요.<span class="ait-src">출처: {src_link("labor")}</span></li>
      <li><b>맡기기 vs 같이 하기:</b> 2026년 5월 Claude 대화 중 이 직업의 일과 관련된 대화를, AI한테 결과를 통째로 맡긴 경우(맡기기)와 묻고 고치며 같이 한 경우(같이 하기)로 나눈 비율이에요.<span class="ait-src">출처: {src_link("aei")}</span></li>
      <li>둘 다 미국 직업 분류와 Claude 한 서비스 기준이에요. 한국 직업 이름은 가장 가까운 미국 직업에 맞춘 거라 완전히 같지는 않아요.</li>
    </ul>'''


def exposure_note(p):
    return ('아직 AI가 거의 안 닿는 일이 대부분이에요.' if p < 5 else '일부 일에만 AI가 쓰이고 있어요.' if p < 25
            else '꽤 많은 일에 AI가 쓰이고 있어요.' if p < 50 else '절반 넘는 일에 AI가 쓰이고 있어요.')


def split_ok(j):
    return j.get('share') is not None and j['share'] >= JOB_MIN_SHARE and j.get('aug') is not None


def job_card(j):
    p = pct(j.get('exposure'))
    if p is None:
        s1 = '<p class="ait-job-v is-none">자료 없음</p>'
    else:
        s1 = (f'<p class="ait-job-v"><b>{p}</b><span>%</span></p>'
              f'<div class="ait-job-bar"><i style="width:{max(p, 1)}%"></i></div>'
              f'<p class="ait-job-note">{exposure_note(p)}</p>')
    if not split_ok(j):
        s2 = ('<p class="ait-job-v is-none">대화가 적어요</p>'
              '<p class="ait-job-note">이 직업 일과 관련된 대화가 아직 적어서, 맡기기와 같이 하기 비율은 믿고 보기 어려워 빼 뒀어요.</p>')
    else:
        aug = round(j['aug']); auto = 100 - aug
        verdict = ('같이 하는 쪽이 훨씬 많아요. 사람이 방향을 잡고 AI가 돕는 모습이에요.' if aug >= 60
                   else '같이 하는 쪽이 조금 더 많아요.' if aug >= 50
                   else '통째로 맡기는 쪽이 더 많아요. 그만큼 사람이 결과를 확인하는 일이 중요해져요(추측).' if auto >= 60
                   else '맡기기와 같이 하기가 비슷해요.')
        s2 = (f'<div class="ait-job-split"><i class="is-aug" style="width:{aug}%"></i><i class="is-auto" style="width:{auto}%"></i></div>'
              f'<div class="ait-job-legend"><span class="is-aug"><b>{aug}%</b> 같이 하기</span><span class="is-auto"><b>{auto}%</b> 맡기기</span></div>'
              f'<p class="ait-job-note">{rich(verdict)}</p>')
    return f'''<div class="ait-job-stats">
        <div class="ait-job-stat"><h2 class="ait-job-k">AI가 실제로 쓰이는 일</h2>{s1}</div>
        <div class="ait-job-stat"><h2 class="ait-job-k">AI한테 쓸 때</h2>{s2}</div>
      </div>'''


def build_jobs(data):
    jobs = data.get('jobs', [])
    for j in jobs:
        j['slug'] = job_slug(j)
    assert len({j['slug'] for j in jobs}) == len(jobs), '직업 주소가 겹쳐요'
    n = len(jobs)
    paths = []
    for j in jobs:
        p = pct(j.get('exposure'))
        path = f'jobs/{j["slug"]}/'
        # 43개 가운데 몇 번째
        if p is None:
            rank = ''
        elif j['exposure'] > 0:
            higher = sum(1 for x in jobs if x.get('exposure') is not None and x['exposure'] > j['exposure'])
            rank = f'이 사이트에서 정리한 직업 {n}개 가운데 AI가 실제로 쓰이는 일의 비중이 <b class="ait-num">{higher + 1}번째</b>로 높아요.'
        else:
            zeros = sum(1 for x in jobs if x.get('exposure') == 0)
            rank = f'이 사이트에서 정리한 직업 {n}개 가운데, 이 자료에서 AI가 쓰이는 일이 관찰되지 않은 직업 {zeros}개 중 하나예요.'
        peers = sorted([x for x in jobs if x['group'] == j['group']], key=lambda x: -(x.get('exposure') or 0))
        peer_rows = ''.join(
            f'<li{" class=\"is-me\"" if x is j else ""}><a href="{href("jobs/" + x["slug"] + "/")}"{" aria-current=\"page\"" if x is j else ""}>{e(x["ko"])}</a>'
            f'<span class="pg-mini"><i style="width:{max(pct(x.get("exposure")) or 0, 1)}%"></i></span><b>{pct(x.get("exposure"))}%</b></li>'
            for x in peers)
        share_line = ''
        if split_ok(j):
            share_line = f'<p>2026년 5월 Claude 대화 가운데 {e(j["ko"])} 일과 관련된 대화는 {rich(str(j["share"]) + "%")}였어요.<span class="ait-src">출처: {src_link("aei")}</span></p>'
        # 대체 질문에 대한 답
        replace = [f'<li>이 숫자만으로는 알 수 없어요. AI가 쓰이는 일이 많다는 건 그 일을 AI와 나눠 하고 있다는 뜻이지, 일자리가 그만큼 없어진다는 뜻은 아니에요.</li>',
                   f'<li>실제 통계에서 먼저 보이는 변화는 직업이 통째로 사라지는 게 아니라 신입이 들어가는 첫 자리가 좁아지는 쪽이에요. 미국 22~25세의 AI 노출이 큰 직종 고용은 기대치보다 약 <b class="ait-num">19%</b> 낮았는데, 경력자에게는 이런 차이가 없었어요.<span class="ait-src">출처: {src_link("stanford")}</span></li>']
        if split_ok(j):
            aug = round(j['aug']); auto = 100 - aug
            if aug >= 50:
                replace.append(f'<li>{e(j["ko"])} 일에서는 같이 하기가 <b class="ait-num">{aug}%</b>로 더 많아요. 한국은행은 AI를 보조로 쓰는 비중이 높은 업종에서는 청년 고용이 줄어드는 패턴이 없었다고 봤어요. 업종 단위로 본 결과라 이 직업에 그대로 들어맞는다는 뜻은 아니에요.<span class="ait-src">출처: {src_link("bok")}</span></li>')
            elif auto >= 60:
                replace.append(f'<li>{e(j["ko"])} 일에서는 맡기기가 <b class="ait-num">{auto}%</b>로 더 많아요. 한국은행 분석에서는 자동화 비중이 높은 업종일수록 청년 고용 감소가 컸어요. 업종 단위로 본 결과라 이 직업에 그대로 들어맞는다는 뜻은 아니에요.<span class="ait-src">출처: {src_link("bok")}</span></li>')
        desc = (f'{j["ko"]} 일 가운데 AI가 실제로 쓰이는 일은 {p}%예요(Anthropic, 2026.3.5). '
                f'AI한테 일을 맡기는지 같이 하는지, 같은 분야 직업과 비교해 정리했어요.') if p is not None else \
               f'{j["ko"]} 일에 AI가 얼마나 쓰이는지 Anthropic 자료로 정리했어요.'
        body = f'''  <article class="pg-job">
    <section class="ait-block ait-job-card">
      <div class="ait-job-top">
        <span class="ait-job-tag">{e(j["group"])}</span>
        <h1 class="ait-job-name">{e(j["ko"])}</h1>
        <p class="ait-job-en">가장 가까운 미국 직업: {e(j["en"])} (SOC {e(j["soc"])})</p>
      </div>
      {job_card(j)}
      <p class="ait-job-src">출처: {src_link("labor")}, {src_link("aei")}. 미국 기준이에요.</p>
    </section>
    <section class="ait-block ait-career">
      <h2 class="pg-h3">다른 직업과 비교하면</h2>
      <p>{rank}</p>
      <p class="pg-sub">같은 {e(j["group"])} 분야, AI가 실제로 쓰이는 일의 비중</p>
      <ul class="pg-peers">{peer_rows}</ul>
      {share_line}
    </section>
    <section class="ait-block ait-career">
      <h2 class="pg-h3">그럼 {e(j["ko"])}{josa(j["ko"], "은", "는")} AI로 대체될까요?</h2>
      <ul>
        {"".join(replace)}
      </ul>
    </section>
    <section class="ait-block ait-career ait-job-how">
      <h2 class="pg-h3">이 숫자는 이렇게 읽어 주세요</h2>
      {READ_HOW}
    </section>
    <div class="ait-actions">
      <a class="ait-btn" href="{href("jobs/")}">다른 직업 찾아보기</a>
      <a class="ait-btn is-quiet" href="{href("")}">AI가 지금 어디까지 왔는지 보기</a>
    </div>
  </article>'''
        ld = [{'@context': 'https://schema.org', '@type': 'Article', 'headline': f'{j["ko"]}, 일에 AI가 얼마나 쓰일까',
               'inLanguage': 'ko', 'description': desc, 'dateModified': CFG['jobs_updated'], 'datePublished': CFG['jobs_updated'],
               'image': [url('og.png')], 'mainEntityOfPage': url(path), 'author': PUBLISHER, 'publisher': PUBLISHER}]
        page(path, f'{j["ko"]}, 일에 AI가 얼마나 쓰일까 | {NAME}', desc, body, 'jobs', 'article', ld,
             [(NAME, ''), ('직업별 AI', 'jobs/'), (j['ko'], path)])
        paths.append((path, CFG['jobs_updated']))

    # 모음
    groups = []
    for j in jobs:
        g = next((x for x in groups if x[0] == j['group']), None)
        if not g:
            groups.append(g := (j['group'], []))
        g[1].append(j)
    blocks = []
    for name, js in groups:
        rows = ''.join(
            f'<li><a href="{href("jobs/" + x["slug"] + "/")}">{e(x["ko"])}</a>'
            f'<span class="pg-mini"><i style="width:{max(pct(x.get("exposure")) or 0, 1)}%"></i></span><b>{pct(x.get("exposure"))}%</b></li>'
            for x in js)
        blocks.append(f'<section class="pg-job-group"><h2 class="ait-job-gname">{e(name)}</h2><ul class="pg-peers">{rows}</ul></section>')
    body = f'''  <header class="ait-vh pg-head">
    <h1 class="ait-h2">직업별로 AI는 얼마나 쓰이고 있을까요?</h1>
    <p class="ait-lede">희망 직업을 누르면 그 일에서 AI가 실제로 쓰이는 비중과, 사람들이 AI한테 일을 맡기는지 같이 하는지를 볼 수 있어요. Anthropic이 발표한 미국 자료를 가장 가까운 한국 직업 이름에 맞췄어요.</p>
  </header>
  <section class="ait-block">
    <p class="pg-sub">막대와 숫자: 그 직업의 일 가운데 AI가 실제로 쓰이는 일의 비중</p>
    <div class="pg-job-groups">{"".join(blocks)}</div>
  </section>
  <section class="ait-block ait-career ait-job-how">
    <h2 class="pg-h3">이 숫자는 이렇게 읽어 주세요</h2>
    {READ_HOW}
    <p>숫자가 높다고 그 직업이 사라진다는 뜻은 아니에요. 직업 페이지마다 그 이유를 같이 적어 뒀어요.</p>
  </section>'''
    page('jobs/', f'직업별 AI 활용도 {n}개 한눈에 보기 | {NAME}',
         f'소프트웨어 개발자, 디자이너, 교사, 간호사 등 직업 {n}개에서 AI가 실제로 얼마나 쓰이는지 Anthropic 자료로 정리했어요. AI 진로 고민할 때 같이 보세요.',
         body, 'jobs', crumbs=[(NAME, ''), ('직업별 AI', 'jobs/')])
    paths.insert(0, ('jobs/', CFG['jobs_updated']))
    return jobs, paths


# ---------------------------------------------------------------- 요금제 비교
def load_pricing():
    f = BUILD / 'pricing.json'
    return json.loads(f.read_text(encoding='utf-8')) if f.exists() else None


def pricing_body(P, mode):
    """요금제 비교 본문. mode='page'는 웹사이트 /pricing/, mode='view'는 트래커 안 화면(다른 사이트로 안 넘어감)."""
    cos = P['companies']
    blocks = []
    for t in P['tiers']:
        cards = []
        for c in cos:
            pl = t['plans'].get(c['key'])
            co = f'<p class="pr-co"><b>{e(c["name"])}</b> <span>{e(c["maker"])}</span></p>'
            if not pl:
                cards.append(f'<div class="pr-card is-none">{co}<p class="pr-none">이 가격대 요금제는 없어요</p></div>')
                continue
            sub = f'<p class="pr-sub">{e(pl["sub"])}</p>' if pl.get('sub') else ''
            pts = ''.join(f'<li>{e(x)}</li>' for x in pl.get('points', []))
            cards.append(f'<div class="pr-card">{co}<p class="pr-plan">{e(pl["plan"])}</p>'
                         f'<p class="pr-price">{e(pl["price"])}</p>{sub}<ul>{pts}</ul></div>')
        blocks.append(f'''  <section class="pr-tier">
    <h3 class="pr-tier-h">{e(t["name"])} <span>{e(t["hint"])}</span></h3>
    <div class="pr-cards">{"".join(cards)}</div>
  </section>''')
    summary = ''.join(f'<li>{rich(x)}</li>' for x in P.get('summary', []))
    ana = []
    for a in P.get('analysis', []):
        items = ''.join(f'<li>{rich(x)}</li>' for x in a.get('items', []))
        read = ''.join(f'<li>{rich(x)}</li>' for x in a.get('read', []))
        src = e(a.get('src', ''))
        if a.get('src_url'):
            src = f'<a href="{e(a["src_url"])}" target="_blank" rel="noopener">{src}</a>'
        ana.append(f'''  <article class="ait-log-body pr-ana">
    <h3>{e(a["title"])}</h3>
    <div class="ait-log-facts"><ul>{items}</ul></div>
    <div class="ait-log-read"><h4>해석</h4><ul>{read}</ul></div>
    <p class="pr-ana-src">출처: {src}</p>
  </article>''')
    picks = ''.join(f'<div class="pr-pick"><p class="pr-pick-k">{e(k)}</p><p class="pr-pick-v">{rich(v)}</p></div>' for k, v in P.get('picks', []))
    srcs = ''.join(f'<li><a href="{e(u)}" target="_blank" rel="noopener">{e(l)}</a></li>' for l, u in P['sources'])
    hx = 'h1' if mode == 'page' else 'h2'
    score_link = (f'<a href="{href("")}">트래커의 종합 점수</a>' if mode == 'page'
                  else '<a href="#about-leader" data-goto="about-leader">종합 점수 화면</a>')
    return f'''  <header class="ait-vh pg-head">
    <{hx} class="ait-h2">ChatGPT, Claude, Gemini 요금제 비교</{hx}>
    <p class="ait-lede">세 회사 AI 요금제를 가격대별로 나란히 놓고, 이 사이트의 종합 점수와 엮어서 어떤 요금제가 누구한테 맞는지 정리했어요.</p>
    <p class="pg-sub">{kdate(P["checked"])}에 각 회사 공식 페이지에서 확인한 미국 달러 가격이에요. 나라마다 가격이 다를 수 있으니 결제 전에 공식 페이지를 꼭 다시 보세요.</p>
  </header>
  <section class="ait-block ait-career pr-summary">
    <h3 class="pg-h3">한눈에 보면</h3>
    <ul>{summary}</ul>
  </section>
  <section class="pr-group">
    <h2 class="pr-group-h">요금제 표</h2>
{chr(10).join(blocks)}
  </section>
  <section class="pr-group">
    <h2 class="pr-group-h">따져 보면</h2>
    <div class="pr-anas">
{chr(10).join(ana)}
    </div>
  </section>
  <section class="ait-block pr-picks-box">
    <h3 class="pg-h3">이런 사람에겐 이 요금제</h3>
    <p class="pg-sub">위 분석을 바탕으로 한 제 정리예요. 정답이 아니라 출발점으로 봐 주세요.</p>
    <div class="pr-picks">{picks}</div>
    <p class="pg-sub">모델 실력은 {score_link}에서 더 자세히 볼 수 있어요.</p>
  </section>
  <section class="ait-block ait-career">
    <h3 class="pg-h3">출처</h3>
    <ul class="pr-src">{srcs}</ul>
  </section>'''


def build_pricing():
    P = load_pricing()
    if not P:
        return []
    page('pricing/', f'ChatGPT, Claude, Gemini 요금제 비교 | {NAME}',
         'ChatGPT, Claude, Gemini의 무료·유료 AI 요금제를 가격대별로 비교하고, 모델 점수와 1년 비용, 학생 혜택까지 따져 상황별로 정리했어요.',
         pricing_body(P, 'page'), 'pricing', crumbs=[(NAME, ''), ('요금제 비교', 'pricing/')])
    return [('pricing/', P['checked'])]


# ---------------------------------------------------------------- 소개, 개인정보
def build_static():
    about = f'''  <header class="ait-vh pg-head">
    <h1 class="ait-h2">소개</h1>
    <p class="ait-lede">{e(NAME)}는 AI가 지금 어디까지 왔는지, 그게 진로에는 무슨 뜻인지 중고등학생 눈높이로 정리하는 사이트예요.</p>
  </header>
  <section class="ait-block ait-prose pg-prose">
    <h2 class="pg-h3">누가 만드나요?</h2>
    <p>AI 시대 진로를 고민하는 고등학생이 운영하는 인스타그램 채널 <a href="{e(INSTA)}" target="_blank" rel="noopener">졸업할 때쯤(@by.graduation)</a>이 만들어요. 소식 정리와 사이트 제작은 AI(Claude)와 같이 하고, 숫자는 원문으로 확인해서 올려요.</p>
    <h2 class="pg-h3">무엇을 보여 주나요?</h2>
    <ul>
      <li><b>AI 수준:</b> Epoch AI의 종합 점수(ECI)와 METR이 잰 "AI가 혼자 해내는 일의 길이"를 그래프로 보여 줘요.</li>
      <li><b>소식:</b> 새 AI 모델, 연구 결과, 일자리 통계 가운데 원문으로 확인한 것만 날짜별로 적어요.</li>
      <li><b>직업별 AI 활용도:</b> Anthropic이 발표한 자료로, 직업마다 AI가 실제로 얼마나 쓰이는지 보여 줘요.</li>
    </ul>
    <h2 class="pg-h3">이렇게 정리해요</h2>
    <ul>
      <li>모든 숫자에는 기관 이름과 발표일을 붙여요. 원문으로 확인하지 못한 숫자는 쓰지 않아요.</li>
      <li>확인된 사실과 해석을 나눠 적고, 추측에는 <span class="ait-pen">추측</span>이라고 표시해요.</li>
      <li>"AI가 일자리를 다 없앤다" 같은 겁주는 말 대신, 자료가 실제로 말하는 만큼만 적어요.</li>
    </ul>
    <h2 class="pg-h3">틀린 곳을 찾았다면</h2>
    <p>인스타그램 <a href="{e(INSTA)}" target="_blank" rel="noopener">@by.graduation</a>으로 DM을 보내 주세요. 확인하고 고친 다음 고친 날짜를 적어 둘게요.</p>
  </section>'''
    page('about/', f'소개 | {NAME}',
         f'{NAME}는 AI가 어디까지 왔는지, 진로에는 무슨 뜻인지 중고등학생 눈높이로 정리하는 사이트예요. 만드는 사람과 정리 원칙을 소개해요.',
         about, 'about', crumbs=[(NAME, ''), ('소개', 'about/')])

    if ADS:
        ads = f'''<p>이 사이트에는 Google 애드센스 광고가 실려요.</p>
    <ul>
      <li>Google을 비롯한 제3자 광고 업체는 쿠키를 써서, 방문자가 이 사이트나 다른 사이트에 들렀던 기록을 바탕으로 광고를 보여 줘요.</li>
      <li>Google은 광고 쿠키로 방문자가 이 사이트와 인터넷의 다른 사이트에 들렀던 기록을 바탕으로 Google과 파트너사의 광고를 보여 줄 수 있어요.</li>
      <li>맞춤 광고를 원하지 않으면 <a href="https://www.google.com/settings/ads" target="_blank" rel="noopener">Google 광고 설정</a>에서 끌 수 있어요. 다른 광고 업체의 맞춤 광고 쿠키는 <a href="https://www.aboutads.info/choices/" target="_blank" rel="noopener">aboutads.info</a>에서 끌 수 있어요.</li>
      <li>Google이 광고에 정보를 쓰는 방법은 <a href="https://policies.google.com/technologies/ads" target="_blank" rel="noopener">Google 광고 정책 안내</a>에서 볼 수 있어요.</li>
    </ul>'''
    else:
        ads = '<p>지금은 광고를 싣지 않아요. 광고를 싣게 되면 광고 업체와 쿠키 사용, 끄는 방법을 이 페이지에 먼저 적어 둘게요.</p>'
    privacy = f'''  <header class="ait-vh pg-head">
    <h1 class="ait-h2">개인정보 처리방침</h1>
    <p class="ait-lede">{e(NAME)}가 방문자 정보를 어떻게 다루는지 적어 둔 페이지예요. 시행일: {kdate(CFG["pages_updated"])}</p>
  </header>
  <section class="ait-block ait-prose pg-prose">
    <h2 class="pg-h3">직접 모으는 정보</h2>
    <p>이 사이트는 회원가입, 댓글, 문의 양식이 없어서 이름, 연락처 같은 개인정보를 직접 모으지 않아요. 방문 기록을 따로 분석하는 도구도 쓰지 않아요.</p>
    <h2 class="pg-h3">사이트를 열 때 다른 서비스로 가는 정보</h2>
    <p>페이지를 열면 브라우저가 아래 서비스에서 파일을 받아 와요. 이때 각 서비스는 방문자의 IP 주소와 브라우저 정보를 받을 수 있고, 각자의 방침에 따라 다뤄요.</p>
    <ul>
      <li><b>GitHub Pages</b>(사이트를 올려 둔 곳): GitHub은 보안을 위해 방문자의 IP 주소를 기록하고 보관한다고 밝히고 있어요. <a href="https://docs.github.com/en/pages/getting-started-with-github-pages/about-github-pages#data-collection" target="_blank" rel="noopener">GitHub 안내</a></li>
      <li><b>jsDelivr, Google Fonts</b>: 글꼴 파일</li>
      <li><b>cdnjs(Cloudflare)</b>: 그래프를 그리는 프로그램(d3)</li>
    </ul>
    <h2 class="pg-h3">광고</h2>
    {ads}
    <h2 class="pg-h3">문의</h2>
    <p>개인정보에 대해 궁금한 점은 인스타그램 <a href="{e(INSTA)}" target="_blank" rel="noopener">@by.graduation</a> DM으로 보내 주세요.</p>
    <p class="pg-sub">이 방침이 바뀌면 이 페이지에 바뀐 날짜와 내용을 적어요.</p>
  </section>'''
    page('privacy/', f'개인정보 처리방침 | {NAME}', f'{NAME}의 개인정보 처리방침이에요. 모으는 정보, 외부 서비스, 광고 쿠키를 적어 뒀어요.',
         privacy, '', crumbs=[(NAME, ''), ('개인정보 처리방침', 'privacy/')])

    nf = f'''  <header class="ait-vh pg-head">
    <h1 class="ait-h2">찾는 페이지가 없어요</h1>
    <p class="ait-lede">주소가 바뀌었거나 지워진 페이지예요. 아래에서 다시 찾아보세요.</p>
  </header>
  <div class="ait-actions">
    <a class="ait-btn" href="{href("")}">트래커 보기</a>
    <a class="ait-btn is-quiet" href="{href("news/")}">AI 소식 모음</a>
    <a class="ait-btn is-quiet" href="{href("jobs/")}">직업별 AI 활용도</a>
  </div>'''
    out = page('404.html', f'찾는 페이지가 없어요 | {NAME}', '찾는 페이지가 없어요.', nf)
    # 404는 검색에 넣지 않는다
    t = out.read_text(encoding='utf-8').replace('<meta charset="utf-8">', '<meta charset="utf-8">\n<meta name="robots" content="noindex">', 1)
    out.write_text(t, encoding='utf-8')
    return [('about/', CFG['pages_updated']), ('privacy/', CFG['pages_updated'])]


# ---------------------------------------------------------------- 트래커 홈
def build_home(data, items, jobs):
    src = (BUILD / 'src' / 'index.html').read_text(encoding='utf-8')
    # 1) 스타일을 꺼내 하위 페이지와 같이 쓴다
    m = re.search(r'<style>(.*?)</style>', src, re.S)
    (ROOT / 'assets').mkdir(exist_ok=True)
    (ROOT / 'assets' / 'tracker.css').write_text(m.group(1).strip() + '\n', encoding='utf-8')
    # 2) head: Claude 전용 태그를 빼고 검색용 태그를 넣는다
    src = re.sub(r'\s*<meta name="claude:search"[^>]*>', '', src)
    src = re.sub(r'\s*<link rel="artifact-thumbnail"[^>]*>', '', src)
    title = f'{NAME} | 중고등학생을 위한 AI 진로 데이터'
    desc = ('AI가 지금 어디까지 왔는지 Epoch AI와 METR 자료로 매일 확인해 정리해요. 희망 직업마다 AI가 실제로 얼마나 쓰이는지도 '
            '찾아볼 수 있어요. 중고등학생을 위한 AI 진로 트래커예요.')
    fetched = (data.get('meta') or [{}])[0].get('fetched') or CFG['pages_updated']
    ld = [{'@context': 'https://schema.org', '@type': 'WebSite', 'name': NAME, 'url': url(''), 'inLanguage': 'ko',
           'description': desc, 'publisher': PUBLISHER},
          {'@context': 'https://schema.org', '@type': 'WebPage', 'name': title, 'url': url(''), 'inLanguage': 'ko',
           'dateModified': fetched, 'description': desc}]
    head = head_common(title, desc, '', 'website', ld, f'\n<link rel="stylesheet" href="{href("assets/page.css")}?v={ASSET_V}">')
    src = re.sub(r'<title>.*?</title>', lambda _: head, src, count=1, flags=re.S)
    # 3) 소식, 직업 화면에서 따로 열리는 페이지로 가는 길
    web = {'base': BASE,
           'news': {r['title']: href(f'news/{r["id"]}/') for r in items},
           'jobs': {j['ko']: href(f'jobs/{j["slug"]}/') for j in jobs}}
    inject = '<script>window.AIT_WEB = ' + json.dumps(web, ensure_ascii=False).replace('</', '<\\/') + ';</script>\n'
    src = src.replace('<script src="app.js"></script>', inject + f'<script src="app.js?v={ASSET_V}"></script>', 1)
    src = src.replace('<script src="data.js"></script>', f'<script src="data.js?v={ASSET_V}"></script>', 1)
    src = re.sub(r'\s*<p class="ait-art-only">.*?</p>', '', src, count=1, flags=re.S)  # 아티팩트 전용 줄은 웹사이트에서 뺀다
    P = load_pricing()
    pview = pricing_body(P, 'view') if P else ''
    src = src.replace('<!-- PRICING -->', pview, 1)
    # 아티팩트에서 웹사이트로 가는 절대 주소는 웹사이트에서는 같은 창 상대 주소로 바꾼다
    src = re.sub(r'href="https://bygraduation\.github\.io/([^"]*)" target="_blank" rel="noopener"', lambda m: f'href="{href(m.group(1))}"', src)
    # 4) 바닥글에 사이트 메뉴
    src = src.replace('  </footer>', '    ' + FOOTER_LINKS() + '\n  </footer>', 1)
    (ROOT / 'index.html').write_text(src, encoding='utf-8')
    # 아티팩트용 index.html: data.js 주소에 내용 해시를 붙여, 새 소식이 올라가면 바로 보이게 한다.
    art = (BUILD / 'src' / 'index.html').read_text(encoding='utf-8').replace('<!-- PRICING -->', pview, 1)
    art = re.sub(r'<script src="data\.js(\?v=[0-9a-f]+)?"></script>', f'<script src="data.js?v={DATA_V}"></script>', art, count=1)
    (BUILD / 'artifact').mkdir(exist_ok=True)
    (BUILD / 'artifact' / 'index.html').write_text(art, encoding='utf-8')
    return [('', fetched)]


def build_meta(paths):
    sm = ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">']
    for p, d in paths:
        sm.append(f'  <url><loc>{e(url(p))}</loc><lastmod>{d}</lastmod></url>')
    sm.append('</urlset>')
    (ROOT / 'sitemap.xml').write_text('\n'.join(sm) + '\n', encoding='utf-8')
    (ROOT / 'robots.txt').write_text(f'User-agent: *\nAllow: /\nDisallow: {BASE}_build/\n\nSitemap: {url("sitemap.xml")}\n', encoding='utf-8')
    (ROOT / '.nojekyll').write_text('', encoding='utf-8')
    ads_txt = ROOT / 'ads.txt'
    if ADS:
        pub = ADS.replace('ca-', '')
        ads_txt.write_text(f'google.com, {pub}, DIRECT, f08c47fec0942fa0\n', encoding='utf-8')
    elif ads_txt.exists():
        ads_txt.unlink()


def main():
    data = load_data()
    items, news_paths = build_news(data)
    jobs, job_paths = build_jobs(data)
    static_paths = build_pricing() + build_static()
    home = build_home(data, items, jobs)
    build_meta(home + news_paths + job_paths + static_paths)
    print(f'완료: 소식 {len(items)}개, 직업 {len(jobs)}개, 주소 {SITE}{BASE}')


if __name__ == '__main__':
    main()
