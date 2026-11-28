// 화면 상태와 브라우저 저장소
let current = 'home';
let selected = 0;
let period = '일';
const content = document.querySelector('#content');
const dialog = document.querySelector('#detail');
const storeKey = 'lettuce-farm-v2';
const initial = {
  farm: {
    name: '나의 상추 농장',
    variety: '청치마 상추',
    method: '토양 재배',
    count: 24,
    start: ''
  },
  costs: [],
  growth: [],
  comparison: {
    name: '',
    day: 1,
    count: 24,
    electric: 0,
    water: 0,
    fertilizer: 0,
    materials: 0,
    electricRate: 0,
    waterRate: 0
  }
};
let db = structuredClone(initial);
let managementTab = 'farm';
let editId = null;
let storageOK = true;
try {
  const saved = JSON.parse(localStorage.getItem(storeKey));
  if (
    saved &&
    saved.farm &&
    Array.isArray(saved.costs) &&
    Array.isArray(saved.growth) &&
    saved.comparison
  )
    db = saved;
} catch (e) {
  storageOK = false;
}
const esc = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  );
const won = (v) => Number(v || 0).toLocaleString('ko-KR') + '원';
const categories = {
  equipment: '장비·시설',
  electric: '전기',
  water: '수도',
  fertilizer: '비료·영양제',
  materials: '씨앗·모종·흙',
  other: '기타'
};

function persist() {
  try {
    localStorage.setItem(storeKey, JSON.stringify(db));
    storageOK = true;
    return true;
  } catch (e) {
    storageOK = false;
    return false;
  }
}

function feedback(message) {
  const el = document.querySelector('#feedback');
  if (el) el.textContent = message;
}

function field(label, name, value = '', type = 'text', extra = '') {
  return `<label class="field"
    >${label}<input name="${name}" type="${type}" value="${esc(value)}" ${extra}
  /></label>`;
}

function farmDays() {
  return db.farm.start
    ? Math.max(
        1,
        Math.floor(
          (new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate()) -
            new Date(db.farm.start + 'T00:00:00')) /
            86400000
        ) + 1
      )
    : null;
}

function banner() {
  return `<div class="banner">
    <span class="leaf">🌿</span>
    <div>
      <strong
        >${esc(db.farm.variety)} · ${farmDays() ? ' · 재배 ' + farmDays() + '일째' : ''}</strong
      >
      <p>${esc(db.farm.name)} · 환경 센서는 가상 데이터</p>
    </div>
  </div>`;
}

// 환경 측정값과 차트
const metrics = [
  {
    name: '하루 누적광량',
    value: '14.8',
    unit: 'mol/m²/day',
    color: '#b79647',
    range: '오늘 자정부터 누적',
    min: 0,
    max: 22,
    base: 14.8
  },
  {
    name: '상대습도',
    value: '68',
    unit: '%',
    color: '#559a9a',
    range: '예시 관리 범위 60–80%',
    min: 40,
    max: 90,
    base: 68
  },
  {
    name: '토양 산도',
    value: '6.2',
    unit: 'pH',
    color: '#9b85b2',
    range: '예시 관리 범위 pH 5.5–6.5',
    min: 4.5,
    max: 8,
    base: 6.2
  },
  {
    name: '토양 수분',
    value: '42',
    unit: '% (VWC)',
    color: '#6a9670',
    range: '예시 관리 범위 35–55%',
    min: 10,
    max: 70,
    base: 42
  }
];

function values(i, p) {
  const m = metrics[i];
  const n = p === '월' ? 30 : p === '주' ? 7 : p === '12시간' ? 13 : 25;
  return Array.from({ length: n }, (_, j) => {
    if (i === 0 && ['일', '12시간'].includes(p)) return 14.8 * Math.pow(j / (n - 1), 1.5);
    let v =
      m.base +
      Math.sin(j * 0.61 + i + p.length) * ((m.max - m.min) * 0.09) +
      Math.cos(j * 1.7 + i) * ((m.max - m.min) * 0.025);
    return Math.max(m.min, Math.min(m.max, v));
  });
}

let environmentMetrics = null;
let environmentRequest = 0;
const metricKeys = ['dli', 'humidity', 'soil_ph', 'soil_moisture'];
const environmentTime = stamp => stamp.slice(11, 16);
const displayEnvironmentValue = (value) => value === null ? '—' : Number(value.toFixed(2)).toString();

