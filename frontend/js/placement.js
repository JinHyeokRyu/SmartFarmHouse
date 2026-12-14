const placementVarieties = ['청치마', '적치마', '꽃상추', '로메인'];
let placeVariety = '';
let weatherLocation = { name: '서울', lat: 37.5665, lon: 126.978 };
let weatherRequest;

// 선택한 위치의 날씨와 날씨 카드 가져오기
async function fetchPlacementWeather() {
  try {
    const params = new URLSearchParams(weatherLocation);
    const response = await fetch(`/api/weather?${params}`, { cache: 'no-store' });
    if (response.ok) return await response.json();
  } catch (error) {
    console.error('날씨 API 오류:', error);
  }
  return null;
}

async function loadPythonPlacement(page, weather, signal) {
  const target = page.querySelector('#pl-placement-content');

  try {
    const params = new URLSearchParams({ variety: placeVariety || '청치마' });
    // 날씨 카드와 동일한 입력값으로 배치 순위 조회
    if (weather) {
      params.set('rad', weather.rad ?? 14);
      params.set('max', weather.max);
      params.set('min', weather.min);
    }
    const response = await fetch(`/api/placement?${params}`, { signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const result = await response.json();
    if (!page.isConnected || signal.aborted) return;

    const tips = [
      ['<circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"/>', '채광 14~16 DLI'],
      ['<path d="M10 4a2 2 0 014 0v9.5a4 4 0 11-4 0z"/><path d="M12 9v7"/>', '적온 15~20℃ (웃자람·추대 예방)'],
      ['<rect x="2" y="8" width="20" height="8" rx="1" transform="rotate(-30 12 12)"/><path d="M8 11l1.5 1M11 9.5l1 1.7M14 8l1.5 1.3"/>', '화분 간격 15~20cm']
    ];
    const svg = (path) => `<svg viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;
    const pots = '<div class="pl-pots">' + '<i></i>'.repeat(7) + '<span>화분</span></div>';

    page.querySelector('#pl-recommendation').textContent = result.recommendation;
    target.innerHTML = `
      <div class="pl-card">
        <h3>실내 구역별 화분 배치도</h3>
        <div class="room">
          <div class="window">남향 창문</div>
          ${result.zones.map((zone) => `
            <div class="pl-zone ${zone.rank}">
              <div class="pl-head">
                <span class="pl-id">${zone.id}</span>
                <div class="pl-txt">
                  <b><em>${zone.rank_label}</em> ${zone.name} · 적합도 ${zone.score}%</b>
                  <small>DLI ${Number(zone.dli).toFixed(1)} · ${Number(zone.temp).toFixed(1)}℃</small>
                </div>
              </div>
              ${zone.rank === 'first' ? pots : ''}
            </div>
          `).join('')}
        </div>
      </div>
      <div class="pl-card">
        <h3>배치 사유 및 관리 팁</h3>
        ${tips.map(([path, label]) => `<div class="pl-tip">${svg(path)}<span>${label}</span></div>`).join('')}
        <p class="pl-guide"><b>${result.variety}</b> · ${result.variety_tip}</p>
        <div class="pl-chips" role="group" aria-label="상추 품종 선택">
          ${placementVarieties.map((v) =>
            `<button data-variety="${v}" aria-pressed="${v === result.variety}">${v}</button>`
          ).join('')}
        </div>
        <p class="pl-note" style="margin-top:12px">
          ${result[' 기준']}<br>
          구역별 광량·온도는 시연용 가상 데이터입니다.
        </p>
      </div>`;
  } catch (error) {
    if (!page.isConnected || signal.aborted) return;
    target.innerHTML = `<div class="pl-card"><p class="wx-msg">Python 배치 추천 결과를 불러오지 못했어요. Flask 서버(app.py)가 실행 중인지 확인해 주세요.</p></div>`;
    console.error('화분 배치 API 오류:', error);
  }
}

function loadPlacementPage(container, farmVariety) {
  if (!placeVariety) {
    placeVariety = placementVarieties.find((variety) => String(farmVariety).includes(variety)) || '청치마';
  }

  const page = document.createElement('section');
  page.className = 'pl-wrap';
  const weatherLoading = '<p class="wx-msg">오늘 날씨를 불러오는 중이에요…</p>';
  page.innerHTML = `
    <div class="pl-top">
      <span class="pl-pill" id="pl-recommendation">Python 배치 추천 결과를 불러오는 중...</span>
    </div>
    <div class="pl-weather" id="pl-weather">${weatherLoading}</div>
    <div id="pl-placement-content" class="pl-grid">
      <div class="pl-card"><p>Python에서 구역별 적합도를 계산하고 있습니다...</p></div>
    </div>`;
  container.replaceChildren(page);

  const weatherPanel = page.querySelector('#pl-weather');
  let controller;

  async function update(refreshWeather = false) {
    controller?.abort();
    controller = new AbortController();
    const { signal } = controller;
    if (!weatherRequest || refreshWeather) {
      weatherPanel.innerHTML = weatherLoading;
      weatherRequest = fetchPlacementWeather();
    }

    const weather = await weatherRequest;
    if (!page.isConnected || signal.aborted) return;
    weatherPanel.innerHTML = weather ? weather.html :
      `<p class="wx-msg">날씨를 불러오지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요.</p>
      <div class="wx-btns"><button type="button" data-geo>📍 내 위치로 보기</button><button type="button" data-wx-refresh>↻ 새로고침</button></div>`;
    loadPythonPlacement(page, weather, signal);
  }

  page.addEventListener('click', (event) => {
    const variety = event.target.closest('[data-variety]');
    if (variety) {
      placeVariety = variety.dataset.variety;
      update();
    } else if (event.target.closest('[data-wx-refresh]')) {
      update(true);
    } else if (event.target.closest('[data-geo]')) {
      if (!navigator.geolocation) {
        alert('이 브라우저에서는 위치 확인을 지원하지 않아요.');
        return;
      }
      navigator.geolocation.getCurrentPosition(
        (position) => {
          if (!page.isConnected) return;
          const { latitude, longitude } = position.coords;
          weatherLocation = { name: '내 위치', lat: latitude, lon: longitude };
          update(true);
        },
        () => {
          if (page.isConnected) alert('위치 권한이 없어 서울 날씨를 계속 보여드려요.');
        }
      );
    }
  });

  update();
}
