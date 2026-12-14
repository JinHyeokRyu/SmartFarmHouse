const environmentMetrics = [
  { key: 'dli', name: '하루 누적광량', unit: 'mol/m²/day', color: '#b79647' },
  { key: 'humidity', name: '상대습도', unit: '%', color: '#559a9a' },
  { key: 'soil_ph', name: '토양 산도', unit: 'pH', color: '#9b85b2' },
  { key: 'soil_moisture', name: '토양 수분', unit: '% VWC', color: '#6a9670' }
];
const environmentPeriods = { last_12h: '12시간', day: '일', week: '주', month: '월' };
const sensorFormat = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 2 });
const environmentDetail = document.querySelector('#detail');

function sensorValue(value) {
  return Number.isFinite(value) ? sensorFormat.format(value) : '—';
}

function sensorTime(timestamp) {
  return timestamp.replace('T', ' ').slice(0, 16);
}

function targetLabel(metric, reference) {
  if (metric.key === 'dli') return `목표치: ${reference.dli_target} ${metric.unit}`;
  const [min, max] = reference.ranges[metric.key];
  return `적정 범위: ${min}~${max} ${metric.unit}`;
}

function referenceLegend(metric, label) {
  const style = metric.key === 'dli' ? 'env-target-key' : 'env-range-key';
  return `<span class="${style}" aria-hidden="true"></span>${label}`;
}

function chartReferences(metric, series) {
  const bands = [];
  for (const { start, end, reference } of series.bands) {
    const [min, max] = metric.key === 'dli'
      ? [reference.dli_target, reference.dli_target] : reference.ranges[metric.key];
    const label = targetLabel(metric, reference);
    const previous = bands.at(-1);
    if (previous && previous.end === start && previous.label === label) previous.end = end;
    else bands.push({ start, end, min, max, label });
  }
  return bands;
}

