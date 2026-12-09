// 날씨 API(Open-Meteo) 조회 + 날씨 기반 배치 판단 + 날씨 카드 UI
// dashboard.js에서 분리한 파일입니다. index.html에서 dashboard.js보다 먼저 불러옵니다.
//
// 이 파일이 의존하는 dashboard.js의 전역 값(호출 시점에만 사용):
//   - current              : 현재 화면 이름 ('placement'일 때만 배치도 재계산)
//   - loadPythonPlacement(): 날씨가 갱신되면 같은 날씨 값으로 배치도를 다시 계산
//
// dashboard.js가 이 파일에서 사용하는 값:
//   - weatherState, wx, loadWeather(), weatherCard()

// 구역 예시 데이터 (judge()에서만 사용)
const zones = [
  { id: 'A', name: '남향 창가', dli: 14.2, temp: 18 },
  { id: 'B', name: '보조등 구역', dli: 12.4, temp: 19 },
  { id: 'C', name: '실내 안쪽', dli: 5.8, temp: 21.5 }
];
const zoneScore = (z) =>
  Math.max(0, Math.round(100 - 5 * Math.abs(z.dli - 15) - 4 * Math.abs(z.temp - 17.5)));

// 날씨 상태, 위치, 날씨 코드 → 아이콘/설명
let weatherState = 'idle';
let wx = null;
let wxLoc = { name: '서울', lat: 37.5665, lon: 126.978 };
const wxCode = (c) =>
  c === 0
    ? ['☀️', '맑음']
    : c <= 1
      ? ['🌤️', '대체로 맑음']
      : c === 2
        ? ['⛅', '구름 조금']
        : c === 3
          ? ['☁️', '흐림']
          : c <= 48
            ? ['🌫️', '안개']
            : c <= 57
              ? ['🌦️', '이슬비']
              : c <= 67
                ? ['🌧️', '비']
                : c <= 77
                  ? ['🌨️', '눈']
                  : c <= 82
                    ? ['🌧️', '소나기']
                    : c <= 86
                      ? ['🌨️', '눈']
                      : ['⛈️', '뇌우'];

async function loadWeather() {
  weatherState = 'loading';
  try {
    const u = `https://api.open-meteo.com/v1/forecast?latitude=${wxLoc.lat}&longitude=${wxLoc.lon}&current=temperature_2m,relative_humidity_2m,weather_code,cloud_cover&daily=temperature_2m_max,temperature_2m_min,shortwave_radiation_sum,sunshine_duration,precipitation_probability_max&timezone=auto&forecast_days=1`;
    const r = await fetch(u);
    if (!r.ok) throw new Error(r.status);
    const j = await r.json();
    const d = j.daily;
    wx = {
      temp: j.current.temperature_2m,
      hum: j.current.relative_humidity_2m,
      code: j.current.weather_code,
      cloud: j.current.cloud_cover,
      max: d.temperature_2m_max[0],
      min: d.temperature_2m_min[0],
      rad: d.shortwave_radiation_sum[0],
      sun: (d.sunshine_duration[0] ?? 0) / 3600,
      rain: d.precipitation_probability_max[0]
    };
    weatherState = 'ok';
  } catch (e) {
    weatherState = 'error';
  }
  const el = document.querySelector('#pl-weather');
  if (el) el.innerHTML = weatherCard();
  // 날씨 카드의 추천이 갱신되면 배치도도 같은 날씨 데이터로 재계산합니다.
  if (current === 'placement') loadPythonPlacement();
}