async function loadEnvironment() {
  const requestId = ++environmentRequest;
  environmentMetrics = null;
  content.innerHTML = '<p role="status">환경변수 데이터를 불러오는 중입니다.</p>';
  try {
    const response = await fetch('/api/environment?pot_id=1');
    if (!response.ok) throw new Error('환경변수 데이터를 불러오지 못했습니다.');
    const data = await response.json();
    if (data.pot_id !== 1 || data.metrics?.length !== 4 || data.metrics.some((m, i) =>
      m.metric !== metricKeys[i] || m.series?.length !== 136 ||
      m.series.some(p => !Number.isFinite(Date.parse(p.timestamp)) ||
        !(p.value === null || Number.isFinite(p.value))) ||
      m.current_value !== m.series[m.series.length - 1].value)) throw new Error('환경변수 응답 형식을 확인해 주세요.');
    if (current !== 'environment' || requestId !== environmentRequest) return;
    environmentMetrics = data.metrics;
    content.innerHTML = banner().replace('환경 센서는 가상 데이터', '화분 1 · 2024-02-27 22:30 기준') + cards();
  } catch (error) {
    if (current === 'environment' && requestId === environmentRequest)
      content.innerHTML = '<p role="alert">환경변수 데이터를 불러오지 못했습니다. 서버와 데이터 파일을 확인한 뒤 화면에 다시 진입해 주세요.</p>';
  }
}

function chart(i, p, large = false, series = null) {
  const m = metrics[i];
  const v = series ? series.map(point => point.value) : values(i, p);
  const valid = v.filter(value => value !== null);
  const min = series ? Math.min(m.min, ...valid) : m.min;
  const max = series ? Math.max(m.max, ...valid) : m.max;
  const times = series?.map(point => Date.parse(point.timestamp));
  const w = 720;
  const h = large ? 290 : 130;
  const l = large ? 48 : 0;
  const r = large ? 20 : 0;
  const t = 15;
  const b = large ? 38 : 10;
  const x = (j) => l + (series
    ? (times[j] - times[0]) / (times[times.length - 1] - times[0])
    : j / (v.length - 1)) * (w - l - r);
  const y = (a) => t + ((max - a) / (max - min)) * (h - t - b);
  const path = v.map((a, j) => a === null ? '' :
    (j && v[j - 1] !== null ? 'L' : 'M') + x(j).toFixed(1) + ',' + y(a).toFixed(1)).join(' ');
  const fillPath = series ? v.reduce((segments, a, j) => {
    if (a === null) return segments;
    if (!j || v[j - 1] === null) segments.push(`M${x(j)},${h - b} L${x(j)},${y(a)}`);
    else segments[segments.length - 1] += ` L${x(j)},${y(a)}`;
    if (j === v.length - 1 || v[j + 1] === null) segments[segments.length - 1] += ` L${x(j)},${h - b}Z`;
    return segments;
  }, []).join(' ') : `${path} L${w - r},${h - b} L${l},${h - b}Z`;
  let grid = '';
  for (let k = 0; k < 4; k++) {
    let a = min + ((max - min) * k) / 3;
    grid += `<line
      x1="${l}"
      x2="${w - r}"
      y1="${y(a)}"
      y2="${y(a)}"
      stroke="#edf0e9"
      ${large ? '' : 'stroke-dasharray="4 5"'}
    />`;
    if (large)
      grid += `<text x="${l - 9}" y="${y(a) + 4}" text-anchor="end">${a.toFixed(i === 2 ? 1 : 0)}</text>`;
  }
  let labels =
    p === '12시간'
      ? ['현재−12시간', '−6시간', '현재']
      : p === '일'
        ? ['00:00', '12:00', '24:00']
        : p === '주'
          ? ['6일 전', '3일 전', '오늘']
          : ['29일 전', '15일 전', '오늘'];
  if (large)
    labels.forEach(
      (a, j) =>
        (grid += `<text
          x="${l + (j * (w - l - r)) / 2}"
          y="${h - 9}"
          text-anchor="${j === 0 ? 'start' : j === 2 ? 'end' : 'middle'}"
          >${a}</text
        >`)
    );
  return `<svg
    class="${large ? 'large-chart' : 'chart'}"
    viewBox="0 0 ${w} ${h}"
    role="img"
    aria-label="${m.name} ${p} ${series ? '환경 데이터' : '가상 데이터'} 차트"
  >
    <defs>
      <linearGradient id="fill-${i}-${large}" x1="0" y1="0" x2="0" y2="1">
        <stop stop-color="${m.color}" stop-opacity=".18" />
        <stop offset="1" stop-color="${m.color}" stop-opacity="0" />
  </linearGradient>
    </defs>
    ${grid}
    <path d="${fillPath}" fill="url(#fill-${i}-${large})" />
    <path
      d="${path}"
      fill="none"
      stroke="${m.color}"
      stroke-width="${large ? 3 : 2.5}"
      stroke-linejoin="round"
    />
  </svg>`;
}

