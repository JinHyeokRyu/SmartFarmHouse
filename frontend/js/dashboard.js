// 화면 상태와 저장된 농장 정보
let current = 'home';
const content = document.querySelector('#content');
const farm = { variety: '청치마 상추', start: '' };

try {
  const savedFarm = JSON.parse(localStorage.getItem('lettuce-farm-v2'))?.farm;
  farm.variety = savedFarm?.variety ?? farm.variety;
  farm.start = savedFarm?.start ?? farm.start;
} catch {
  // 저장된 농장 정보가 없으면 기본값 사용
}

const esc = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  );
function farmDays() {
  return farm.start
    ? Math.max(
        1,
        Math.floor(
          (new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate()) -
            new Date(farm.start + 'T00:00:00')) /
            86400000
        ) + 1
      )
    : null;
}

function banner() {
  const days = farmDays();
  return `<div class="banner">
    <span class="leaf">🌿</span>
    <div>
      <strong>${esc(farm.variety)}${days ? ' · 재배 ' + days + '일째' : ''}</strong>
      <p hidden></p>
    </div>
  </div>`;
}

// 메인 화면에 시연 시각과 생육 단계 표시
async function loadFarmBanner(info) {
  try {
    const response = await fetch('/api/environment', { cache: 'no-store' });
    if (!response.ok) return;
    const data = await response.json();
    const stage = data.stage ? ` · ${data.stage} ${data.cultivation_day}일차` : '';
    info.textContent = `기준 시각 ${sensorTime(data.as_of)}${stage}`;
    info.hidden = false;
  } catch {
    // 조회 실패 시 기존 농장 정보 표시
  }
}

// 페이지 전환

function render() {
  const titles = {
    home: ['', '나의 작은 상추 농장, 오늘의 이야기를 만나보세요.'],
    environment: ['환경변수', '상추가 자라는 공간의 변화를 한눈에 확인하세요.'],
    growth: ['생육현황', '상단 촬영 이미지로 잎 면적을 분석하고 성장 추이를 확인하세요.'],
    savings: ['상추 가치', '선택한 기간 동안 상추가 얼마나 자랐는지 확인하세요.'],
    placement: [
      '화분 배치 추천',
      '실내 구역별 광량·온도를 상추 권장 기준과 비교해 놓을 위치를 추천해요.'
    ]
  };
  document.querySelector('#page-title').textContent = titles[current][0];
  document.querySelector('#page-description').textContent = titles[current][1];
  if (current === 'environment') loadEnvironmentPage(content);
  if (current === 'home') {
    content.innerHTML =
      banner() +
      '<div class="home-menu" aria-label="농장 주요 기능">' +
      [
        ['environment', '◫', '환경변수', '광량 · 습도 · 산도 · 수분', '환경 살펴보기'],
        ['growth', '♧', '생육현황', '이미지 기반 잎 면적 분석 · 성장 추이', '성장 확인하기'],
        ['savings', '◷', '상추 가치', '기간별 성장량과 상추의 추정 가치', '가치 확인하기'],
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
    loadFarmBanner(content.querySelector('.banner p'));
  }
  if (current === 'growth') loadGrowthPage(content);
  if (current === 'savings') loadLettuceValuePage(content);
  if (current === 'placement') loadPlacementPage(content, farm.variety);
}

// 메뉴 선택
document.addEventListener('click', (e) => {
  const nav = e.target.closest('[data-page]');
  if (nav) {
    current = nav.dataset.page;
    render();
  }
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
render();
if (location.hostname === '127.0.0.1' || location.hostname === 'localhost') trackDashboardTab();
