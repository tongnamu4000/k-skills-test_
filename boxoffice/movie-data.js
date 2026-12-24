// 예매 순위 영화 한 편의 상세 정보: KOBIS(영화 코드) + TMDB(제목과 연도가 맞는 것)
const { TMDB_API_KEY, KOBIS_API_KEY } = process.env;
const norm = (s) => String(s ?? '').normalize('NFC').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();

async function getJson(url, label) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
      if (!res.ok) throw new Error(`${label} 응답 오류 (HTTP ${res.status})`);
      const data = await res.json();
      if (data.faultInfo) throw new Error(`${label} 오류`);
      return data;
    } catch (err) {
      if (attempt === 3) throw err;
      await new Promise((done) => setTimeout(done, attempt * 700));
    }
  }
}
const tmdb = (p, params = {}) =>
  getJson(`https://api.themoviedb.org/3${p}?${new URLSearchParams({ language: 'ko-KR', ...params, api_key: TMDB_API_KEY })}`, 'TMDB');

async function findTmdb(info, year) {
  for (const query of [info.movieNm, info.movieNmEn, info.movieNmOg].filter(Boolean)) {
    const { results } = await tmdb('/search/movie', { query });
    const match = results.find((m) =>
      [m.title, m.original_title].some((t) => norm(t) === norm(query)) &&
      // 재개봉작은 제작연도로도 맞춰 봅니다.
      [year, info.prdtYear].some((y) => y && Math.abs(Number(m.release_date?.slice(0, 4)) - Number(y)) <= 1));
    if (match) return tmdb(`/movie/${match.id}`, { append_to_response: 'credits' });
  }
  return null;
}

const cache = new Map();
async function findMovie(code) {
  if (cache.has(code)) return cache.get(code);
  const params = new URLSearchParams({ key: KOBIS_API_KEY, movieCd: code });
  const info = (await getJson(`https://www.kobis.or.kr/kobisopenapi/webservice/rest/movie/searchMovieInfo.json?${params}`, 'KOBIS'))
    .movieInfoResult.movieInfo;
  if (!info?.movieNm) return null;
  const t = await findTmdb(info, info.openDt?.slice(0, 4)).catch(() => null);
  const image = (p, w) => (p ? `https://image.tmdb.org/t/p/${w}${p}` : null);
  const movie = {
    title: info.movieNm,
    titleEn: info.movieNmEn,
    openDt: (info.openDt || '').replace(/(\d{4})(\d\d)(\d\d)/, '$1.$2.$3'),
    runtime: Number(info.showTm) || t?.runtime || 0,
    genres: info.genres.map((g) => g.genreNm),
    grade: info.audits[0]?.watchGradeNm || '',
    nations: info.nations.map((n) => n.nationNm),
    directors: info.directors.map((d) => d.peopleNm),
    actors: info.actors.slice(0, 10).map((a) => a.peopleNm),
    overview: t?.overview || '',
    poster: image(t?.poster_path, 'w500'),
    tmdbId: t?.id ?? null,
  };
  if (!movie.actors.length) movie.actors = t?.credits.cast.slice(0, 8).map((c) => c.name) ?? [];
  cache.set(code, movie);
  return movie;
}

module.exports = { findMovie };