function cards() {
  return (
    '<div class="grid">' +
    metrics
      .map(
        (m, i) =>
          `<button class="card" data-metric="${i}" aria-label="${m.name} 확대 차트 열기">
            <div class="card-head">
              <span class="label">${m.name}</span
              ><span class="badge">${i === 0 ? '오늘 누적' : '측정값'}</span>
            </div>
            <div class="value">${displayEnvironmentValue(environmentMetrics[i].current_value)}<span class="unit">${m.unit}</span></div>
            <div class="hint">${m.range}</div>
            ${chart(i, '일', false, environmentMetrics[i].series)}
            <div class="axis"><span>${environmentTime(environmentMetrics[i].series[0].timestamp)}</span><span>${new Date((Date.parse(environmentMetrics[i].series[0].timestamp) + Date.parse(environmentMetrics[i].series.at(-1).timestamp)) / 2).toTimeString().slice(0, 5)}</span><span>${environmentTime(environmentMetrics[i].series.at(-1).timestamp)}</span></div>
            <div class="card-foot">
              <span>오늘의 변화 · 10분 간격</span><span>확대 보기 ↗</span>
            </div>
          </button>`
      )
      .join('') +
    '</div>'
  );
}

function renderDetail() {
  const m = metrics[selected];
  document.querySelector('#modal-title').textContent = m.name;
  document.querySelector('#modal-value').innerHTML =
    m.value +
    `<span class="unit">${m.unit} · ${selected === 0 ? '오늘 누적' : '예시 측정값'}</span>`;
  document.querySelector('.periods').innerHTML = ['12시간', '일', '주', '월']
    .map(
      (p) =>
        `<button
          data-period="${p}"
          class="${p === period ? 'selected' : ''}"
          aria-pressed="${p === period}"
        >
          ${p}
        </button>`
    )
    .join('');
  document.querySelector('#chart-range').textContent =
    period === '일'
      ? '오늘 00:00–24:00 · 하루 시뮬레이션'
      : period === '12시간'
        ? '최근 12시간 · 시뮬레이션'
        : period === '주'
          ? '최근 7일 · 일별 예시'
          : '최근 30일 · 일별 예시';
  document.querySelector('#expanded-chart').innerHTML = chart(selected, period, true);
  document.querySelector('#legend').innerHTML =
    `<span class="dot" style="background:${m.color}"></span>${m.name} (${m.unit})` +
    (selected === 0 ? '<br>12시간·일: 오늘 누적량의 예시 흐름 / 주·월: 각 날짜의 하루 누적량' : '');
}

// 내 화분 관리
const potStoreKey = 'lettuce-pots-v1';
const potVarieties = ['청치마', '적치마', '꽃상추', '로메인'];
const potDefaultImage =
  'data:image/svg+xml,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120" viewBox="0 0 120 120"><rect width="120" height="120" rx="12" fill="#edf3e7"/><path d="M60 65C28 65 24 29 28 25c28 0 35 18 32 40M60 65c-3-31 15-43 35-40 0 26-12 40-35 40" fill="#659375"/><path d="M36 70h48l-7 33H43z" fill="#b79347"/></svg>'
  );
let potData = { pots: [] };
let potScreen = 'list';
let potEditId = null;
let potReadError = '';
try {
  const raw = localStorage.getItem(potStoreKey);
  if (raw !== null) {
    const saved = JSON.parse(raw);
    if (
      !saved ||
      !Array.isArray(saved.pots) ||
      saved.pots.some(
        (p, i, all) =>
          !p ||
          typeof p.pot_id !== 'string' ||
          !p.pot_id ||
          all.findIndex((x) => x.pot_id === p.pot_id) !== i ||
          typeof p.name !== 'string' ||
          !potVarieties.includes(p.variety) ||
          typeof p.start_date !== 'string' ||
          !(p.photo === null || typeof p.photo === 'string')
      )
    )
      throw Error('invalid');
    potData = saved;
  }
} catch (e) {
  potReadError =
    '화분 데이터를 불러올 수 없습니다. 기존 데이터를 보호하기 위해 저장을 중단했습니다. 브라우저 저장 설정과 저장 데이터를 확인해 주세요.';
}

function savePots(pots) {
  if (potReadError) {
    potError(potReadError);
    return false;
  }
  try {
    localStorage.setItem(potStoreKey, JSON.stringify({ pots }));
    potData = { pots };
    return true;
  } catch (e) {
    potError(
      '화분 저장에 실패했습니다. 브라우저 저장 권한이나 남은 공간을 확인하고 사진 크기를 줄여 다시 시도해 주세요.'
    );
    return false;
  }
}

function potError(message) {
  const el = document.querySelector('#pot-error');
  if (el) el.textContent = message;
}

