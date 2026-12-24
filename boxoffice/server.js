// 최근 7일 국내 박스오피스 서버 (설치할 패키지 없음, Node 20.12 이상)
const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');

try {
  process.loadEnvFile(path.join(__dirname, '..', '.env'));
} catch {
  console.error('상위 폴더(movie-lab)에 .env 파일이 없습니다.');
  process.exit(1);
}
const { TMDB_API_KEY, KOBIS_API_KEY } = process.env;
if (!TMDB_API_KEY || !KOBIS_API_KEY) {
  console.error('.env에 TMDB_API_KEY와 KOBIS_API_KEY가 모두 있어야 합니다.');
  process.exit(1);
}

const { findNews } = require('./news');
const { getReservations } = require('./reservation-data');
const { findMovie } = require('./movie-data');

const PORT = Number(process.env.BOXOFFICE_PORT) || 3001;

async function getJson(url, label) {
  // KOBIS는 가끔 요청을 거절하므로 세 번까지 시도합니다.
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
      if (!res.ok) throw new Error(`${label} 응답 오류 (HTTP ${res.status})`);
      const data = await res.json();
      if (data.faultInfo) throw new Error(`${label} 오류: ${data.faultInfo.message}`);
      return data;
    } catch (err) {
      if (attempt === 3) throw err;
      await new Promise((done) => setTimeout(done, attempt * 700));
    }
  }
}

// 어제부터 거꾸로 7일 (한국 시간 기준), 오래된 날짜부터
function lastSevenDays() {
  const koreaNow = Date.now() + 9 * 3600e3;
  return [7, 6, 5, 4, 3, 2, 1].map((n) => new Date(koreaNow - n * 86400e3).toISOString().slice(0, 10));
}

const norm = (s) => String(s).normalize('NFC').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();

// 제목과 개봉연도가 모두 같은 영화의 포스터만 사용합니다.
const posters = new Map();
async function findPoster(title, openDt) {
  const year = /^\d{4}/.exec(openDt)?.[0];
  if (!year) return null;
  const key = `${norm(title)}|${year}`;
  if (posters.has(key)) return posters.get(key);
  const params = new URLSearchParams({ query: title, language: 'ko-KR', api_key: TMDB_API_KEY });
  try {
    const data = await getJson(`https://api.themoviedb.org/3/search/movie?${params}`, 'TMDB');
    const match = data.results.find(
      (m) =>
        m.poster_path &&
        m.release_date?.startsWith(year) &&
        [m.title, m.original_title].some((t) => norm(t) === norm(title))
    );
    const found = match ? { poster: `https://image.tmdb.org/t/p/w500${match.poster_path}`, tmdbId: match.id } : null;
    posters.set(key, found);
    return found;
  } catch (err) {
    console.warn(`포스터를 찾지 못했습니다 (${title}):`, err.message);
    return null; // 실패는 저장하지 않고 다음에 다시 찾습니다.
  }
}

const dayCache = new Map();
async function loadDay(date) {
  if (dayCache.has(date)) return dayCache.get(date);
  const params = new URLSearchParams({ key: KOBIS_API_KEY, targetDt: date.replaceAll('-', '') });
  const data = await getJson(
    `https://www.kobis.or.kr/kobisopenapi/webservice/rest/boxoffice/searchDailyBoxOfficeList.json?${params}`,
    'KOBIS'
  );
  const movies = data.boxOfficeResult.dailyBoxOfficeList.map((m) => ({
    rank: Number(m.rank),
    code: m.movieCd,
    title: m.movieNm,
    openDt: m.openDt.trim(),
    audience: Number(m.audiCnt),
    totalAudience: Number(m.audiAcc),
    sales: Number(m.salesAmt),
  }));
  // 아직 집계 전이면 저장하지 않습니다.
  if (movies.length) dayCache.set(date, movies);
  return movies;
}

async function loadWeek() {
  const days = [];
  for (const date of lastSevenDays()) {
    try {
      const movies = await loadDay(date);
      const withPosters = await Promise.all(
        movies.map(async (m) => ({ ...m, ...(await findPoster(m.title, m.openDt)) }))
      );
      days.push({ date, movies: withPosters });
    } catch (err) {
      console.warn(`${date} 박스오피스를 불러오지 못했습니다:`, err.message);
      days.push({ date, movies: [], failed: true });
    }
  }
  if (days.every((d) => d.failed)) throw new Error('KOBIS에서 데이터를 받지 못했습니다.');
  return { days };
}

