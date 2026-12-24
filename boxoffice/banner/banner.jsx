// 박스오피스 상위 영화를 차례로 소개하는 배너 (Remotion Player)
// 고친 뒤에는 이 폴더에서 `npm run build`
import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Player } from '@remotion/player';
import { AbsoluteFill, Easing, Img, interpolate, useCurrentFrame, useVideoConfig } from 'remotion';

const FPS = 30;
const HOLD = 135; // 영화 한 편당 4.5초
const FADE = 30; // 전환 1초

const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' };
const ease = { ...clamp, easing: Easing.inOut(Easing.cubic) };
const num = (n) => n.toLocaleString('ko-KR');

// index번째 영화의 현재 상태. 마지막 영화 다음에는 첫 영화로 자연스럽게 이어집니다.
function timing(frame, index, count) {
  const total = HOLD * count;
  const local = (((frame - index * HOLD) % total) + total) % total;
  // 첫 영화의 시작 부분은 목록 끝에서 이어지는 구간
  const t = local > total - FADE ? local - total : local;
  if (count === 1) return { art: 1, text: 1, rise: 0, zoom: 1.04 };
  return {
    // 포스터와 배경은 서로 겹치며 바뀝니다.
    art: interpolate(t, [-FADE, 0, HOLD - FADE, HOLD], [0, 1, 1, 0], ease),
    // 제목은 겹치지 않도록 앞 제목이 사라진 뒤에 나타납니다.
    text: interpolate(t, [-FADE / 2, 0, HOLD - FADE, HOLD - FADE / 2], [0, 1, 1, 0], ease),
    rise: interpolate(t, [-FADE / 2, 6, HOLD - FADE, HOLD - FADE / 2], [22, 0, 0, -14], ease),
    zoom: interpolate(t, [-FADE, HOLD], [1, 1.09], clamp),
  };
}

const cover = { width: '100%', height: '100%', objectFit: 'cover' };

function Banner({ movies, dateLabel }) {
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig();
  const narrow = width < 640;
  const posterH = narrow ? height * 0.54 : height - 72;
  const posterW = (posterH * 2) / 3;
  const layers = movies.map((m, i) => ({ m, ...timing(frame, i, movies.length) }));

  return (
    <AbsoluteFill style={{ background: '#0c1a21', overflow: 'hidden' }}>
      {layers.map(({ m, art, zoom }) => (
        <AbsoluteFill key={m.code} style={{ opacity: art }}>
          <Img src={m.poster} alt="" style={{ ...cover, filter: 'blur(26px) saturate(1.35)', transform: `scale(${zoom + 0.18})` }} />
        </AbsoluteFill>
      ))}
      <AbsoluteFill style={{ background: narrow ? 'rgba(6,16,22,.35)' : 'linear-gradient(90deg, rgba(6,16,22,.72), rgba(6,16,22,.15))' }} />

      <div style={{
        position: 'absolute', width: posterW, height: posterH,
        top: narrow ? 20 : 36,
        left: narrow ? (width - posterW) / 2 : width - posterW - width * 0.09,
        borderRadius: 14, overflow: 'hidden',
        boxShadow: '0 30px 70px rgba(0,0,0,.55)', border: '1px solid rgba(255,255,255,.28)',
      }}>
        {layers.map(({ m, art, zoom }) => (
          <AbsoluteFill key={m.code} style={{ opacity: art }}>
            <Img src={m.poster} alt="" style={{ ...cover, transform: `scale(${zoom})` }} />
          </AbsoluteFill>
        ))}
      </div>

      {/* 유리판: 배경이 비쳐 보이는 제목 영역 */}
      <div style={{
        position: 'absolute',
        left: narrow ? 12 : width * 0.05,
        width: narrow ? width - 24 : Math.min(width * 0.56, 620),
        height: narrow ? height * 0.34 : 250,
        bottom: narrow ? 14 : (height - 250) / 2,
        borderRadius: 18,
        background: 'linear-gradient(135deg, rgba(255,255,255,.16), rgba(255,255,255,.05))',
        backdropFilter: 'blur(18px) saturate(1.4)', WebkitBackdropFilter: 'blur(18px) saturate(1.4)',
        border: '1px solid rgba(255,255,255,.22)',
        boxShadow: 'inset 0 1px 0 rgba(255,255,255,.25), 0 20px 50px rgba(0,0,0,.3)',
      }}>
        {layers.map(({ m, text, rise }) => (
          <div key={m.code} style={{
            position: 'absolute', inset: narrow ? '12px 18px' : '24px 34px',
            display: 'flex', flexDirection: 'column', justifyContent: 'center',
            opacity: text, transform: `translateY(${rise}px)`,
            textShadow: '0 2px 12px rgba(0,0,0,.45)',
          }}>
            <div style={{ color: '#ffc164', fontSize: narrow ? 14 : 17, fontWeight: 600 }}>{dateLabel} 박스오피스 {m.rank}위</div>
            <div style={{
              fontFamily: '"Song Myung", Batang, serif', lineHeight: 1.18, margin: narrow ? '6px 0' : '10px 0 14px',
              fontSize: m.title.length > 18 ? (narrow ? 22 : 32) : (narrow ? 30 : 48),
              wordBreak: 'keep-all', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden',
            }}>{m.title}</div>
            <div style={{ fontSize: narrow ? 13 : 16, color: '#e3ebe8' }}>관객 {num(m.audience)}명, 누적 {num(m.totalAudience)}명</div>
          </div>
        ))}
      </div>
    </AbsoluteFill>
  );
}

function App({ movies, dateLabel }) {
  const box = useRef(null);
  const player = useRef(null);
  const [width, setWidth] = useState(0);
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const [playing, setPlaying] = useState(!reduced);

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)));
    observer.observe(box.current);
    return () => observer.disconnect();
  }, []);

  const height = width < 640 ? 500 : 440;
  const toggle = () => {
    if (playing) player.current.pause();
    else player.current.play();
    setPlaying(!playing);
  };

  return (
    <div ref={box} className="banner-box" style={{ height }}>
      {width > 0 && (
        <Player
          key={`${dateLabel}-${width < 640}`}
          ref={player}
          component={Banner}
          inputProps={{ movies, dateLabel }}
          durationInFrames={HOLD * movies.length}
          compositionWidth={width}
          compositionHeight={height}
          fps={FPS}
          loop
          autoPlay={playing}
          controls={false}
          clickToPlay={false}
          initiallyMuted
          acknowledgeRemotionLicense
          style={{ width: '100%', height: '100%' }}
        />
      )}
      <button type="button" className="banner-toggle" onClick={toggle}>{playing ? '배너 멈춤' : '배너 재생'}</button>
    </div>
  );
}

let root;
// 페이지에서 날짜를 고를 때마다 호출합니다.
window.showBanner = (list, dateLabel) => {
  const section = document.getElementById('banner');
  const movies = list.filter((m) => m.poster).slice(0, 5);
  section.hidden = movies.length === 0;
  if (!movies.length) return;
  root ??= createRoot(section);
  root.render(<App movies={movies} dateLabel={dateLabel} />);
};