function potManagement() {
  const back = potScreen === 'edit' ? 'list' : 'home';
  const p = potData.pots.find((p) => p.pot_id === potEditId);
  let body = '';
  if (potScreen === 'list')
    body =
      '<h2>등록된 화분 목록</h2><div class="pot-list">' +
      (potData.pots.length
        ? potData.pots
            .map(
              (p) =>
                `<button class="pot-item" data-pot-edit="${esc(p.pot_id)}">
                  <img src="${esc(p.photo || potDefaultImage)}" alt="${esc(p.name)} 사진" /><span
                    ><strong>${esc(p.name)}</strong><small>${esc(p.variety)}</small></span
                  >
                </button>`
            )
            .join('')
        : '<p>등록된 화분이 없습니다. 새 화분을 등록해 주세요.</p>') +
      '</div><button class="action primary pot-add" data-pot-new>＋ 새 화분 등록하기</button>';
  if (potScreen === 'edit')
    body = `<h2>${p ? '화분 정보 수정' : '새 화분 등록'}</h2>
      <form id="pot-form" class="pot-form">
        <div class="form-grid">
          ${field('화분 이름', 'name', p?.name || '', 'text', 'required maxlength="50"')}<label
            class="field"
            >화분 사진 (선택)<input name="photo" type="file" accept="image/*" /><img
              id="pot-preview"
              class="pot-photo"
              src="${esc(p?.photo || potDefaultImage)}"
              alt="화분 사진 미리보기" /></label
          ><label class="field"
            >상추 품종<select name="variety" required>
              <option value="">품종을 선택하세요</option>
              ${potVarieties
                .map(
                  (v) => `<option value="${v}" ${p?.variety === v ? 'selected' : ''}>${v}</option>`
                )
                .join('')}
            </select></label
          >${field('재배 시작일', 'start_date', p?.start_date || '', 'date', 'required')}
        </div>
        <button class="action primary" type="submit">${p ? '저장하기' : '등록하기'}</button>
      </form>`;
  return `<div class="panel manage-panel">
    <div class="pot-head">
      <button class="action" ${back === 'home' ? 'data-page="home"' : `data-pot-screen="${back}"`}>
        ← 뒤로가기</button
      >${potScreen === 'edit' && p
        ? '<button class="action pot-delete" data-pot-delete>삭제</button>'
        : ''}
    </div>
    <div class="manage-body">
      ${body}
      <p id="pot-error" class="pot-error" role="alert">${esc(potReadError)}</p>
    </div>
  </div>`;
}

function readPotPhoto(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => resolve(reader.result);
      img.onerror = () => reject(Error('image'));
      img.src = reader.result;
    };
    reader.onerror = () => reject(Error('read'));
    reader.readAsDataURL(file);
  });
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.page === 'farm') {
    potScreen = 'list';
    potEditId = null;
  }
  if (b.hasAttribute('data-pot-screen')) {
    potScreen = b.dataset.potScreen;
    render();
  }
  if (b.hasAttribute('data-pot-new') || b.hasAttribute('data-pot-edit')) {
    potEditId = b.dataset.potEdit || null;
    potScreen = 'edit';
    render();
  }
  if (b.hasAttribute('data-pot-delete') && confirm('이 화분을 삭제할까요?')) {
    if (savePots(potData.pots.filter((p) => p.pot_id !== potEditId))) {
      potScreen = 'list';
      potEditId = null;
      render();
    }
  }
});
document.addEventListener('change', async (e) => {
  if (e.target.form?.id !== 'pot-form' || e.target.name !== 'photo') return;
  const input = e.target;
  const file = input.files[0];
  const form = input.form;
  form.potPhotoTask = (async () => {
    if (!file) {
      const p = potData.pots.find((p) => p.pot_id === potEditId);
      form.potPhoto = p?.photo || null;
      return true;
    }
    try {
      if (!file.type.startsWith('image/')) throw Error('type');
      const photo = await readPotPhoto(file);
      if (input.files[0] !== file) return false;
      form.potPhoto = photo;
      if (form.isConnected) {
        document.querySelector('#pot-preview').src = photo;
        potError('');
      }
      return true;
    } catch (e) {
      if (form.isConnected)
        potError('이미지를 읽을 수 없습니다. 사용 가능한 이미지 파일을 다시 선택해 주세요.');
      return false;
    }
  })();
});
document.addEventListener('submit', async (e) => {
  const f = e.target;
  if (f.id !== 'pot-form') return;
  e.preventDefault();
  if (f.potSaving) return;
  f.potSaving = true;
  try {
    if (f.potPhotoTask && !(await f.potPhotoTask)) return;
    if (!f.isConnected) return;
    const d = new FormData(f);
    const name = String(d.get('name')).trim();
    const variety = d.get('variety');
    const start = d.get('start_date');
    if (
      !f.reportValidity() ||
      !name ||
      !potVarieties.includes(variety) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(start)
    ) {
      potError('화분 이름, 상추 품종, 재배 시작일을 올바르게 입력해 주세요.');
      return;
    }
    const old = potData.pots.find((p) => p.pot_id === potEditId);
    let id = old?.pot_id;
    if (!id) {
      do {
        id =
          globalThis.crypto?.randomUUID?.() ||
          'pot-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
      } while (potData.pots.some((p) => p.pot_id === id));
    }
    const pot = {
      pot_id: id,
      name,
      photo: f.potPhoto === undefined ? old?.photo || null : f.potPhoto,
      variety,
      start_date: start
    };
    const pots = old
      ? potData.pots.map((p) => (p.pot_id === id ? pot : p))
      : [...potData.pots, pot];
    if (savePots(pots)) {
      potScreen = 'list';
      potEditId = null;
      render();
    }
  } finally {
    f.potSaving = false;
  }
});

function management() {
  return potManagement();
}

