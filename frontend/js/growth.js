const leafAreaFormat = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 0 });
const leafAreaChangeFormat = new Intl.NumberFormat('ko-KR', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
  signDisplay: 'exceptZero'
});

// 결측값과 한 시간보다 긴 공백을 기준으로 선을 나눕니다.
function leafSeriesPath(records, timeX, areaY) {
  const commands = [];
  let previousTime = null;
  for (const record of records) {
    if (!Number.isFinite(record.area_cm2)) {
      previousTime = null;
      continue;
    }
    const command = previousTime !== null && record.time - previousTime <= 3_600_000 ? 'L' : 'M';
    commands.push(`${command}${timeX(record.time)},${areaY(record.area_cm2)}`);
    previousTime = record.time;
  }

  return commands.join(' ');
}

// 가로축은 날짜를 표시하고 점은 시간별 측정값을 표시합니다.
function leafChart(history) {
  if (!history.length) return '<p class="hint">표시할 재배 기간이 없습니다.</p>';
  const timeOf = (timestamp) => Date.parse(timestamp + 'Z');
  const records = history.map((record) => ({ ...record, time: timeOf(record.timestamp) }));
  const measurements = records.filter(({ area_cm2 }) => Number.isFinite(area_cm2));

  const hour = 3_600_000;
  const width = 560;
  const height = 344;
  const left = 46;
  const right = width - 16;
  const top = 25;
  const bottom = height - 30;
  const first = records[0].time;
  const last = records[records.length - 1].time;
  const duration = Math.max(last - first, hour);
  const peak = Math.max(...records.map(({ area_cm2, normal_max_cm2 }) =>
    Math.max(area_cm2 ?? 0, normal_max_cm2 ?? 0)
  ));
  const gridStep = Math.max(10, Math.ceil(peak / 40) * 10);
  const timeX = (time) => left + ((time - first) / duration) * (right - left);
  const areaY = (area) => bottom - (area / (4 * gridStep)) * (bottom - top);

  const areaGrid = [0, 1, 2, 3, 4].map((index) => {
    const area = index * gridStep;
    const y = areaY(area);
    return `
      <line x1="${left}" x2="${right}" y1="${y}" y2="${y}" stroke="#e3e6df"/>
      <text x="${left - 8}" y="${y + 4}" text-anchor="end">${leafAreaFormat.format(area)}</text>
    `;
  });
  const dates = [...new Set(history.map(({ timestamp }) => timestamp.slice(0, 10)))];
  const dayStep = Math.ceil(dates.length / 7);
  const dateGrid = dates.filter((_, index) => index % dayStep === 0).map((date) => {
    const midnight = timeOf(date + 'T00:00:00');
    const startOfDay = Math.max(first, midnight);
    const endOfDay = Math.min(last, midnight + 24 * hour);
    const x = timeX(startOfDay);
    const labelX = timeX((startOfDay + endOfDay) / 2);
    return `
      <line x1="${x}" x2="${x}" y1="${top}" y2="${bottom}" stroke="#eef0ea"/>
      <text x="${labelX}" y="${bottom + 21}" text-anchor="middle">${date.slice(5)}</text>
    `;
  });

  const measuredPath = leafSeriesPath(records, timeX, areaY);
  const bounds = records.filter(({ normal_min_cm2, normal_max_cm2 }) =>
    Number.isFinite(normal_min_cm2) && Number.isFinite(normal_max_cm2)
  );
  const lower = bounds.map(({ time, normal_min_cm2 }) => `${timeX(time)},${areaY(normal_min_cm2)}`);
  const upper = bounds.map(({ time, normal_max_cm2 }) => `${timeX(time)},${areaY(normal_max_cm2)}`);
  const band = upper.concat(lower.slice().reverse()).join(' ');
  const points = measurements.map(({ timestamp, time, area_cm2: area }) => `
      <circle class="gr-measurement" cx="${timeX(time)}" cy="${areaY(area)}" r="2.6" fill="#14502f">
        <title>${esc(timestamp.replace('T', ' ').slice(0, 16))} · 약 ${leafAreaFormat.format(area)} cm²</title>
      </circle>`);

  return `
    <svg viewBox="0 0 ${width} ${height}" role="img" aria-label="시간별 잎 투영 면적 변화 추이">
      <text x="${left}" y="17">잎 면적 (cm²)</text>
      <polygon class="gr-normal-area" points="${band}" fill="#dcebcf"/>
      ${areaGrid.join('')}
      ${dateGrid.join('')}
      <polyline class="gr-normal-line" points="${lower.join(' ')}" fill="none" stroke="#80a775" stroke-dasharray="5 4"/>
      <polyline class="gr-normal-line" points="${upper.join(' ')}" fill="none" stroke="#80a775" stroke-dasharray="5 4"/>
      <path class="gr-measured-line" d="${measuredPath}" fill="none" stroke="#14502f" stroke-width="2.4"/>
      ${points.join('')}
    </svg>
  `;
}

