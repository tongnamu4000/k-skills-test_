// 박스오피스 영역: 화면을 만들고 동작시킵니다. <div id="box">가 있는 페이지에서 씁니다.
(() => {
document.getElementById('box').innerHTML = `
  <section id="banner" aria-label="박스오피스 영화 소개" hidden></section>
  <h2 class="box-title">국내 박스오피스</h2>
  <p class="note">최근 7일 가운데 날짜를 고르세요. 순위표의 포스터나 제목을 누르면 예고편, OTT 제공 정보, 최신 뉴스가 나옵니다. 날짜 아래 숫자는 그날 상위 10편의 관객 수입니다.</p>
  <div class="days" id="days" role="group" aria-label="날짜 선택"></div>
  <p id="bo-status" role="status">박스오피스를 불러오는 중입니다.</p>

  <div id="content" hidden>
    <h2 id="heading"></h2>
    <div class="charts">
      <div class="chart"><h3>관객 수 (명)</h3><div class="plot" id="audience-chart"></div></div>
      <div class="chart"><h3>매출액 (원)</h3><div class="plot" id="sales-chart"></div></div>
    </div>
    <h2>순위표</h2>
    <div class="wrap">
      <table>
        <thead><tr><th class="left">순위</th><th class="left">영화</th><th>관객 수</th><th>누적 관객 수</th><th>매출액</th></tr></thead>
        <tbody id="rows"></tbody>
      </table>
    </div>
  </div>

  <p class="source">
    자료: 영화진흥위원회(KOBIS). 포스터: TMDB. 제목과 개봉연도가 모두 일치하는 영화만 포스터를 표시합니다.
    This product uses the TMDB API but is not endorsed or certified by TMDB.
  </p>
`;
document.body.insertAdjacentHTML('beforeend', `
<dialog id="bo-modal" aria-labelledby="bo-modal-title">
  <div class="dialog-head">
    <h2 id="bo-modal-title"></h2>
    <button type="button" id="bo-close">닫기</button>
  </div>
    <div class="book" id="bo-book"></div>
  <div id="player"></div>
  <p id="trailer-note" role="status"></p>
  <section id="providers" aria-live="polite"></section>
  <section id="news" aria-live="polite"></section>
</dialog>`);

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const num = (n) => n.toLocaleString('ko-KR');
const sum = (list, key) => list.reduce((t, m) => t + m[key], 0);
const label = (date) => `${Number(date.slice(5, 7))}월 ${Number(date.slice(8))}일`;
const weekday = (date) => '일월화수목금토'[new Date(`${date}T00:00:00Z`).getUTCDay()];

let days = [];
let selected = null;
let chartsReady = false;

function drawChart(id, movies, key, unit, color) {
  const data = google.visualization.arrayToDataTable([
    ['영화', unit, { role: 'tooltip' }, { role: 'annotation' }],
    ...movies.map((m) => [
      m.title,
      m[key],
      `${m.title}\n${num(m[key])}${unit}`,
      new Intl.NumberFormat('ko-KR', { notation: 'compact', maximumFractionDigits: 1 }).format(m[key]),
    ]),
  ]);
  const text = { color: '#eef1ea', fontSize: 12 };
  new google.visualization.BarChart($(id)).draw(data, {
    backgroundColor: 'transparent',
    colors: [color],
    legend: 'none',
    fontName: 'IBM Plex Sans KR',
    chartArea: { left: 140, right: 60, top: 12, bottom: 32, width: '100%', height: '100%' },
    bar: { groupWidth: '62%' },
    annotations: { textStyle: { ...text, auraColor: 'none' }, alwaysOutside: true, stem: { color: 'transparent' } },
    hAxis: { minValue: 0, format: 'short', textStyle: { color: '#9db0b3', fontSize: 12 }, gridlines: { color: '#2e4a55' }, minorGridlines: { count: 0 }, baselineColor: '#9db0b3' },
    vAxis: { textStyle: text },
  });
}

function drawCharts() {
  const day = days.find((d) => d.date === selected);
  if (!chartsReady || !day?.movies.length) return;
  drawChart('audience-chart', day.movies, 'audience', '명', '#c98500');
  drawChart('sales-chart', day.movies, 'sales', '원', '#3987e5');
}

function select(date) {
  selected = date;
  const day = days.find((d) => d.date === date);
  window.showBanner?.(day.movies, label(date));
  for (const b of $('days').children) b.setAttribute('aria-pressed', b.dataset.date === date);
  const has = day.movies.length > 0;
  $('content').hidden = !has;
  $('bo-status').textContent = has ? ''
    : day.failed ? `${label(date)} 자료를 불러오지 못했습니다. 잠시 뒤 새로고침해 주세요.`
    : `${label(date)} 자료는 아직 집계되지 않았습니다.`;
  if (!has) return;
  $('heading').textContent = `${label(date)} ${weekday(date)}요일`;
  $('rows').innerHTML = day.movies.map((m) => `
    <tr>
      <td class="left rank">${m.rank}</td>
      <td class="left">
        <div class="movie">
          ${m.poster
            ? `<button type="button" class="thumb" data-code="${esc(m.code)}" aria-haspopup="dialog"><img src="${esc(m.poster)}" alt="${esc(m.title)} 예고편 보기"></button>`
            : '<span class="thumb"></span>'}
          <span><button type="button" class="title" data-code="${esc(m.code)}" aria-haspopup="dialog">${esc(m.title)}</button><small>${m.openDt ? `${esc(m.openDt.replaceAll('-', '.'))} 개봉` : '개봉일 정보 없음'}</small></span>
        </div>
      </td>
      <td>${num(m.audience)}명</td>
      <td>${num(m.totalAudience)}명</td>
      <td>${num(m.sales)}원</td>
    </tr>`).join('');
  drawCharts();
}

async function load() {
  try {
    const res = await fetch('/api/week');
    if (!res.ok) throw new Error();
    ({ days } = await res.json());
  } catch {
    $('bo-status').textContent = '박스오피스를 불러오지 못했습니다. 서버가 켜져 있는지 확인한 뒤 새로고침해 주세요.';
    return;
  }
  $('days').innerHTML = days.map((d) => `
    <button type="button" data-date="${d.date}" aria-pressed="false">
      <b>${label(d.date)} (${weekday(d.date)})</b>
      <span>${d.movies.length ? `${num(sum(d.movies, 'audience'))}명` : '자료 없음'}</span>
    </button>`).join('');
  select(([...days].reverse().find((d) => d.movies.length) ?? days.at(-1)).date);
}

let request = 0;

async function showProviders(movie, current) {
  const title = '<h3>한국 OTT 제공 정보</h3>';
  $('providers').innerHTML = `${title}<p>불러오는 중입니다.</p>`;
  let info;
  try {
    const res = await fetch(`/api/providers/${movie.tmdbId}`);
    if (!res.ok) throw new Error();
    info = await res.json();
  } catch {
    // 조회 실패는 '정보 없음'과 구분해서 알립니다.
    if (current === request) $('providers').innerHTML = `${title}<p>제공 정보를 불러오지 못했습니다. 창을 닫고 다시 눌러 주세요.</p>`;
    return;
  }
  if (current !== request) return;
  const row = (name, list) => `<dt>${name}</dt><dd>${list.length
    ? list.map((p) => `<span>${p.logo ? `<img src="${esc(p.logo)}" alt="">` : ''}${esc(p.name)}</span>`).join('')
    : '제공 정보 없음'}</dd>`;
  $('providers').innerHTML = `${title}
    <dl>${row('구독', info.subscription)}${row('대여', info.rent)}${row('구매', info.buy)}</dl>
    <p>제공 정보 출처: <a href="https://www.justwatch.com/kr" target="_blank" rel="noopener">JustWatch</a>.
      <a href="${esc(info.link)}" target="_blank" rel="noopener">TMDB에서 보기</a></p>`;
}

// 뉴스는 따로 불러오므로 실패해도 예고편과 OTT 정보는 그대로 남습니다.
async function showNews(movie, current) {
  const title = '<h3>최신 뉴스</h3>';
  $('news').innerHTML = `${title}<p>불러오는 중입니다.</p>`;
  let items;
  try {
    const res = await fetch(`/api/news?title=${encodeURIComponent(movie.title)}`);
    if (!res.ok) throw new Error();
    ({ items } = await res.json());
  } catch {
    if (current === request) $('news').innerHTML = `${title}<p>뉴스를 불러오지 못했습니다. 잠시 뒤 다시 눌러 주세요.</p>`;
    return;
  }
  if (current !== request) return;
  const when = (iso) => (iso ? new Date(iso).toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul' }) : '날짜 정보 없음');
  $('news').innerHTML = title + (items.length
    ? `<ul>${items.map((n) => `<li>
        <a href="${esc(n.url)}" target="_blank" rel="noopener noreferrer">${esc(n.title)}</a>
        <p>${esc(n.description)}</p>
        <small>${esc(n.press)}, ${when(n.date)}${n.mention ? '. 기사 요약에서 언급' : ''}</small></li>`).join('')}</ul>`
    : '<p>이 영화를 다룬 최근 뉴스를 찾지 못했습니다.</p>');
}

async function openTrailer(movie) {
  const query = encodeURIComponent(`${movie.title} 예매`);
  $('bo-book').innerHTML = [
    ['네이버에서 이 영화 예매하기', `https://search.naver.com/search.naver?query=${query}`],
    ['메가박스', 'https://www.megabox.co.kr/booking'],
    ['롯데시네마', 'https://www.lottecinema.co.kr/NLCHS'],
    ['CGV', 'https://cgv.co.kr/'],
  ].map(([name, url]) => `<a href="${url}" target="_blank" rel="noopener">${name}</a>`).join('');
  const current = ++request;
  showNews(movie, current);
  if (!movie.tmdbId) {
    $('bo-modal-title').textContent = movie.title;
    $('player').innerHTML = '';
    $('trailer-note').textContent = '일치하는 TMDB 영화 정보가 없어 예고편을 표시할 수 없습니다.';
    $('providers').innerHTML = '<h3>한국 OTT 제공 정보</h3><p>제공 정보 없음</p>';
    $('bo-modal').showModal();
    return;
  }
  showProviders(movie, current);
  $('bo-modal-title').textContent = movie.title;
  $('player').innerHTML = '';
  $('trailer-note').textContent = '예고편을 찾는 중입니다.';
  $('bo-modal').showModal();

  let video;
  try {
    const res = await fetch(`/api/trailer/${movie.tmdbId}`);
    if (!res.ok) throw new Error();
    ({ video } = await res.json());
  } catch {
    if (current === request) $('trailer-note').textContent = '예고편을 불러오지 못했습니다. 창을 닫고 다시 눌러 주세요.';
    return;
  }
  if (current !== request) return; // 그사이 창을 닫았거나 다른 영화를 누름
  if (!video) {
    $('trailer-note').textContent = 'TMDB에 등록된 공식 YouTube 예고편이 없습니다.';
    return;
  }

  const link = `<a href="https://www.youtube.com/watch?v=${video.key}" target="_blank" rel="noopener">YouTube에서 원본 보기</a>`;
  const kind = `${video.language === 'ko' ? '한국어' : '영어'} ${video.type === 'Trailer' ? '예고편' : '티저'}`;
  $('player').innerHTML = `<div class="player"><iframe
    src="https://www.youtube.com/embed/${video.key}?autoplay=1&enablejsapi=1&rel=0&origin=${encodeURIComponent(location.origin)}"
    title="${esc(movie.title)} 예고편" referrerpolicy="strict-origin-when-cross-origin"
    allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe></div>`;
  $('trailer-note').innerHTML = `${kind}입니다. 재생되지 않으면 ${link}`;

  // 퍼가기 제한 등으로 재생 오류가 나면 안내를 바꿉니다.
  if (window.YT?.Player) {
    new YT.Player($('player').querySelector('iframe'), {
      events: {
        onError: () => {
          if (current === request) $('trailer-note').innerHTML = `이 영상은 여기에서 재생이 제한됩니다. ${link}`;
        },
      },
    });
  }
}

$('rows').addEventListener('click', (e) => {
  const button = e.target.closest('[data-code]');
  if (button) openTrailer(days.find((d) => d.date === selected).movies.find((m) => m.code === button.dataset.code));
});
$('bo-close').addEventListener('click', () => $('bo-modal').close());
$('bo-modal').addEventListener('click', (e) => { if (e.target === $('bo-modal')) $('bo-modal').close(); });
// 창을 닫으면 iframe을 지워 소리가 계속 나지 않게 합니다.
$('bo-modal').addEventListener('close', () => { request++; $('player').innerHTML = ''; });

$('days').addEventListener('click', (e) => {
  const button = e.target.closest('[data-date]');
  if (button) select(button.dataset.date);
});
let resizeTimer;
addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(drawCharts, 200); });

// 차트 라이브러리를 못 받아도 순위표는 보여줍니다.
if (window.google?.charts) {
  google.charts.load('current', { packages: ['corechart'], language: 'ko' });
  google.charts.setOnLoadCallback(() => { chartsReady = true; drawCharts(); });
} else {
  for (const id of ['audience-chart', 'sales-chart']) $(id).textContent = '차트를 불러오지 못했습니다. 인터넷 연결을 확인해 주세요.';
}
load();
})();