// 절약현황
const KAMIS = 1618;

function savingsOut() {
  const keys = ['electric', 'water', 'fertilizer', 'materials'];
  const c = db.comparison;
  const total = (k) => db.costs.filter((x) => x.category === k).reduce((a, x) => a + x.used, 0);
  const realCost = db.manualCost != null ? Number(db.manualCost) : autoCost();
  const grams = db.amount != null ? Number(db.amount) : autoGrams();
  const demo = db.amount == null && db.manualCost == null && !autoGrams() && !autoCost();
  const market = demo ? 28800 : Math.round((grams / 100) * KAMIS);
  const cost = demo ? 10400 : realCost;
  const net = market - cost;
  const neg = net < 0;
  const pct = market > 0 ? Math.round((Math.abs(net) / market) * 1000) / 10 : null;
  const money = (v) => Math.abs(v).toLocaleString('ko-KR') + '원';
  const sg = neg ? '−' : '+';
  const max = Math.max(market, cost, 1);
  const prev = keys.reduce((a, k) => a + Number(c[k]), 0);
  const comparable = !!c.name && Number(c.day) === farmDays();
  const pctText =
    pct === null
      ? '수확량을 기록하면 절감률을 볼 수 있어요'
      : neg
        ? `비용이 ${pct}% 더 들었어요`
        : `${pct}% 비용 절감`;
  return `<div class="sv-meta">
      ${demo
        ? '<span class="demo-dot"><i></i>예시 데이터 · 수확량과 비용을 등록하면 내 기록으로 바뀝니다</span>'
        : '<span><i></i>내 기록 기준</span>'}<span
        >KAMIS 소매가 100g당 ${KAMIS.toLocaleString('ko-KR')}원</span
      >
    </div>
    <div class="sv-banner">
      <h2><em>이번 재배</em> 누적 절약 금액 ${sg}${money(net)}</h2>
    </div>
    <div class="sv-cards">
      <div class="sv-card">
        <h3>시중 구매 예상가</h3>
        <span class="won">₩</span>
        <div class="num">${money(market)}</div>
        <small
          >KAMIS 100g당 ${KAMIS.toLocaleString('ko-KR')}원
          기준${!demo && !grams ? ' · 수확량 미등록' : ''}</small
        >
      </div>
      <div class="sv-card">
        <h3>가정 재배 운영비</h3>
        <span class="won">₩</span>
        <div class="num">${money(cost)}</div>
        <small>전력·수자원·소모품 포함 · 누적 누계 기준</small>
      </div>
      <div class="sv-card net ${neg ? 'neg' : ''}">
        <h3>순 절약 금액</h3>
        <div class="num">
          ${sg}${money(net)}${pct === null
            ? ''
            : `<span class="sv-tag">(${pct}% ${neg ? '초과' : '절감'})</span>`}
        </div>
        <small>시중 구매 예상가 − 가정 재배 운영비</small>
      </div>
    </div>
    <div class="sv-compare">
      <h3>⇄ 시중 구매 vs 가정 재배 비용 비교</h3>
      <div class="sv-row market">
        <div class="fill" style="width:${(market / max) * 100}%">
          <span>시중 마트 구매 시</span><span>${money(market)}</span>
        </div>
      </div>
      <div class="sv-row home">
        <div class="fill" style="width:${(cost / max) * 100}%">가정 직접 재배 시</div>
        <span class="amt">${money(cost)}</span
        ><b class="pct" ${neg ? 'style="color:#c0392b"' : ''}>${pctText}</b>
      </div>
      ${c.name
        ? `<p class="sv-prev">
            ${comparable
              ? `${esc(c.name)} 대비 ${won(Math.abs(prev - cost))} ${prev >= cost ? '적게 사용' : '추가 사용'}`
              : '지난 재배 비교는 재배 일차가 일치할 때 표시됩니다.'}
          </p>`
        : ''}
    </div>`;
}
const autoGrams = () => 0;
const autoCost = () =>
  ['electric', 'water', 'fertilizer', 'materials'].reduce(
    (a, k) => a + db.costs.filter((x) => x.category === k).reduce((b, x) => b + x.used, 0),
    0
  );

function savings() {
  const g = autoGrams();
  const c = autoCost();
  return `<div class="sv-wrap">
    <div class="sv-input">
      <div>
        <h3>🥬 내가 관리하는 상추 양</h3>
        <p>수확했거나 관리 중인 상추 양을 입력하면 시중에서 샀을 때의 가격과 비교해 줘요.</p>
      </div>
      <label class="field"
        >상추 양 (g)<input
          type="number"
          min="0"
          step="10"
          data-sv="amount"
          value="${db.amount ?? ''}"
          placeholder="${g ? '기록 합계 ' + g.toLocaleString('ko-KR') : '예: 1780'}" /></label
      ><label class="field"
        >실제 재배 비용 (원)<input
          type="number"
          min="0"
          step="100"
          data-sv="manualCost"
          value="${db.manualCost ?? ''}"
          placeholder="${c ? '기록 합계 ' + c.toLocaleString('ko-KR') : '예: 10400'}" /></label
      ><small
        >재배 비용을 비워두면 비용 등록의 이번 사용액 합계를 사용해요. 아무것도 입력하지 않으면 예시
        데이터가 보여요.</small
      >
    </div>
    <div id="sv-out" style="display:contents">${savingsOut()}</div>
  </div>`;
}

