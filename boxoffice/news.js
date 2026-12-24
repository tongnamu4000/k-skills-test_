// 선택한 영화의 최신 뉴스 3개 (naver-news-search 스킬의 k-skill-proxy 사용, API 키 불필요)
const PROXY = process.env.KSKILL_PROXY_BASE_URL || 'https://k-skill-proxy.nomadamas.org';

// 네이버 뉴스 API는 언론사 이름을 주지 않아 원문 주소의 도메인으로 판별합니다.
const PRESS = {
  'yna.co.kr': '연합뉴스', 'newsis.com': '뉴시스', 'news1.kr': '뉴스1', 'chosun.com': '조선일보',
  'joongang.co.kr': '중앙일보', 'donga.com': '동아일보', 'sports.donga.com': '스포츠동아', 'hani.co.kr': '한겨레',
  'khan.co.kr': '경향신문', 'sports.khan.co.kr': '스포츠경향', 'hankookilbo.com': '한국일보', 'kmib.co.kr': '국민일보',
  'seoul.co.kr': '서울신문', 'segye.com': '세계일보', 'munhwa.com': '문화일보', 'mk.co.kr': '매일경제',
  'hankyung.com': '한국경제', 'mt.co.kr': '머니투데이', 'edaily.co.kr': '이데일리', 'sedaily.com': '서울경제',
  'heraldcorp.com': '헤럴드경제', 'asiae.co.kr': '아시아경제', 'fnnews.com': '파이낸셜뉴스', 'kukinews.com': '쿠키뉴스',
  'nocutnews.co.kr': '노컷뉴스', 'ytn.co.kr': 'YTN', 'kbs.co.kr': 'KBS', 'imbc.com': 'MBC', 'sbs.co.kr': 'SBS',
  'jtbc.co.kr': 'JTBC', 'osen.co.kr': 'OSEN', 'xportsnews.com': '엑스포츠뉴스', 'starnewskorea.com': '스타뉴스',
  'tenasia.co.kr': '텐아시아', 'sportsseoul.com': '스포츠서울', 'sportschosun.com': '스포츠조선',
  'topstarnews.net': '톱스타뉴스', 'bntnews.co.kr': 'bnt뉴스', 'cine21.com': '씨네21', 'maxmovie.com': '맥스무비',
};

function pressName(url) {
  const host = new URL(url).hostname.replace(/^(www|m|news)\./, '');
  // 긴 도메인부터 맞춰 봅니다(sports.donga.com이 donga.com보다 먼저).
  const domain = Object.keys(PRESS)
    .sort((a, b) => b.length - a.length)
    .find((d) => host === d || host.endsWith(`.${d}`));
  return PRESS[domain] ?? host;
}

const norm = (s) => String(s).normalize('NFC').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();
const OPEN = `['"‘“〈《「『<\\[]`;
const CLOSE = `['"’”〉》」』>\\]]`;

// 전체 제목과, 기사에서 흔히 줄여 쓰는 앞부분(3자 이상)
function aliases(title) {
  const short = title.replace(/^극장판\s*/, '').split(':')[0].trim();
  return [...new Set([title, ...(norm(short).length >= 3 ? [short] : [])])];
}

// 2: 기사 제목이 이 영화를 다룸, 1: 요약에서 작품명으로 언급, 0: 관련 없음
function relevance(item, names) {
  const text = `${item.title} ${item.description}`;
  if (!/영화|관객|개봉|박스오피스|극장|감독|주연|예고편/.test(text)) return 0;
  const quoted = (s, name) => {
    const body = [...norm(name)].join('[^\\p{L}\\p{N}]*');
    return new RegExp(`${OPEN}\\s*${body}[^\\p{L}\\p{N}]*${CLOSE}`, 'iu').test(s);
  };
  if (names.some((n) => quoted(item.title, n) || (norm(n).length >= 4 && norm(item.title).includes(norm(n))))) return 2;
  return names.some((n) => quoted(item.description, n)) ? 1 : 0;
}

async function search(q, sort) {
  const params = new URLSearchParams({ q, display: '100', sort });
  // 스킬 지침에 따라 실패해도 다시 시도하지 않습니다.
  const res = await fetch(`${PROXY}/v1/naver-news/search?${params}`, { signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`뉴스 검색 응답 오류 (HTTP ${res.status})`);
  return (await res.json()).items ?? [];
}

const cache = new Map();
async function findNews(title) {
  const hit = cache.get(title);
  if (hit && Date.now() < hit.expires) return hit.items;

  const names = aliases(title);
  const query = `영화 ${names.at(-1)}`;
  const found = new Map();
  const collect = (items) => {
    for (const item of items) {
      const url = item.original_link || item.link;
      const score = relevance(item, names);
      if (score && /^https?:\/\//.test(url) && !found.has(norm(item.title))) {
        found.set(norm(item.title), { ...item, url, score, time: Date.parse(item.pub_date_iso) || 0 });
      }
    }
  };
  collect(await search(query, 'date'));
  if (found.size < 3) collect(await search(query, 'sim'));

  const items = [...found.values()]
    .sort((a, b) => b.score - a.score || b.time - a.time)
    .slice(0, 3)
    .sort((a, b) => b.time - a.time)
    .map((i) => ({
      title: i.title,
      description: i.description.length > 110 ? `${i.description.slice(0, 110)}…` : i.description,
      press: pressName(i.url),
      date: i.pub_date_iso,
      url: i.url,
      mention: i.score === 1, // 제목이 아니라 요약에서만 언급
    }));
  cache.set(title, { items, expires: Date.now() + 10 * 60e3 });
  return items;
}

module.exports = { findNews };
