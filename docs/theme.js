// 조명 전환: 아침, 오후, 노을, 밤. 고른 조명은 브라우저에 기억합니다.
(() => {
  const LIGHTS = { morning: '아침', afternoon: '오후', sunset: '노을', night: '밤' };
  const root = document.documentElement;
  const box = document.createElement('div');
  box.className = 'light-switch';
  box.setAttribute('role', 'group');
  box.setAttribute('aria-label', '조명');
  box.innerHTML = Object.entries(LIGHTS).map(([k, v]) => `<button type="button" data-light-set="${k}">${v}</button>`).join('');
  const set = (name) => {
    root.dataset.light = name;
    box.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.lightSet === name));
    try { localStorage.setItem('light', name); } catch {}
  };
  box.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) set(b.dataset.lightSet); });
  document.body.append(box);
  let saved;
  try { saved = localStorage.getItem('light'); } catch {}
  set(Object.hasOwn(LIGHTS, saved) ? saved : 'morning');
})();