// 엑셀의 현지 시각을 브라우저 시간대와 관계없이 같은 축에 표시합니다.
function environmentChart(metric, series, bands, byDay, large = false) {
  const isDli = metric.key === 'dli';
  const asMillis = (stamp) => Date.parse(stamp + 'Z');
  const start = asMillis(series.start);
  const end = asMillis(series.end);
  const day = 86_400_000;
  const axisEnd = byDay ? end + day : end;
  const points = series.records.filter((row) => Number.isFinite(row[metric.key]));

  const width = 720;
  const height = large ? 290 : 100;
  const left = large ? 48 : 3;
  const right = width - (large ? 18 : 3);
  const top = 10;
  const bottom = height - (large ? 32 : 7);
  const values = points.map((row) => row[metric.key]);
  const bounds = bands.flatMap(({ min, max }) => [min, max]);
  if (!values.length && !bounds.length) return '<p class="hint">이 기간에 표시할 값이 없습니다.</p>';
  const min = Math.min(...bounds, ...values);
  const max = Math.max(...bounds, ...values);
  const pad = Math.max((max - min) * 0.1, metric.key === 'soil_ph' ? 0.03 : 0.1);
  const low = isDli ? 0 : Math.max(0, min - pad);
  const high = max + pad;
  const x = (t) => left + (t - start) / Math.max(axisEnd - start, 1) * (right - left);
  const pointX = (t) => x(byDay ? t + day / 2 : t);
  const y = (v) => bottom - (v - low) / (high - low) * (bottom - top);

  const grid = [0, 1, 2, 3].map((step) => {
    const value = low + (high - low) * step / 3;
    const at = y(value);
    const label = large ? `<text x="${left - 8}" y="${at + 4}" text-anchor="end">${sensorValue(value)}</text>` : '';
    return `<line x1="${left}" x2="${right}" y1="${at}" y2="${at}" stroke="#edf0e9"/>${label}`;
  });

  // 결측 구간과 자정에 초기화되는 누적광량은 선을 이어 그리지 않습니다.
  const groups = [];
  const interval = byDay ? 86_400_000 : 600_000;
  let previous;
  for (const row of points) {
    const t = asMillis(row.timestamp);
    const midnightReset = !byDay && isDli && previous &&
      previous.timestamp.slice(0, 10) !== row.timestamp.slice(0, 10);
    if (!previous || t - asMillis(previous.timestamp) > interval || midnightReset) groups.push([]);
    groups.at(-1).push({ x: pointX(t), y: y(row[metric.key]), row });
    previous = row;
  }
  const gradientId = `env-${metric.key}-${large ? 'detail' : 'card'}-fill`;
  const lines = groups.map((group) => {
    const path = group.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(' ');
    const firstX = group[0].x;
    const lastX = group.at(-1).x;
    const fill = isDli && group.length > 1
      ? `<polygon points="${firstX},${bottom} ${path} ${lastX},${bottom}" fill="url(#${gradientId})"/>`
      : '';
    const dots = large || group.length === 1 ? group.map(({ x, y, row }) =>
      `<circle cx="${x}" cy="${y}" r="${group.length === 1 ? 3 : 4}" fill="${group.length === 1 ? metric.color : 'transparent'}">
        <title>${byDay ? row.timestamp.slice(0, 10) : sensorTime(row.timestamp)} · ${sensorValue(row[metric.key])} ${metric.unit}</title>
      </circle>`).join('') : '';
    return `${fill}<polyline points="${path}" fill="none" stroke="${metric.color}" stroke-width="2.5" vector-effect="non-scaling-stroke"/>
      ${dots}`;
  });

  const ticks = start === end ? [start] : [start, (start + end) / 2, end];
  const labels = ticks.map((t) => new Date(t).toISOString().slice(byDay ? 5 : 11, byDay ? 10 : 16));
  const axis = large ? ticks.map((t, i) =>
    `<text x="${pointX(t)}" y="${height - 8}" text-anchor="${['start', 'middle', 'end'][i]}">${labels[i]}</text>`
  ).join('') : '';
  const shaded = bands.map((band) => {
    const x1 = x(asMillis(band.start));
    const x2 = x(asMillis(band.end));
    const upper = y(band.max);
    const lower = y(band.min);
    if (isDli) return `<line x1="${x1}" x2="${x2}" y1="${upper}" y2="${upper}" class="env-target-line"
        stroke-dasharray="5 4" vector-effect="non-scaling-stroke"><title>${band.label}</title></line>`;
    return `<g><title>${band.label}</title>
      <rect x="${x1}" y="${upper}" width="${x2 - x1}" height="${lower - upper}" class="env-range-fill"/>
      <path d="M${x1},${upper} H${x2} M${x1},${lower} H${x2}" fill="none" class="env-range-line"
        stroke-dasharray="5 4" vector-effect="non-scaling-stroke"/></g>`;
  });
  const gradient = isDli ? `<defs><linearGradient id="${gradientId}" x1="0" y1="0" x2="0" y2="1">
    <stop stop-color="${metric.color}" stop-opacity=".18"/><stop offset="1" stop-color="${metric.color}" stop-opacity="0"/>
  </linearGradient></defs>` : '';
  const description = bands.length ? (isDli ? '과 생육 단계별 목표치' : '과 생육 단계별 적정 범위') : '';
  return `<svg class="${large ? 'large-chart' : 'chart'}" viewBox="0 0 ${width} ${height}"
      preserveAspectRatio="${large ? 'xMidYMid meet' : 'none'}" role="img" aria-label="${metric.name} 측정값${description}">
    ${gradient}
    ${shaded.join('')}${grid.join('')}
    ${lines.join('')}${axis}
  </svg>${large ? '' : `<div class="axis">${labels.map((label) => `<span>${label}</span>`).join('')}</div>`}
  ${points.length ? '' : '<p class="hint">이 기간에 표시할 값이 없습니다.</p>'}`;
}

function environmentCard(metric, data) {
  const latest = data.day.records.at(-1);
  const status = data.statuses[metric.key]?.label;
  const badge = status ? `<span class="badge" data-status="${status}">${status}</span>` : '';
  const label = data.reference ? referenceLegend(metric, targetLabel(metric, data.reference)) : '재배 기간 밖';
  return `<button class="card" data-metric="${metric.key}" aria-label="${metric.name} · ${status ? status + ' · ' : ''}확대 차트 열기">
    <div class="card-head"><span class="label">${metric.name}</span>${badge}</div>
    <div class="value">${sensorValue(latest?.[metric.key])}<span class="unit">${metric.unit}</span></div>
    <div class="hint">${label}</div>
    ${environmentChart(metric, data.day, chartReferences(metric, data.day), false)}
    <div class="card-foot"><span>${latest ? sensorTime(latest.timestamp) : '당일 기록 없음'}</span><span>확대 보기 ↗</span></div>
  </button>`;
}

