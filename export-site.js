// GitHub Pages용 완성본 만들기: 서버를 켠 상태에서 `node export-site.js`
// 지금 시점의 자료를 docs/index.html 안에 담아 서버 없이 동작하게 합니다.
const fs = require('node:fs/promises');
const path = require('node:path');

const BASE = `http://127.0.0.1:${process.env.PORT || 3000}`;
const OUT = path.join(__dirname, 'docs');
const data = {};

// 화면이 부르는 주소 그대로를 열쇠로 저장합니다.
async function grab(url) {
  const res = await fetch(BASE + url);
  if (!res.ok) throw new Error(`${url} 응답 오류 (HTTP ${res.status})`);
  return (data[url] = await res.json());
}

(async () => {
  const films = await grab('/api/films');
  if (!films.complete) throw new Error('KOBIS 정보가 빠졌습니다. 1분 뒤 다시 실행해 주세요.');
  const week = await grab('/api/week');
  if (week.days.some((d) => d.failed)) throw new Error('불러오지 못한 날짜가 있습니다. 다시 실행해 주세요.');

  const booking = await grab('/api/reservation');
  for (const m of booking.movies) {
    const movie = await grab(`/api/movie/${m.code}`);
    if (movie.tmdbId) await grab(`/api/trailer/${movie.tmdbId}`);
    await grab(`/api/news?title=${encodeURIComponent(movie.title)}`).catch((err) => console.warn(err.message));
  }

  const movies = new Map(week.days.flatMap((d) => d.movies).map((m) => [m.code, m]));
  for (const m of movies.values()) {
    if (m.tmdbId) {
      await grab(`/api/trailer/${m.tmdbId}`);
      await grab(`/api/providers/${m.tmdbId}`);
    }
    // 뉴스는 실패해도 계속합니다(화면에 '불러오지 못했습니다'로 표시).
    await grab(`/api/news?title=${encodeURIComponent(m.title)}`).catch((err) => console.warn(err.message));
  }

  const made = new Date().toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul', month: 'long', day: 'numeric' });
  const shim = `<script>
// 저장해 둔 자료로 응답합니다.
(() => {
  const saved = ${JSON.stringify(data).replaceAll('<', '\\u003c')};
  const real = window.fetch.bind(window);
  window.fetch = (url, options) => {
    if (typeof url !== 'string' || !url.startsWith('/api/')) return real(url, options);
    return Promise.resolve(url in saved
      ? new Response(JSON.stringify(saved[url]), { headers: { 'Content-Type': 'application/json' } })
      : new Response('', { status: 404 }));
  };
})();
</script>`;

  const html = (await fs.readFile(path.join(__dirname, 'index.html'), 'utf8'))
    // Pages 주소에는 저장소 이름이 붙으므로 상대 경로로 바꿉니다.
    .replace(/(src|href)="\/(banner\.js|boxoffice\.js|boxoffice\.css|reservation\.js|echarts\.min\.js|echarts-gl\.min\.js)"/g, '$1="$2"')
    .replace('<script>', () => `${shim}\n<script>`)
    .replace('<footer>', `<footer>\n  ${made}에 저장한 자료입니다. 자동으로 갱신되지 않습니다.<br>`);

  await fs.mkdir(OUT, { recursive: true });
  await fs.writeFile(path.join(OUT, 'index.html'), html);
  const detail = await fs.readFile(path.join(__dirname, 'boxoffice', 'movie.html'), 'utf8');
  await fs.writeFile(path.join(OUT, 'movie.html'), detail.replace('<script src="theme.js">', () => `${shim}\n<script src="theme.js">`));
  for (const file of ['theme.css', 'theme.js']) await fs.copyFile(path.join(__dirname, 'boxoffice', file), path.join(OUT, file));
  for (const file of ['banner.js', 'boxoffice.js', 'boxoffice.css']) {
    await fs.copyFile(path.join(__dirname, 'boxoffice', file), path.join(OUT, file));
  }
  await fs.copyFile(path.join(__dirname, 'boxoffice', 'reservation.js'), path.join(OUT, 'reservation.js'));
  for (const file of ['echarts/dist/echarts.min.js', 'echarts-gl/dist/echarts-gl.min.js']) {
    await fs.copyFile(path.join(__dirname, 'node_modules', file), path.join(OUT, path.basename(file)));
  }
  console.log(`docs 저장 완료 (주연작 ${films.films.length}편, 박스오피스 영화 ${movies.size}편)`);
})().catch((err) => {
  console.error('실패:', err.message, '(서버가 켜져 있는지 확인해 주세요)');
  process.exitCode = 1;
});
