// 실시간 예매율 상위 10편: 파도치는 3D 막대 + 비교 차트 (Apache ECharts)
(() => {
  const root = document.getElementById('rank3d');
  if (!root) return;
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const num = (n) => n.toLocaleString('ko-KR');
  const short = (s) => (s.length > 7 ? `${s.slice(0, 6)}…` : s);
  const man = (n) => (n >= 1e8 ? `${+(n / 1e8).toFixed(1)}억` : n >= 1e4 ? `${+(n / 1e4).toFixed(1)}만` : num(n));
  const href = (m) => `movie.html?code=${encodeURIComponent(m.code)}`;
  const open = (m) => { if (m?.code) location.href = href(m); };
  const MODES = {
    count: { label: '관객 수', unit: '명', keys: ['count', 'totalCount'], names: ['예매 관객', '누적 관객'] },
    sales: { label: '매출액', unit: '원', keys: ['sales', 'totalSales'], names: ['예매 매출', '누적 매출'] },
  };

  root.innerHTML = `
    <h2>실시간 예매율 상위 10편</h2>
    <p class="note" id="rt-status" role="status">예매율을 불러오는 중입니다.</p>
    <div class="panel">
      <div class="bar-head"><h3>예매율 (%)</h3><button type="button" id="rt-wave"></button></div>
      <div id="rt-3d" class="plot3d" role="img" aria-label="영화별 예매율 3D 막대 차트. 값은 아래 표에도 있습니다."></div>
      <ol id="rt-names"></ol>
      <p class="hint">영화 제목이나 막대를 누르면 상세 페이지로 갑니다. 끌어서 돌려 볼 수 있습니다. 파도치는 동안 막대 높이는 살짝 오르내리며, 숫자는 실제 값입니다.</p>
    </div>
    <div class="panel">
      <div class="bar-head"><h3>예매와 누적 비교</h3>
        <span>${Object.entries(MODES).map(([k, m]) => `<button type="button" data-mode="${k}">${m.label}</button>`).join(' ')}</span></div>
      <div id="rt-compare" class="plot2d" role="img" aria-label="영화별 예매와 누적 비교 막대 차트"></div>
    </div>
    <details><summary>표로 보기</summary><div class="wrap"><table></table></div></details>
    <p class="source">자료: 영화진흥위원회 영화관입장권 통합전산망(KOBIS) 실시간 예매율</p>`;

  const $ = (s) => root.querySelector(s);
  const status = $('#rt-status');
  const wave = $('#rt-wave');
  let movies = [];
  let mode = 'count';
  let bars = null;
  let compare = null;
  let moving = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  let visible = true;
  let tick = 0;

  // 파도: 실제 값 위아래로 조금씩 움직입니다. 멈추면 정확한 높이입니다.
  const heights = () => movies.map((m, i) => ({
    value: [i, 0, moving ? Math.max(0.3, m.share * (1 + 0.06 * Math.sin(tick - i * 0.75)) + 2 * Math.sin(tick - i * 0.75)) : m.share],
    itemStyle: { color: i === 0 ? '#ffc56b' : '#e8962c' },
  }));

  function draw3d() {
    const narrow = root.clientWidth < 640;
    const axis = { axisLine: { lineStyle: { color: '#4a6b77' } }, axisLabel: { color: '#eef1ea', fontSize: narrow ? 10 : 12 }, splitLine: { lineStyle: { color: '#2e4a55' } } };
    bars.setOption({
      tooltip: { formatter: (p) => { const m = movies[p.value[0]]; return `${m.rank}위 ${esc(m.title)}<br>예매율 ${m.share}%<br>예매 관객 ${num(m.count)}명`; } },
      xAxis3D: { type: 'category', name: '', data: movies.map((m) => (narrow ? `${m.rank}` : `${m.rank}위`)), ...axis, axisLabel: { ...axis.axisLabel, interval: 0 } },
      yAxis3D: { type: 'category', name: '', data: [''], ...axis },
      zAxis3D: { type: 'value', name: '', min: 0, max: Math.ceil(Math.max(...movies.map((m) => m.share)) / 10) * 10 + 5, ...axis },
      grid3D: {
        boxWidth: narrow ? 125 : 200, boxDepth: narrow ? 20 : 30, boxHeight: 120,
        viewControl: { alpha: 14, beta: 10, distance: 215, zoomSensitivity: 0, panSensitivity: 0 },
        light: { main: { intensity: 1.15, alpha: 38, beta: 25 }, ambient: { intensity: 0.45 } },
      },
      series: [{
        type: 'bar3D', shading: 'lambert', barSize: narrow ? [8, 8] : [14, 14], data: heights(),
        label: { show: true, formatter: (p) => `${movies[p.value[0]].share}%`, textStyle: { color: '#eef1ea', fontSize: narrow ? 9 : 13, backgroundColor: 'transparent' } },
        emphasis: { itemStyle: { color: '#fff0d0' } },
      }],
    });
  }

  function drawCompare() {
    const { keys, names, unit } = MODES[mode];
    const text = { color: '#eef1ea' };
    compare.setOption({
      backgroundColor: 'transparent',
      color: ['#c98500', '#3987e5'],
      legend: { top: 0, textStyle: text },
      grid: { left: 8, right: 56, top: 36, bottom: 8, containLabel: true },
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, formatter: (ps) => [esc(movies[ps[0].dataIndex].title), ...ps.map((p) => `${p.marker}${p.seriesName} ${num(p.value)}${unit}`)].join('<br>') },
      xAxis: { type: 'value', axisLabel: { color: '#9db0b3', formatter: man, hideOverlap: true }, splitLine: { lineStyle: { color: '#2e4a55' } } },
      yAxis: { type: 'category', inverse: true, data: movies.map(({ title }) => (root.clientWidth < 640 ? short(title) : title.length > 18 ? `${title.slice(0, 17)}…` : title)), axisLabel: text, axisLine: { lineStyle: { color: '#4a6b77' } }, axisTick: { show: false } },
      series: keys.map((key, i) => ({
        name: names[i], type: 'bar', barMaxWidth: 12, barGap: '20%',
        itemStyle: { borderRadius: [0, 4, 4, 0] },
        label: { show: true, position: 'right', color: '#9db0b3', fontSize: 11, formatter: (p) => man(p.value) },
        data: movies.map((m) => m[key]),
      })),
    }, true);
    root.querySelectorAll('[data-mode]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.mode === mode));
  }

  function drawTable() {
    $('#rt-names').innerHTML = movies.map((m) => `<li><a href="${href(m)}"><b>${m.rank}위</b> ${esc(m.title)} <span>${m.share}%</span></a></li>`).join('');
    $('table').innerHTML = `<tr><th>순위</th><th class="left">영화</th><th>개봉일</th><th>예매율</th><th>예매 관객</th><th>누적 관객</th><th>예매 매출</th><th>누적 매출</th></tr>` +
      movies.map((m) => `<tr><td>${m.rank}</td><td class="left"><a href="${href(m)}">${esc(m.title)}</a></td><td>${esc(m.openDt)}</td><td>${m.share}%</td><td>${num(m.count)}</td><td>${num(m.totalCount)}</td><td>${num(m.sales)}</td><td>${num(m.totalSales)}</td></tr>`).join('');
  }

  const label = () => { wave.textContent = moving ? '파도 멈춤' : '파도 다시'; };
  wave.onclick = () => { moving = !moving; label(); bars?.setOption({ series: [{ data: heights() }] }); };
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-mode]');
    if (b && movies.length) { mode = b.dataset.mode; drawCompare(); }
  });

  async function load() {
    try {
      const res = await fetch('/api/reservation');
      if (!res.ok) throw new Error();
      const data = await res.json();
      movies = data.movies;
      const at = new Date(data.fetchedAt).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' });
      status.textContent = `${at} 조회. 5분마다 새로 확인합니다.`;
    } catch {
      // 이미 그린 화면은 그대로 둡니다.
      status.textContent = movies.length ? '새 예매율을 불러오지 못해 이전 자료를 보여줍니다.' : '예매율을 불러오지 못했습니다. 잠시 뒤 새로고침해 주세요.';
      return;
    }
    drawTable();
    if (!window.echarts) { status.textContent += ' 차트 도구를 불러오지 못해 표만 보여줍니다.'; $('details').open = true; return; }
    if (!compare) { compare = echarts.init($('#rt-compare')); compare.on('click', (p) => open(movies[p.dataIndex])); }
    drawCompare();
    try {
      if (!bars) { bars = echarts.init($('#rt-3d')); bars.on('click', (p) => open(movies[p.value[0]])); setTimeout(draw3d, 1500); }
      draw3d();
    } catch {
      $('#rt-3d').textContent = '이 브라우저에서는 3D 차트를 그릴 수 없습니다. 아래 표를 확인해 주세요.';
      bars = null;
    }
  }

  new IntersectionObserver(([e]) => { visible = e.isIntersecting; }).observe($('#rt-3d'));
  setInterval(() => {
    if (!bars || !moving || !visible || document.hidden || document.querySelector('dialog[open]')) return;
    tick += 0.35;
    bars.setOption({ series: [{ data: heights() }] });
  }, 90);
  addEventListener('resize', () => { bars?.resize(); compare?.resize(); if (bars) draw3d(); });
  setInterval(load, 5 * 60e3);
  label();
  load();
})();