function showEnvironmentDetail(metric, data, period = 'day') {
  const latest = data.day.records.at(-1);
  const series = data[period];
  const byDay = period === 'week' || period === 'month';
  const bands = chartReferences(metric, series);
  const range = byDay ? (stamp) => stamp.slice(0, 10) : sensorTime;
  const kind = byDay ? (metric.key === 'dli' ? '날짜별 누적광량' : '날짜별 평균') : '10분 간격';
  const modal = environmentDetail;
  modal.querySelector('#modal-title').textContent = metric.name;
  modal.querySelector('#modal-value').innerHTML = `${sensorValue(latest?.[metric.key])}
    <span class="unit">${metric.unit} · ${latest ? sensorTime(latest.timestamp) : '당일 기록 없음'}</span>`;
  const status = data.statuses[metric.key];
  const statusText = modal.querySelector('#metric-status');
  statusText.hidden = !status;
  statusText.textContent = status ? `${status.label} · ${status.reason}` : '';
  modal.querySelector('#chart-range').textContent = `${range(series.start)} ~ ${range(series.end)} · ${kind}` +
    (byDay ? ' · 오늘은 기준 시각까지 집계' : '');
  modal.querySelector('#expanded-chart').innerHTML = environmentChart(metric, series, bands, byDay, true);
  const labels = [...new Set(bands.map((band) => band.label))];
  modal.querySelector('#legend').innerHTML = `<span class="dot" style="background:${metric.color}"></span>
    ${metric.name} (${metric.unit})${labels.map((label) => '<br>' + referenceLegend(metric, label)).join('')}`;

  const periods = modal.querySelector('.periods');
  periods.innerHTML = Object.entries(environmentPeriods).map(([key, label]) =>
    `<button data-period="${key}" class="${key === period ? 'selected' : ''}" aria-pressed="${key === period}">${label}</button>`
  ).join('');
  periods.onclick = (event) => {
    const button = event.target.closest('[data-period]');
    if (!button) return;
    showEnvironmentDetail(metric, data, button.dataset.period);
    periods.querySelector('.selected').focus();
  };
  if (!modal.open) modal.showModal();
}

environmentDetail.querySelector('.close').addEventListener('click', () => environmentDetail.close());
environmentDetail.addEventListener('click', (event) => {
  if (event.target !== environmentDetail) return;
  const bounds = environmentDetail.getBoundingClientRect();
  if (event.clientX < bounds.left || event.clientX > bounds.right ||
      event.clientY < bounds.top || event.clientY > bounds.bottom) {
    environmentDetail.close();
  }
});

// 환경변수 메뉴를 열면 Python에서 해당 시연 시각의 기록을 받습니다.
async function loadEnvironmentPage(container) {
  const page = document.createElement('section');
  page.className = 'env-page';
  page.innerHTML = '<p class="panel" role="status">환경 기록을 불러오는 중입니다.</p>';
  container.replaceChildren(page);
  try {
    const response = await fetch('/api/environment', { cache: 'no-store' });
    if (!response.ok) throw new Error('환경 기록 조회 실패');
    const data = await response.json();
    page.innerHTML = `<div class="grid env-grid">${environmentMetrics.map((m) => environmentCard(m, data)).join('')}</div>`;
    page.onclick = (event) => {
      const card = event.target.closest('[data-metric]');
      if (card) showEnvironmentDetail(environmentMetrics.find((m) => m.key === card.dataset.metric), data);
    };
  } catch {
    page.innerHTML = '<p class="panel" role="alert">환경 기록을 불러올 수 없습니다. Python 서버와 data/Environment_Data.xlsx 파일을 확인해 주세요.</p>';
  }
}
