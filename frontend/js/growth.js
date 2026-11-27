// 생육현황 예시 데이터와 화면
const growthDays = [1, 3, 5, 7, 9, 11, 13, 15, 17, 19, 21];
const normalAreas = [55, 68, 81, 94, 107, 122, 139, 160, 182, 191, 200];
const potAreas = { 13: 139, 15: 150, 17: 162, 19: 118, 21: 93 };
const leafMeasurement = { area: 184.5, delta: 11.2 };
const leafPhoto = './frontend/images/lettuce-preview.jpg';

function leafChart() {
  const width = 560;
  const height = 330;
  const left = 52;
  const right = 14;
  const top = 12;
  const bottom = 46;
  const plotWidth = width - left - right;
  const plotHeight = height - top - bottom;
  const dayX = (day) => left + ((day - 1) / 20) * plotWidth;
  const areaY = (area) => top + plotHeight - (area / 250) * plotHeight;
  const point = (day, area) => `${dayX(day)},${areaY(area)}`;
  const rangeLow = growthDays.map((day, index) => point(day, normalAreas[index] * 0.72));
  const rangeHigh = growthDays.map((day, index) => point(day, normalAreas[index] * 1.22));
  const band = rangeHigh.concat(rangeLow.reverse()).join(' ');
  const normalLine = growthDays.map((day, index) => point(day, normalAreas[index])).join(' ');
  const potLine = growthDays
    .filter((day) => potAreas[day] != null)
    .map((day) => point(day, potAreas[day]))
    .join(' ');
  const areaGrid = [0, 50, 100, 150, 200, 250].map((area) => {
    const y = areaY(area);
    return `
      <line x1="${left}" x2="${width - right}" y1="${y}" y2="${y}" stroke="#e3e6df"/>
      <text x="${left - 8}" y="${y + 4}" text-anchor="end">${area}</text>
    `;
  });
  const dayGrid = growthDays.map((day) => {
    const x = dayX(day);
    return `
      <line x1="${x}" x2="${x}" y1="${top}" y2="${top + plotHeight}" stroke="#eef0ea"/>
      <text x="${x}" y="${top + plotHeight + 18}" text-anchor="middle">${day}</text>
    `;
  });
  return `
    <svg viewBox="0 0 ${width} ${height}" role="img"
         aria-label="일자별 잎 면적 변화 추이: 정상 성장과 3번 화분 이탈">
      ${areaGrid.join('')}
      ${dayGrid.join('')}
      <polygon points="${band}" fill="#cfe8c8" opacity=".75"/>
      <polyline points="${normalLine}" fill="none" stroke="#14502f" stroke-width="2.6"/>
      <polyline points="${potLine}" fill="none" stroke="#e8672a" stroke-width="2.4" stroke-dasharray="6 5"/>
      <text x="${dayX(21)}" y="${areaY(potAreas[21]) + 30}" text-anchor="end"
            style="fill:#e8672a;font-weight:700">3번 화분 이탈</text>
      <text x="${left + plotWidth / 2}" y="${height - 4}" text-anchor="middle">일자</text>
      <text transform="rotate(-90)" x="${-(top + plotHeight / 2)}" y="14"
            text-anchor="middle">잎 면적 (cm²)</text>
    </svg>
  `;
}

function growthPage() {
  const firstSlowDay = growthDays.find(
    (d, i) => potAreas[d] != null && potAreas[d] < normalAreas[i] * 0.72
  );
  const up = leafMeasurement.delta >= 0;
  return `<div class="gr-wrap">
    ${firstSlowDay
      ? `<div class="gr-alert" role="alert">
          <span>!</span>생장 이상 알림 · 3번 화분 성장 둔화 감지
          <small>(${firstSlowDay}일차부터 권장 범위 이탈)</small>
        </div>`
      : ''}
    <div class="sv-meta">
      <span class="demo-dot"><i></i>예시 데이터 · 카메라 연결 전</span>
    </div>
    <div class="gr-grid">
      <div class="pl-card">
        <h3>🌿 이미지 기반 잎 면적 분석</h3>
        <div class="gr-photo">
          <img src="${leafPhoto}" alt="위에서 촬영한 상추 화분, 잎 영역 외곽선 표시">
          <span class="gr-bubble">추정 면적 ${leafMeasurement.area} cm²</span>
        </div>
        <div class="gr-stats">
          <div>현재 잎 면적<b>${leafMeasurement.area} cm²</b></div>
          <div>
            전일 대비<b class="${up ? 'up' : 'down'}">${up ? '+' : '−'}${Math.abs(leafMeasurement.delta)} cm²</b>
          </div>
        </div>
      </div>
      <div class="pl-card">
        <h3>일자별 잎 면적 변화 추이</h3>
        <div class="gr-legend">
          <span><i class="band"></i>최적 성장 범위</span>
          <span><i class="ln"></i>정상 성장</span>
          <span><i class="ln dash"></i>3번 화분 이탈</span>
        </div>
        <div class="gr-chart">${leafChart()}</div>
      </div>
    </div>
  </div>`;
}