// 날씨와 화분 배치 추천
const varieties = {
  청치마: '잎이 넓고 부드러운 품종이에요. 잎이 겹치지 않도록 포기 사이를 넉넉히 두세요.',
  적치마: '앞열 창가 배치를 우선 추천해요. 안쪽 구역으로 옮기면 광량이 부족해질 수 있어요.',
  꽃상추: '잎 끝이 곱슬거려 서로 엉키기 쉬워요. 화분 간격을 지켜 통풍을 확보하세요.',
  로메인: '잎맥이 도톰하고 곧게 자라요. 배치 간격을 넓게 두고 웃자람을 확인하세요.'
};
const zones = [
  { id: 'A', name: '남향 창가', dli: 14.2, temp: 18 },
  { id: 'B', name: '보조등 구역', dli: 12.4, temp: 19 },
  { id: 'C', name: '실내 안쪽', dli: 5.8, temp: 21.5 }
];
let placeVariety = '';
const zoneScore = (z) =>
  Math.max(0, Math.round(100 - 5 * Math.abs(z.dli - 15) - 4 * Math.abs(z.temp - 17.5)));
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

function placement() {
  if (weatherState === 'idle') loadWeather();
  if (!placeVariety)
    placeVariety =
      Object.keys(varieties).find((v) => String(db.farm.variety).includes(v)) || '청치마';
  const sc = zones.map((z) => ({ ...z, score: zoneScore(z) }));
  const order = [...sc].sort((a, b) => b.score - a.score);
  const best = order[0];
  const lab = { first: '1순위', second: '2순위', bad: '비추천' };
  const rank = (z) => {
    const i = order.findIndex((o) => o.id === z.id);
    return z.score < 60 ? 'bad' : i === 0 ? 'first' : i === 1 ? 'second' : 'bad';
  };
  const pots = '<div class="pl-pots">' + '<i></i>'.repeat(7) + '<span>화분</span></div>';
  const svg = (p) => `<svg viewBox="0 0 24 24" aria-hidden="true">${p}</svg>`;
  const tips = [
    [
      svg(
        '<circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"/>'
      ),
      '채광 14~16 DLI'
    ],
    [
      svg('<path d="M10 4a2 2 0 014 0v9.5a4 4 0 11-4 0z"/><path d="M12 9v7"/>'),
      '적온 15~20℃ (웃자람·추대 예방)'
    ],
    [
      svg(
        '<rect x="2" y="8" width="20" height="8" rx="1" transform="rotate(-30 12 12)"/><path d="M8 11l1.5 1M11 9.5l1 1.7M14 8l1.5 1.3"/>'
      ),
      '화분 간격 15~20cm'
    ]
  ];
  return `<div class="pl-wrap">
    <div class="pl-top">
      <span class="pl-pill"
        >${best.score >= 60
          ? `✔ 1순위 추천 · ${best.name} 1열 (적합도 ${best.score}%)`
          : '권장 구역 없음 · 보조등 설치를 고려해 보세요'}</span
      >
    </div>
    <div class="pl-weather" id="pl-weather">${weatherCard()}</div>
    <div class="pl-grid">
      <div class="pl-card">
        <h3>실내 구역별 화분 배치도</h3>
        <div class="room">
          <div class="window">남향 창문</div>
          ${sc
            .map((z) => {
              const r = rank(z);
              return `<div class="pl-zone ${r}">
                <div class="pl-head">
                  <span class="pl-id">${z.id}</span>
                  <div class="pl-txt">
                    <b><em>${lab[r]}</em> ${z.name} · 적합도 ${z.score}%</b
                    ><small>DLI ${z.dli.toFixed(1)} · ${z.temp.toFixed(1)}℃</small>
                  </div>
                </div>
                ${r === 'first' ? pots : ''}
              </div>`;
            })
            .join('')}
        </div>
      </div>
      <div class="pl-card">
        <h3>배치 사유 및 관리 팁</h3>
        ${tips.map(([i, t]) => `<div class="pl-tip">${i}<span>${t}</span></div>`).join('')}
        <p class="pl-guide"><b>${placeVariety}</b> · ${varieties[placeVariety]}</p>
        <div class="pl-chips" role="group" aria-label="상추 품종 선택">
          ${Object.keys(varieties)
            .map(
              (v) =>
                `<button data-variety="${v}" aria-pressed="${v === placeVariety}">${v}</button>`
            )
            .join('')}
        </div>
        <p class="pl-note" style="margin-top:12px">
          구역별 광량·온도는 시연용 가상 데이터이며, 적합도는 권장 기준(14~16 DLI / 15~20℃)
          중앙값과의 차이로 계산합니다.
        </p>
      </div>
    </div>
  </div>`;
}

