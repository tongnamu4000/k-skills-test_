// 김윤석 주연작 추천 사이트 서버 (설치할 패키지 없음, Node 20.12 이상)
const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');

try {
  process.loadEnvFile(path.join(__dirname, '.env'));
} catch {
  console.error('.env 파일이 없습니다. server.js와 같은 폴더에 만들어 주세요.');
  process.exit(1);
}
const { TMDB_API_KEY, KOBIS_API_KEY } = process.env;
if (!TMDB_API_KEY || !KOBIS_API_KEY) {
  console.error('.env에 TMDB_API_KEY와 KOBIS_API_KEY가 모두 있어야 합니다.');
  process.exit(1);
}

const boxoffice = require('./boxoffice/server');

const PORT = Number(process.env.PORT) || 3000;
const ACTOR = '김윤석';
const TMDB = 'https://api.themoviedb.org/3';
const KOBIS = 'https://www.kobis.or.kr/kobisopenapi/webservice/rest';

// 주연 기준: TMDB 출연 순서가 첫 번째나 두 번째인 장편.
// 순서만으로 판단하기 어려운 작품은 아래에서 직접 지정합니다.
const ALSO_LEAD = new Set([544627, 571632]); // 암수살인, 미성년(감독 겸 주연)
const NOT_LEAD = new Set([55906]); // 천하장사 마돈나(조연)

async function getJson(url, label) {
  const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
  // 오류 메시지에 URL을 넣지 않습니다(키가 들어 있음).
  if (!res.ok) throw new Error(`${label} 응답 오류 (HTTP ${res.status})`);
  const data = await res.json();
  if (data.faultInfo) throw new Error(`${label} 오류: ${data.faultInfo.message}`);
  return data;
}

const tmdb = (p, params = {}) =>
  getJson(`${TMDB}${p}?${new URLSearchParams({ language: 'ko-KR', ...params, api_key: TMDB_API_KEY })}`, 'TMDB');
// KOBIS는 동시 요청을 거절할 수 있어 순서대로 부르고, 실패하면 다시 시도합니다.
async function kobis(p, params) {
  const url = `${KOBIS}${p}?${new URLSearchParams({ ...params, key: KOBIS_API_KEY })}`;
  for (let attempt = 1; ; attempt++) {
    try {
      return await getJson(url, 'KOBIS');
    } catch (err) {
      if (attempt === 3) throw err;
      await new Promise((done) => setTimeout(done, attempt * 700));
    }
  }
}

// 동시에 너무 많이 호출하지 않도록 나눠서 실행
async function inBatches(items, size, fn) {
  const out = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(...(await Promise.all(items.slice(i, i + size).map(fn))));
  }
  return out;
}

const norm = (s) => s.replace(/\(.*?\)/g, '').replace(/[^0-9a-z가-힣]/gi, '').toLowerCase();

async function loadTmdbFilms() {
  const people = await tmdb('/search/person', { query: ACTOR });
  const actor = people.results.find((p) => p.known_for_department === 'Acting');
  if (!actor) throw new Error('TMDB에서 배우를 찾지 못했습니다.');

  const credits = await tmdb(`/person/${actor.id}/movie_credits`);
  const leads = credits.cast.filter(
    (m) => m.release_date && !NOT_LEAD.has(m.id) && (m.order <= 1 || ALSO_LEAD.has(m.id))
  );

  return inBatches(leads, 8, async (m) => {
    const d = await tmdb(`/movie/${m.id}`, {
      append_to_response: 'videos,images,release_dates,credits',
      include_image_language: 'ko,null',
      include_video_language: 'ko,en,null',
    });
    const trailer = d.videos.results.find((v) => v.site === 'YouTube' && v.type === 'Trailer');
    const krRelease = d.release_dates.results.find((r) => r.iso_3166_1 === 'KR');
    return {
      id: d.id,
      title: d.title,
      date: m.release_date,
      rating: d.vote_average,
      votes: d.vote_count,
      poster: d.poster_path ? `https://image.tmdb.org/t/p/w500${d.poster_path}` : null,
      backdrop: d.backdrop_path ? `https://image.tmdb.org/t/p/w1280${d.backdrop_path}` : null,
      stills: d.images.backdrops.slice(0, 4).map((i) => `https://image.tmdb.org/t/p/w500${i.file_path}`),
      overview: d.overview,
      tagline: d.tagline,
      genres: d.genres.map((g) => g.name),
      runtime: d.runtime,
      role: m.character,
      directors: d.credits.crew.filter((c) => c.job === 'Director').map((c) => c.name),
      cast: d.credits.cast.slice(0, 8).map((c) => ({ name: c.name, role: c.character })),
      trailer: trailer ? `https://www.youtube.com/watch?v=${encodeURIComponent(trailer.key)}` : null,
      grade: krRelease?.release_dates.find((r) => r.certification)?.certification || '',
    };
  });
}

