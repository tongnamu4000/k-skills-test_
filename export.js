// 공유용 HTML 만들기: 서버를 켠 상태에서 `node export.js`
const fs = require('node:fs/promises');
const path = require('node:path');

(async () => {
  const port = process.env.PORT || 3000;
  const res = await fetch(`http://127.0.0.1:${port}/api/films`);
  if (!res.ok) throw new Error('영화 정보를 받지 못했습니다.');
  const data = await res.json();
  if (!data.complete) throw new Error('KOBIS 정보가 빠졌습니다. 1분 뒤 다시 실행해 주세요.');

  const html = await fs.readFile(path.join(__dirname, 'index.html'), 'utf8');
  // 박스오피스 영역은 서버가 필요해 공유용 파일에서는 뺍니다.
  const solo = html.replace(/<!-- box:start -->[\s\S]*?<!-- box:end -->\n?/g, '');
  const json = JSON.stringify(data).replaceAll('<', '\\u003c');
  const out = solo.replace('<script>', () => `<script>window.FILMS = ${json};</script>\n<script>`);
  await fs.writeFile(path.join(__dirname, 'share.html'), out);
  console.log(`share.html 저장 완료 (${data.films.length}편)`);
})().catch((err) => {
  console.error('실패:', err.message, '(서버가 켜져 있는지 확인해 주세요)');
  process.exitCode = 1;
});