// 페이지 전환

function render() {
  const titles = {
    home: ['', '나의 작은 상추 농장, 오늘의 이야기를 만나보세요.'],
    environment: ['환경변수', '상추가 자라는 공간의 변화를 한눈에 확인하세요.'],
    growth: ['생육현황', '상단 촬영 이미지로 잎 면적을 분석하고 성장 추이를 확인하세요.'],
    savings: ['절약현황', '이번 재배 비용과 지난 재배 기록을 비교하세요.'],
    placement: [
      '화분 배치 추천',
      '실내 구역별 광량·온도를 상추 권장 기준과 비교해 놓을 위치를 추천해요.'
    ],
    farm: ['내 화분 관리', '화분을 등록하고 관리하세요.']
  };
  document.querySelector('#page-title').textContent = titles[current][0];
  document.querySelector('#page-description').textContent = titles[current][1];
  if (current === 'environment') loadEnvironment();
  if (current === 'home')
    content.innerHTML =
      banner() +
      '<div class="home-menu" aria-label="농장 주요 기능">' +
      [
        ['environment', '◫', '환경변수', '광량 · 습도 · 산도 · 수분', '환경 살펴보기'],
        ['growth', '♧', '생육현황', '이미지 기반 잎 면적 분석 · 성장 추이', '성장 확인하기'],
        ['savings', '◷', '절약현황', '재배 비용과 지난 기록 비교', '비용 확인하기'],
        ['placement', '▤', '화분 배치 추천', '구역별 광량 · 온도 적합도', '배치 확인하기']
      ]
        .map(
          ([id, icon, title, description, action]) =>
            `<button class="home-button" data-page="${id}">
              <span class="home-symbol" aria-hidden="true">${icon}</span><strong>${title}</strong>
              <p>${description}</p>
              <span class="home-link">${action} ↗</span>
            </button>`
        )
        .join('') +
      '</div>';
  if (current === 'farm') content.innerHTML = management();
  if (current === 'growth') loadGrowthPage(content);
  if (current === 'savings') content.innerHTML = savings();
  if (current === 'placement') content.innerHTML = placement();
}

// 기록 입력 창
const editor = document.querySelector('#editor');
let editorKind = 'cost';
document.querySelector('#editor-close').onclick = () => editor.close();
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

function openEditor(kind, id = null) {
  editorKind = kind;
  editId = id;
  const x = (kind === 'cost' ? db.costs : db.growth).find((x) => x.id === id) || {};
  document.querySelector('#editor-title').textContent =
    kind === 'cost' ? '비용 ' + (id ? '수정' : '등록') : '생육 기록 ' + (id ? '수정' : '추가');
  document.querySelector('#editor-body').innerHTML = `<form id="entry-form">
    <div class="form-grid">
      ${field('날짜', 'date', x.date || today(), 'date', 'required')}${kind === 'cost'
        ? `<label class="field"
              >구분<select name="stage">
                <option value="initial" ${x.stage === 'initial' ? 'selected' : ''}>
                  초기 투입
                </option>
                <option value="running" ${x.stage === 'running' ? 'selected' : ''}>
                  재배 중 추가
                </option>
              </select></label
            ><label class="field"
              >비용 분류<select name="category">
                ${Object.entries(categories)
                  .map(
                    ([k, v]) =>
                      `<option value="${k}" ${x.category === k ? 'selected' : ''}>${v}</option>`
                  )
                  .join('')}
              </select></label
            >${field('항목명', 'name', x.name || '', 'text', 'required maxlength="60"')}${field(
              '구매·지출 금액 (원)',
              'amount',
              x.amount ?? '',
              'number',
              'min="0" step="1" required'
            )}${field(
              '이번 재배 사용액 (원)',
              'used',
              x.used ?? 0,
              'number',
              'min="0" step="1" required'
            )}`
        : `${field('초장 (cm)', 'height', x.height ?? '', 'number', 'min="0" step="0.1" required')}${field('잎 수 (장)', 'leaves', x.leaves ?? '', 'number', 'min="0" step="1" required')}${field('수확량 (g)', 'harvest', x.harvest ?? 0, 'number', 'min="0" step="0.1" required')}<label class="field">사진 (선택 · 2MB 이하)<input name="photo" type="file" accept="image/jpeg,image/png,image/webp"></label>`}${field(
        '메모 (선택)',
        'memo',
        x.memo || '',
        'text',
        'maxlength="200"'
      )}
    </div>
    <p class="compact-note">
      ${kind === 'cost'
        ? '장비·시설은 절약액 계산에서 제외됩니다. 남은 재료는 구매액 전체가 아닌 이번에 사용한 금액만 입력하세요.'
        : '기존 사진은 새 사진을 선택하지 않으면 유지됩니다.'}
    </p>
    <p id="entry-error" role="alert" class="hint"></p>
    <button class="action primary">저장</button>
  </form>`;
  editor.showModal();
}

