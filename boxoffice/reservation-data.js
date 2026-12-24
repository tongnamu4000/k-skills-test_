// KOBIS 실시간 예매율. Open API에는 없는 항목이라 KOBIS 홈페이지의 조회 화면을 읽습니다.
const URL_ = 'https://www.kobis.or.kr/kobis/business/stat/boxs/findRealTicketList.do';

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = (s) =>
  s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (all, e) =>
    e[0] === '#'
      ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1)))
      : (ENTITIES[e] ?? all)
  );
const number = (s) => Number(s.replace(/[,%\s]/g, ''));

async function load() {
  const signal = AbortSignal.timeout(20000);
  // 조회 버튼을 누를 때처럼, 화면을 먼저 열어 받은 값으로 요청합니다.
  const first = await fetch(URL_, { signal });
  const cookie = first.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  const token = /id="searchForm"[\s\S]*?name="CSRFToken" value="([^"]+)"/.exec(await first.text())?.[1];
  if (!token) throw new Error('KOBIS 예매율 화면의 형식이 바뀌었습니다.');
  const res = await fetch(URL_, {
    method: 'POST',
    headers: { cookie },
    body: new URLSearchParams({ CSRFToken: token, dmlMode: 'search', loadEnd: '0' }),
    signal,
  });
  if (!res.ok) throw new Error(`KOBIS 예매율 응답 오류 (HTTP ${res.status})`);
  const body = /<tbody>([\s\S]*?)<\/tbody>/.exec(await res.text())?.[1] ?? '';
  const movies = [...body.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)]
    .map(([, row]) => [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((c) => c[1]))
    .filter((c) => c.length === 8)
    .slice(0, 10)
    .map(([rank, name, openDt, share, sales, totalSales, count, totalCount]) => ({
      rank: number(rank),
      code: /mstView\('movie','(\w+)'\)/.exec(name)?.[1] ?? '',
      title: decode(/title="([^"]*)"/.exec(name)?.[1] ?? name.replace(/<[^>]*>/g, '').trim()),
      openDt: openDt.trim(),
      share: number(share),
      sales: number(sales),
      totalSales: number(totalSales),
      count: number(count),
      totalCount: number(totalCount),
    }));
  if (!movies.length) throw new Error('KOBIS 예매율 자료를 읽지 못했습니다.');
  return { fetchedAt: new Date().toISOString(), movies };
}

// 5분 동안은 같은 자료를 씁니다.
let cache = null;
function getReservations() {
  if (cache && Date.now() < cache.expires) return cache.promise;
  const entry = { expires: Date.now() + 5 * 60e3 };
  entry.promise = load().catch((err) => {
    cache = null;
    throw err;
  });
  cache = entry;
  return entry.promise;
}

module.exports = { getReservations };
