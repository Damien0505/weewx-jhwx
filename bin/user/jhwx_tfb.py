"""Total Fire Ban and official fire danger rating for the jhwx skin.

Reads a CFA (Victoria) fire district RSS feed, e.g.
https://www.cfa.vic.gov.au/cfa/rssfeed/central-firedistrict_rss.xml, and keeps
today's and tomorrow's entries as data/tfb.json: whether a Total Fire Ban is
in force and the district's AFDRS rating.  The feed has no CORS header, so
the browser can't read it itself.  It is fetched at most every REFRESH_S; if
a fetch fails the previous file is kept and the error noted in it.
"""

import datetime
import html
import json
import logging
import re
import time
import urllib.request
import xml.etree.ElementTree as ET

log = logging.getLogger(__name__)

REFRESH_S = 30 * 60
RETRY_S = 15 * 60
TIMEOUT_S = 20
RATINGS = ('NO RATING', 'MODERATE', 'HIGH', 'EXTREME', 'CATASTROPHIC')
_RATING = re.compile(r'^\s*([A-Za-z][A-Za-z \-]*?)\s*:\s*(%s)\s*$' % '|'.join(RATINGS))


def _text(desc):
    """Paragraphs of the item's HTML description as plain text."""
    desc = re.sub(r'(?i)<\s*(br|/p)\b[^>]*>', '\n', desc or '')
    desc = html.unescape(re.sub(r'<[^>]+>', '', desc))
    return [re.sub(r'\s+', ' ', p).strip() for p in desc.split('\n') if p.strip()]


def parse(xml_bytes):
    """(days, link): [{date: 'YYYY-MM-DD', tfb: bool|None, district, rating,
    text}] and the agency's page for the district (the channel link), if any."""
    root = ET.fromstring(xml_bytes)
    link = (root.findtext('channel/link') or '').strip()
    if not re.match(r'https?://', link):
        link = None
    days = []
    for item in root.iter('item'):
        title = (item.findtext('title') or '').strip()
        try:
            date = datetime.datetime.strptime(title, '%A, %d %B %Y').date().isoformat()
        except ValueError:
            continue
        paras = _text(item.findtext('description'))
        tfb, text, district, rating = None, '', None, None
        for p in paras:
            low = p.lower()
            if 'total fire ban' in low and not text:
                text = p
                if 'not currently a day of total fire ban' in low:
                    tfb = False
                elif 'declared a day of total fire ban' in low:
                    tfb = True
            m = _RATING.match(p)
            if m and rating is None:
                district, rating = m.group(1), m.group(2).title()
        days.append({'date': date, 'tfb': tfb, 'district': district, 'rating': rating, 'text': text[:600]})
    if not days:
        raise ValueError('no dated items in the feed')
    return days, link


def fetch(url, user_agent):
    req = urllib.request.Request(url, headers={'User-Agent': user_agent})
    with urllib.request.urlopen(req, timeout=TIMEOUT_S) as r:
        return parse(r.read())


def tfb_json(path, url, user_agent, now=None):
    """JSON text for data/tfb.json.  `path` is that file in HTML_ROOT, read
    back as the cache (refetched at once if the feed URL has changed)."""
    now = int(now or time.time())
    if not url:
        return json.dumps({'disabled': True})
    old = None
    try:
        with open(path, encoding='utf-8') as f:
            old = json.load(f)
    except (OSError, ValueError):
        pass
    if old and old.get('url') == url:
        fresh = old.get('days') and now - old.get('fetched', 0) < REFRESH_S
        if fresh or now < old.get('retry_after', 0):
            return json.dumps(old, separators=(',', ':'))
    else:
        old = None
    try:
        days, link = fetch(url, user_agent)
        out = {'url': url, 'source': 'CFA', 'link': link, 'days': days, 'fetched': now, 'error': None}
    except Exception as e:     # network, HTTP error, bad XML: keep the old entries
        log.error('jhwx: Total Fire Ban feed fetch failed: %s', e)
        out = dict(old or {'url': url, 'source': 'CFA', 'days': []}, error=str(e)[:200],
                   retry_after=now + RETRY_S)
    return json.dumps(out, separators=(',', ':'))