// 버튼과 입력 이벤트
document.addEventListener('click', (e) => {
  const nav = e.target.closest('[data-page]');
  const card = e.target.closest('[data-metric]');
  const p = e.target.closest('[data-period]');
  if (nav) {
    current = nav.dataset.page;
    render();
  }
  if (card) {
    selected = Number(card.dataset.metric);
    period = '일';
    renderDetail();
    dialog.showModal();
  }
  if (p) {
    period = p.dataset.period;
    renderDetail();
    document.querySelector(`[data-period="${period}"]`).focus();
  }
});
document.querySelector('.close').onclick = () => dialog.close();
dialog.addEventListener('click', (e) => {
  if (e.target === dialog) {
    const r = dialog.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
      dialog.close();
  }
});
document.addEventListener('click', (e) => {
  const v = e.target.closest('[data-variety]');
  if (v) {
    placeVariety = v.dataset.variety;
    render();
  }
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
document.addEventListener('input', (e) => {
  const t = e.target;
  const k = t.dataset && t.dataset.sv;
  if (!k) return;
  db[k] = t.value === '' ? null : Math.max(0, Number(t.value) || 0);
  persist();
  document.querySelector('#sv-out').innerHTML = savingsOut();
});
document.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.tab) {
    managementTab = b.dataset.tab;
    render();
  }
  if (b.dataset.new) openEditor(b.dataset.new);
  for (const kind of ['cost', 'growth']) {
    const key = kind === 'cost' ? 'costs' : 'growth';
    const edit = b.dataset[kind === 'cost' ? 'editCost' : 'editGrowth'];
    const del = b.dataset[kind === 'cost' ? 'deleteCost' : 'deleteGrowth'];
    if (edit) openEditor(kind, edit);
    if (del && confirm('이 기록을 삭제할까요?')) {
      db[key] = db[key].filter((x) => x.id !== del);
      persist();
      render();
    }
  }
});
document.addEventListener('submit', async (e) => {
  const f = e.target;
  if (!['farm-form', 'comparison-form', 'entry-form'].includes(f.id)) return;
  e.preventDefault();
  const d = Object.fromEntries(new FormData(f));
  if (f.id === 'farm-form') {
    db.farm = { ...db.farm, ...d };
    persist();
    render();
    feedback(
      storageOK
        ? '농장 정보를 저장했습니다.'
        : '저장 공간을 사용할 수 없어 새로고침하면 변경 내용이 사라집니다.'
    );
    return;
  }
  if (f.id === 'comparison-form') {
    for (const k of [
      'day',
      'electric',
      'water',
      'fertilizer',
      'materials',
      'electricRate',
      'waterRate'
    ])
      d[k] = Number(d[k]);
    db.comparison = d;
    persist();
    render();
    feedback(storageOK ? '비교 기준을 저장했습니다.' : '이 브라우저에 저장할 수 없습니다.');
    return;
  }
  const key = editorKind === 'cost' ? 'costs' : 'growth';
  d.id = editId || String(Date.now()) + Math.random().toString(36).slice(2);
  if (editorKind === 'cost') {
    d.amount = Number(d.amount);
    d.used = Number(d.used);
    if (d.used > d.amount) {
      document.querySelector('#entry-error').textContent =
        '이번 사용액은 구매·지출 금액보다 클 수 없습니다.';
      return;
    }
  } else {
    for (const k of ['height', 'leaves', 'harvest']) d[k] = Number(d[k]);
    const file = d.photo;
    d.photo = db.growth.find((x) => x.id === editId)?.photo || '';
    if (file && file.size) {
      if (
        file.size > 2 * 1024 * 1024 ||
        !['image/jpeg', 'image/png', 'image/webp'].includes(file.type)
      ) {
        document.querySelector('#entry-error').textContent =
          '2MB 이하의 JPG, PNG, WebP 사진을 선택하세요.';
        return;
      }
      d.photo = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
    }
  }
  const idx = db[key].findIndex((x) => x.id === editId);
  if (idx < 0) db[key].push(d);
  else db[key][idx] = d;
  persist();
  editor.close();
  render();
  feedback(
    storageOK
      ? '기록을 저장했습니다.'
      : '브라우저 저장에 실패했습니다. 사진 크기나 저장 공간을 확인하세요. 새로고침하면 변경 내용이 사라질 수 있습니다.'
  );
});

// 탭이 열려 있는 동안 서버와 연결을 유지합니다.
function trackDashboardTab() {
  let connection;
  window.addEventListener('pageshow', () => {
    connection = new EventSource('/api/dashboard-connection');
  });
  window.addEventListener('pagehide', () => {
    connection?.close();
  });
}

// 첫 화면 표시
document.querySelector('#clock').textContent = '시연 화면 · 실제 측정 시각 없음';
render();
if (location.hostname === '127.0.0.1' || location.hostname === 'localhost') trackDashboardTab();