function judge(w) {
  const rad = w.rad ?? 14;
  const f = Math.min(1.15, Math.max(0.25, rad / 14));
  const dt = Math.max(-3, Math.min(4, ((w.max + w.min) / 2 - 18) * 0.2));
  const adj = zones.map((z) => {
    let dli = z.dli;
    let t = z.temp;
    if (z.id === 'A') {
      dli *= f;
      t += dt;
    } else if (z.id === 'B') {
      dli *= 0.85 + 0.15 * f;
      t += dt * 0.5;
    } else t += dt * 0.3;
    return { ...z, dli, temp: t, score: zoneScore({ dli, temp: t }) };
  });
  const best = [...adj].sort((a, b) => b.score - a.score)[0];
  const A = adj[0];
  const r = [];
  if (f < 0.6 || w.sun < 3)
    r.push([
      '☁️',
      `일조가 적어 창가 예상 광량이 약 ${A.dli.toFixed(1)} DLI로 권장(14~16)보다 낮아요. 보조등을 켜거나 보조등 구역(B)을 활용하세요.`
    ]);
  else if (f > 1.05 && w.max >= 28)
    r.push([
      '🔆',
      `햇빛이 강해요. 한낮 직사광에 잎끝이 마를 수 있어 얇은 커튼으로 빛을 걸러주세요.`
    ]);
  else r.push(['🌤️', `창가 예상 광량이 약 ${A.dli.toFixed(1)} DLI로 권장 범위에 가까워요.`]);
  if (w.max >= 30)
    r.push([
      '🥵',
      `최고 ${w.max}℃의 더위예요. 25℃를 넘으면 추대 우려가 있으니 환기하고 유리창에서 조금 떨어뜨리세요.`
    ]);
  else if (w.max >= 25)
    r.push([
      '🌡️',
      `낮 기온이 ${w.max}℃까지 올라요. 오후에 창가 온도가 25℃를 넘지 않는지 확인하세요.`
    ]);
  else if (w.min <= 3)
    r.push(['🥶', `최저 ${w.min}℃로 추워요. 밤에는 찬 유리에서 10~20cm 안쪽으로 옮기세요.`]);
  else r.push(['🌿', `기온(${w.min}~${w.max}℃)이 적온 15~20℃ 관리에 무리 없는 수준이에요.`]);
  if (w.hum >= 85)
    r.push(['💧', `습도가 ${w.hum}%로 높아요. 화분 간격 15~20cm를 지키고 통풍을 확보하세요.`]);
  else if (w.hum <= 35) r.push(['🏜️', `습도가 ${w.hum}%로 건조해요. 흙 마름을 자주 확인하세요.`]);
  if ((w.rain ?? 0) >= 60)
    r.push(['☔', `강수확률 ${w.rain}%예요. 환기할 때 빗물이 들어오지 않게 주의하세요.`]);
  return { adj, best, A, reasons: r };
}

function weatherCard() {
  const btn =
    '<div class="wx-btns"><button type="button" data-geo>📍 내 위치로 보기</button><button type="button" data-wx-refresh>↻ 새로고침</button></div>';
  if (weatherState === 'loading' || weatherState === 'idle')
    return '<p class="wx-msg">오늘 날씨를 불러오는 중이에요…</p>';
  if (weatherState === 'error')
    return `<p class="wx-msg">날씨를 불러오지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요.</p>${btn}`;
  const [e, d] = wxCode(wx.code);
  const j = judge(wx);
  const head =
    j.best.id === 'A'
      ? `오늘도 남향 창가(A) 추천 · 오늘 적합도 ${j.A.score}%`
      : `오늘은 ${j.best.name}(${j.best.id}) 임시 추천 · 창가 적합도 ${j.A.score}%로 낮아요`;
  return `<div class="wx-left">
      <div class="wx-now">
        <div class="wx-ico">${e}</div>
        <div><b class="wx-temp">${wx.temp}℃</b><span>${d} · ${wxLoc.name}</span></div>
      </div>
      <div class="wx-stats">
        <span>최고 ${wx.max}℃ / 최저 ${wx.min}℃</span><span>습도 ${wx.hum}%</span
        ><span>일조 ${wx.sun.toFixed(1)}시간</span><span>강수확률 ${wx.rain ?? '-'}%</span>
      </div>
      ${btn}
    </div>
    <div class="wx-ai">
      <h4>🤖 오늘의 배치 판단 <em>날씨 기반 · 규칙 판단</em></h4>
      <p class="wx-head">${head}</p>
      <ul>
        ${j.reasons.map(([i, t]) => `<li><span>${i}</span>${t}</li>`).join('')}
      </ul>
      <small>외부 날씨와 구역 예시 데이터로 추정한 값이며, 실제 실내 센서 값은 아니에요.</small>
    </div>`;
}

// 날씨 카드의 '내 위치로 보기' / '새로고침' 버튼 처리
document.addEventListener('click', (e) => {
  if (e.target.closest('[data-wx-refresh]')) loadWeather();
  if (e.target.closest('[data-geo]')) {
    if (!navigator.geolocation) {
      alert('이 브라우저에서는 위치 확인을 지원하지 않아요.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (p) => {
        wxLoc = { name: '내 위치', lat: p.coords.latitude, lon: p.coords.longitude };
        loadWeather();
      },
      () => alert('위치 권한이 없어 서울 날씨를 계속 보여드려요.')
    );
  }
});