// 공식 YouTube 예고편: 한국어를 먼저 찾고, 없으면 영어. 언어마다 예고편, 티저 순서입니다.
async function findTrailer(tmdbId) {
  for (const language of ['ko-KR', 'en-US']) {
    const params = new URLSearchParams({ language, api_key: TMDB_API_KEY });
    const data = await getJson(`https://api.themoviedb.org/3/movie/${tmdbId}/videos?${params}`, 'TMDB');
    const official = data.results.filter((v) => v.site === 'YouTube' && v.official && /^[\w-]{11}$/.test(v.key));
    for (const type of ['Trailer', 'Teaser']) {
      const [video] = official
        .filter((v) => v.type === type)
        .sort((a, b) => b.published_at.localeCompare(a.published_at));
      if (video) return { key: video.key, name: video.name, type, language: language.slice(0, 2) };
    }
  }
  return null;
}

// 한국(KR)의 OTT 제공 정보. TMDB가 JustWatch에서 받아 오는 자료입니다.
async function findProviders(tmdbId) {
  const params = new URLSearchParams({ api_key: TMDB_API_KEY });
  const data = await getJson(`https://api.themoviedb.org/3/movie/${tmdbId}/watch/providers?${params}`, 'TMDB');
  const kr = data.results?.KR ?? {};
  const pick = (list = []) =>
    [...list]
      .sort((a, b) => a.display_priority - b.display_priority)
      .map((p) => ({ name: p.provider_name, logo: p.logo_path ? `https://image.tmdb.org/t/p/w92${p.logo_path}` : null }));
  return {
    subscription: pick(kr.flatrate),
    rent: pick(kr.rent),
    buy: pick(kr.buy),
    link: kr.link || `https://www.themoviedb.org/movie/${tmdbId}/watch?locale=KR`,
  };
}

let pending = null;
const getWeek = () => (pending ??= loadWeek().finally(() => (pending = null)));

const ASSETS = { '/banner.js': 'text/javascript', '/boxoffice.js': 'text/javascript', '/boxoffice.css': 'text/css', '/reservation.js': 'text/javascript', '/theme.css': 'text/css', '/theme.js': 'text/javascript', '/movie.html': 'text/html' };
// ECharts는 설치한 패키지의 파일을 그대로 보냅니다(npm install).
const VENDOR = {
  '/echarts.min.js': 'echarts/dist/echarts.min.js',
  '/echarts-gl.min.js': 'echarts-gl/dist/echarts-gl.min.js',
};

function send(res, status, type, body) {
  res.writeHead(status, { 'Content-Type': `${type}; charset=utf-8`, 'X-Content-Type-Options': 'nosniff' });
  res.end(body);
}

// 김윤석 사이트 서버(../server.js)도 이 함수를 함께 씁니다.
async function handle(req, res) {
  const route = req.url.split('?')[0];
  try {
    if (route === '/' || route === '/index.html') {
      send(res, 200, 'text/html', await fs.readFile(path.join(__dirname, 'index.html')));
    } else if (Object.hasOwn(ASSETS, route)) {
      send(res, 200, ASSETS[route], await fs.readFile(path.join(__dirname, route.slice(1))));
    } else if (Object.hasOwn(VENDOR, route)) {
      send(res, 200, 'text/javascript', await fs.readFile(path.join(__dirname, '..', 'node_modules', VENDOR[route])));
    } else if (/^\/api\/movie\/\w{8}$/.test(route)) {
      const movie = await findMovie(route.split('/').pop());
      if (!movie) return send(res, 404, 'text/plain', '찾을 수 없습니다.');
      send(res, 200, 'application/json', JSON.stringify(movie));
    } else if (route === '/api/reservation') {
      send(res, 200, 'application/json', JSON.stringify(await getReservations()));
    } else if (route === '/api/week') {
      send(res, 200, 'application/json', JSON.stringify(await getWeek()));
    } else if (/^\/api\/trailer\/\d+$/.test(route)) {
      const video = await findTrailer(route.split('/').pop());
      send(res, 200, 'application/json', JSON.stringify({ video }));
    } else if (/^\/api\/providers\/\d+$/.test(route)) {
      send(res, 200, 'application/json', JSON.stringify(await findProviders(route.split('/').pop())));
    } else if (route === '/api/news') {
      const title = new URL(req.url, 'http://localhost').searchParams.get('title')?.trim() ?? '';
      if (!title || title.length > 100) return send(res, 400, 'text/plain', '영화 제목이 필요합니다.');
      send(res, 200, 'application/json', JSON.stringify({ items: await findNews(title) }));
    } else {
      send(res, 404, 'text/plain', '찾을 수 없습니다.');
    }
  } catch (err) {
    console.error(err.message);
    send(res, 502, 'application/json', JSON.stringify({ error: '박스오피스를 불러오지 못했습니다.' }));
  }
}

module.exports = { handle };

if (require.main === module) {
  http.createServer(handle).listen(PORT, '127.0.0.1', () => console.log(`열기: http://localhost:${PORT}`));
}