async function loadKobisFilmography() {
  const list = await kobis('/people/searchPeopleList.json', { peopleNm: ACTOR });
  // 동명이인 구분: 배우이면서 대표작에 '추격자'가 있는 사람
  const actor = list.peopleListResult.peopleList.find(
    (p) => p.repRoleNm === '배우' && p.filmoNames.split('|').includes('추격자')
  );
  if (!actor) throw new Error('KOBIS에서 배우를 찾지 못했습니다.');
  const info = await kobis('/people/searchPeopleInfo.json', { peopleCd: actor.peopleCd });
  return new Map(info.peopleInfoResult.peopleInfo.filmos.map((f) => [norm(f.movieNm), f.movieCd]));
}

function yesterdayInKorea() {
  const d = new Date(Date.now() + 9 * 3600e3 - 86400e3);
  return d.toISOString().slice(0, 10).replaceAll('-', '');
}

async function addKobis(films) {
  const codes = await loadKobisFilmography();
  await inBatches(films, 1, async (film) => {
    const movieCd = codes.get(norm(film.title));
    if (!movieCd) return;
    const r = await kobis('/movie/searchMovieInfo.json', { movieCd });
    const info = r.movieInfoResult.movieInfo;
    film.movieCd = movieCd;
    film.runtime = Number(info.showTm) || film.runtime;
    film.grade = info.audits[0]?.watchGradeNm || film.grade;
    // TMDB에는 영어로만 등록된 이름이 있어 KOBIS의 한글 이름을 우선합니다.
    if (info.directors.length) film.directors = info.directors.map((d) => d.peopleNm);
    if (info.actors.length) {
      film.cast = info.actors.slice(0, 8).map((a) => ({ name: a.peopleNm, role: a.cast }));
    }
    film.distributor = info.companys.find((c) => c.companyPartNm.includes('배급'))?.companyNm || '';
  });
}

async function loadBoxOffice(films) {
  const date = yesterdayInKorea();
  const r = await kobis('/boxoffice/searchDailyBoxOfficeList.json', { targetDt: date });
  const mine = new Set(films.map((f) => f.movieCd).filter(Boolean));
  return {
    date,
    entries: r.boxOfficeResult.dailyBoxOfficeList
      .filter((b) => mine.has(b.movieCd))
      .map((b) => ({ movieCd: b.movieCd, rank: Number(b.rank), audience: Number(b.audiCnt), total: Number(b.audiAcc) })),
  };
}

async function loadAll() {
  const films = await loadTmdbFilms();
  let boxOffice = null;
  let complete = true;
  // KOBIS가 실패해도 TMDB 정보만으로 화면은 보여줍니다.
  try {
    await addKobis(films);
    boxOffice = await loadBoxOffice(films);
  } catch (err) {
    console.warn('KOBIS 정보를 불러오지 못했습니다:', err.message);
    complete = false;
  }
  return { actor: ACTOR, films, boxOffice, complete };
}

let cache = null;
function getFilms() {
  if (cache && Date.now() < cache.expires) return cache.promise;
  const entry = { expires: Date.now() + 3600e3 };
  entry.promise = loadAll().then(
    (data) => {
      if (!data.complete) entry.expires = Date.now() + 60e3;
      return data;
    },
    (err) => {
      cache = null;
      throw err;
    }
  );
  cache = entry;
  return entry.promise;
}

function send(res, status, type, body) {
  res.writeHead(status, { 'Content-Type': `${type}; charset=utf-8`, 'X-Content-Type-Options': 'nosniff' });
  res.end(body);
}

// index.html 외의 파일(.env 등)은 제공하지 않습니다.
http
  .createServer(async (req, res) => {
    const route = req.url.split('?')[0];
    try {
      if (route === '/' || route === '/index.html') {
        send(res, 200, 'text/html', await fs.readFile(path.join(__dirname, 'index.html')));
      } else if (route === '/api/films') {
        send(res, 200, 'application/json', JSON.stringify(await getFilms()));
      } else {
        // 아래쪽 박스오피스 영역의 요청(목록에 없으면 404)
        await boxoffice.handle(req, res);
      }
    } catch (err) {
      console.error(err.message);
      send(res, 502, 'application/json', JSON.stringify({ error: '영화 정보를 불러오지 못했습니다.' }));
    }
  })
  .listen(PORT, '127.0.0.1', () => console.log(`열기: http://localhost:${PORT}`));