function growthPage({ image, preview_url: previewUrl, history }) {
  const captureTime = image.timestamp.replace('T', ' ').slice(0, 16);
  const area = image.area_cm2 === null ? '측정 불가' : `약 ${leafAreaFormat.format(image.area_cm2)} cm²`;
  const hasDailyChange = Number.isFinite(image.daily_area_change_cm2);
  const dailyChange = hasDailyChange
    ? `${leafAreaChangeFormat.format(image.daily_area_change_cm2)} cm²`
    : '기록 부족';
  const isNormal = image.status === '정상 성장';
  const hasNormalRange = history.some(({ normal_max_cm2 }) => Number.isFinite(normal_max_cm2));
  const photo = previewUrl
    ? `<div class="gr-photo">
        <img src="${esc(previewUrl)}" alt="상추 원본 사진, 잎 마스크, 검출 영역 비교">
      </div>`
    : '<p class="hint">해당 시각의 사진이 없습니다.</p>';

  return `
    <div class="gr-alert${isNormal ? ' gr-alert-normal' : ''}" role="status">
      <span class="gr-alert-icon" aria-hidden="true">${isNormal ? '✓' : '!'}</span>
      <strong>${esc(image.status)}</strong>
      <span class="gr-alert-message">${esc(image.message)}</span>
    </div>
    <div class="gr-grid">
      <div class="pl-card">
        <h3>이미지 기반 잎 면적 분석</h3>
        <p class="hint">촬영 시각 ${esc(captureTime)}</p>
        ${photo}
        <div class="gr-stats">
          <div>추정 잎 면적<b>${area}</b></div>
          <div>전일 대비<b class="${hasDailyChange ? 'gr-daily-change' : ''}">${dailyChange}</b></div>
        </div>
      </div>
      <div class="pl-card gr-chart-card">
        <h3>일자별 잎 면적 변화 추이</h3>
        <div class="gr-legend">
          <span><i class="gr-key-measured" aria-hidden="true"></i>시간별 잎 면적</span>
          ${hasNormalRange
            ? '<span><i class="gr-key-normal" aria-hidden="true"></i>최적 성장 범위</span>'
            : ''}
        </div>
        <div class="gr-chart">${leafChart(history)}</div>
      </div>
    </div>`;
}

// 생육현황에 들어올 때 Python 분석 결과를 요청합니다.
async function loadGrowthPage(container) {
  const page = document.createElement('section');
  page.className = 'gr-wrap';
  page.innerHTML = '<p class="panel" role="status">잎 면적 분석 결과를 불러오는 중입니다.</p>';
  container.replaceChildren(page);

  try {
    const response = await fetch('/api/growth', { cache: 'no-store' });
    if (!response.ok) throw new Error('생육 결과 조회 실패');
    page.innerHTML = growthPage(await response.json());
  } catch {
    page.innerHTML = `
      <p class="panel" role="alert">
        생육 결과를 불러올 수 없습니다. Python 서버와 이미지 데이터를 확인해 주세요.
      </p>
    `;
  }
}
