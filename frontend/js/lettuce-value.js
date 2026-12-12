// 입력과 표시만 담당합니다. 면적·부피·질량·금액 계산은 모두 Python에서 합니다.
const valueNumber = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 3 });
const valueChange = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 3, signDisplay: 'exceptZero' });

function lettuceValueResult(data) {
  const { start, end, change, price, assumptions } = data;
  const time = (stamp) => stamp.replace('T', ' ').slice(0, 16);
  const headline = data.value_won === null
    ? (data.status === 'decreased' ? '증가 가치 산정 보류' : '성장량 확인 · 시장가격 연결 대기')
    : `선택 기간 동안 약 ${valueNumber.format(data.value_won)}원어치 자랐어요`;
  const rows = [
    ['잎 면적', 'area_cm2', 'cm²'], ['추정 부피', 'volume_cm3', 'cm³'], ['추정 무게', 'mass_g', 'g']
  ];
  return `
    <div class="lv-hero">
      <span class="lv-eyebrow">선택 기간의 상추 가치</span>
      <h2>${esc(headline)}</h2>
      <p>청상추 · ${esc(start.timestamp.slice(0, 10))} ~ ${esc(end.timestamp.slice(0, 10))}</p>
      ${data.message ? `<p class="lv-message" role="status">${esc(data.message)}</p>` : ''}
    </div>
    <div class="lv-metrics">
      <div class="lv-card"><h3>잎 면적 증가량</h3><strong>${valueChange.format(change.area_cm2)} <small>cm²</small></strong></div>
      <div class="lv-card"><h3>추정 무게 증가량</h3><strong>${valueChange.format(change.mass_g)} <small>g</small></strong></div>
    </div>
    <div class="lv-card lv-basis">
      <h3>계산 근거</h3>
      <p class="lv-caption">같은 시각의 기록 비교 · ${esc(time(start.timestamp))} → ${esc(time(end.timestamp))}</p>
      <table>
        <caption class="lv-sr-only">시작일과 종료일의 면적, 부피, 무게 비교</caption>
        <thead><tr><th scope="col">항목</th><th scope="col">시작일</th><th scope="col">종료일</th></tr></thead>
        <tbody>${rows.map(([label, key, unit]) => `<tr><th scope="row">${label}</th><td>${valueNumber.format(start[key])} ${unit}</td><td>${valueNumber.format(end[key])} ${unit}</td></tr>`).join('')}</tbody>
      </table>
      <p class="lv-price">${price
        ? `${esc(price.source)} · 청상추 · 상품 · 전국 평균 소매가 · 100g당 <b>${valueNumber.format(price.won_per_100g)}원</b> · 조사일 ${esc(price.survey_date)}`
        : '적용 시장가격 없음 · 금액을 임의로 계산하지 않습니다.'}</p>
      <p class="lv-caption">선택 기간의 성장량을 최근 조사 가격으로 평가합니다. 종료일 당시 가격은 아닙니다.</p>
    </div>
    <p class="lv-note">※ 한 개체의 사진 면적 기준 추정치입니다. 잎 겹침에 따른 오차가 있으며 실제 수확량·판매 수익이 아닙니다.<br>
      시연용 가정값: 두께 ${valueNumber.format(assumptions.thickness_cm)}cm · 밀도 ${valueNumber.format(assumptions.density_g_cm3)}g/cm³ (실측·검증된 품종 상수 아님).<br>
      면적 × 두께 = 부피 · 부피 × 밀도 = 무게 · 증가 무게 ÷ 100 × 100g당 가격 = 추정 가치.</p>`;
}

async function loadLettuceValuePage(container) {
  const page = document.createElement('section');
  page.className = 'lv-wrap';
  page.innerHTML = '<p class="lv-card" role="status">잎 면적 기록을 불러오는 중입니다.</p>';
  container.replaceChildren(page);
  try {
    const response = await fetch('/api/lettuce-value/options', { cache: 'no-store' });
    if (!response.ok) throw new Error('잎 면적 기록을 불러오지 못했습니다.');
    const options = await response.json();
    if (!page.isConnected) return;
    if (options.dates.length < 2) {
      page.innerHTML = '<p class="lv-card" role="status">서로 다른 두 날짜의 잎 면적 기록 또는 이미지가 필요합니다.</p>';
      return;
    }
    page.innerHTML = `
      <form class="lv-form lv-card">
        <label class="field">시작일<input type="date" name="start" value="${esc(options.start_date)}" min="${esc(options.start_date)}" max="${esc(options.end_date)}" required></label>
        <label class="field">종료일<input type="date" name="end" value="${esc(options.end_date)}" min="${esc(options.start_date)}" max="${esc(options.end_date)}" required></label>
        <button class="action primary" type="submit">계산하기</button>
      </form>
      <div class="lv-output" aria-live="polite"></div>`;
    const form = page.querySelector('form');
    const output = page.querySelector('.lv-output');
    const button = form.querySelector('button');
    let controller;
    const reset = () => {
      controller?.abort();
      button.disabled = false;
      button.textContent = '계산하기';
      output.removeAttribute('aria-busy');
      output.innerHTML = '<p class="lv-card" role="status">선택한 날짜로 계산하기를 눌러 주세요.</p>';
    };
    form.addEventListener('input', reset);
    const calculate = async () => {
      if (!form.reportValidity()) return;
      controller?.abort();
      const active = new AbortController();
      controller = active;
      button.disabled = true;
      button.textContent = '계산 중…';
      output.setAttribute('aria-busy', 'true');
      output.innerHTML = '<p class="lv-card" role="status">잎 면적과 시장가격을 확인하는 중입니다.</p>';
      try {
        const params = new URLSearchParams(new FormData(form));
        const response = await fetch(`/api/lettuce-value?${params}`, { cache: 'no-store', signal: active.signal });
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || '계산에 실패했습니다.');
        if (page.isConnected && !active.signal.aborted) output.innerHTML = lettuceValueResult(data);
      } catch (error) {
        if (page.isConnected && !active.signal.aborted) output.innerHTML = `<p class="lv-message" role="alert">${esc(error.message || '서버에 연결할 수 없습니다.')}</p>`;
      } finally {
        if (controller === active && !active.signal.aborted) {
          button.disabled = false;
          button.textContent = '계산하기';
          output.removeAttribute('aria-busy');
        }
      }
    };
    form.addEventListener('submit', (event) => { event.preventDefault(); calculate(); });
    calculate();
  } catch (error) {
    if (page.isConnected) page.innerHTML = `<p class="lv-message" role="alert">${esc(error.message)}</p>`;
  }
}
