"""날씨 조회, 배치 판단, 날씨 카드 생성 모듈 (Open-Meteo API).

dashboard.js에 있던 날씨 관련 로직을 Python으로 옮겼습니다.
단독 실행: python scripts/weather.py
"""
import json
from decimal import ROUND_HALF_UP, Decimal
from html import escape
from urllib.parse import urlencode
from urllib.request import urlopen

if __package__:
    from .placement import recommend_placement
else:
    from placement import recommend_placement

API_URL = 'https://api.open-meteo.com/v1/forecast'
SEOUL = (37.5665, 126.978)
TIMEOUT = 10


def fetch_weather(lat=SEOUL[0], lon=SEOUL[1]):
    """해당 위치의 현재 날씨와 오늘 예보를 가져옵니다. 실패하면 예외가 발생합니다."""
    query = urlencode({
        'latitude': lat,
        'longitude': lon,
        'current': 'temperature_2m,relative_humidity_2m,weather_code,cloud_cover',
        'daily': 'temperature_2m_max,temperature_2m_min,shortwave_radiation_sum,'
                 'sunshine_duration,precipitation_probability_max',
        'timezone': 'auto',
        'forecast_days': 1,
    })
    with urlopen(f'{API_URL}?{query}', timeout=TIMEOUT) as response:
        data = json.load(response)

    current = data['current']
    daily = data['daily']
    # 키 이름은 대시보드 화면에서 쓰던 이름과 같습니다.
    return {
        'temp': current['temperature_2m'],
        'hum': current['relative_humidity_2m'],
        'code': current['weather_code'],
        'cloud': current['cloud_cover'],
        'max': daily['temperature_2m_max'][0],
        'min': daily['temperature_2m_min'][0],
        'rad': daily['shortwave_radiation_sum'][0],
        'sun': (daily['sunshine_duration'][0] or 0) / 3600,
        'rain': daily['precipitation_probability_max'][0],
    }


def weather_icon(code):
    """날씨 코드를 아이콘과 설명으로 바꿉니다."""
    if code == 0:
        return '☀️', '맑음'
    for limit, icon, text in (
        (1, '🌤️', '대체로 맑음'), (2, '⛅', '구름 조금'), (3, '☁️', '흐림'),
        (48, '🌫️', '안개'), (57, '🌦️', '이슬비'), (67, '🌧️', '비'),
        (77, '🌨️', '눈'), (82, '🌧️', '소나기'), (86, '🌨️', '눈'),
    ):
        if code <= limit:
            return icon, text
    return '⛈️', '뇌우'


def _num(value):
    """5.0은 5로, 5.5는 5.5로 표시합니다."""
    return f'{value + 0:.15g}'


def _fixed(value):
    """소수 첫째 자리까지 반올림합니다(화면의 toFixed(1)과 같은 방식)."""
    return str(Decimal(value).quantize(Decimal('0.1'), rounding=ROUND_HALF_UP))


def judge(w):
    """날씨로 구역별 적합도와 안내 문구를 만듭니다."""
    rad = 14 if w['rad'] is None else w['rad']
    # 구역 보정과 적합도 계산은 배치도와 같은 placement.py를 사용합니다.
    result = recommend_placement(weather={'rad': rad, 'max': w['max'], 'min': w['min']})
    window = result['zones'][0]
    factor = min(1.15, max(0.25, rad / 14))
    reasons = []

    if factor < 0.6 or w['sun'] < 3:
        reasons.append(('☁️', f"일조가 적어 창가 예상 광량이 약 {_fixed(window['dli'])} DLI로 권장(14~16)보다 낮아요. 보조등을 켜거나 보조등 구역(B)을 활용하세요."))
    elif factor > 1.05 and w['max'] >= 28:
        reasons.append(('🔆', '햇빛이 강해요. 한낮 직사광에 잎끝이 마를 수 있어 얇은 커튼으로 빛을 걸러주세요.'))
    else:
        reasons.append(('🌤️', f"창가 예상 광량이 약 {_fixed(window['dli'])} DLI로 권장 범위에 가까워요."))

    if w['max'] >= 30:
        reasons.append(('🥵', f"최고 {_num(w['max'])}℃의 더위예요. 25℃를 넘으면 추대 우려가 있으니 환기하고 유리창에서 조금 떨어뜨리세요."))
    elif w['max'] >= 25:
        reasons.append(('🌡️', f"낮 기온이 {_num(w['max'])}℃까지 올라요. 오후에 창가 온도가 25℃를 넘지 않는지 확인하세요."))
    elif w['min'] <= 3:
        reasons.append(('🥶', f"최저 {_num(w['min'])}℃로 추워요. 밤에는 찬 유리에서 10~20cm 안쪽으로 옮기세요."))
    else:
        reasons.append(('🌿', f"기온({_num(w['min'])}~{_num(w['max'])}℃)이 적온 15~20℃ 관리에 무리 없는 수준이에요."))

    if w['hum'] >= 85:
        reasons.append(('💧', f"습도가 {_num(w['hum'])}%로 높아요. 화분 간격 15~20cm를 지키고 통풍을 확보하세요."))
    elif w['hum'] <= 35:
        reasons.append(('🏜️', f"습도가 {_num(w['hum'])}%로 건조해요. 흙 마름을 자주 확인하세요."))
    if (w['rain'] or 0) >= 60:
        reasons.append(('☔', f"강수확률 {_num(w['rain'])}%예요. 환기할 때 빗물이 들어오지 않게 주의하세요."))

    return {'best': result['best'], 'window': window, 'reasons': reasons}


def render_card(w, location='서울'):
    """대시보드의 날씨 카드 HTML을 만듭니다."""
    icon, text = weather_icon(w['code'])
    result = judge(w)
    best, window = result['best'], result['window']
    if best['id'] == 'A':
        head = f"오늘도 남향 창가(A) 추천 · 오늘 적합도 {window['score']}%"
    else:
        head = f"오늘은 {best['name']}({best['id']}) 임시 추천 · 창가 적합도 {window['score']}%로 낮아요"
    rain = '-' if w['rain'] is None else _num(w['rain'])
    items = ''.join(f'<li><span>{i}</span>{t}</li>' for i, t in result['reasons'])

    return f"""<div class="wx-left">
      <div class="wx-now">
        <div class="wx-ico">{icon}</div>
        <div><b class="wx-temp">{_num(w['temp'])}℃</b><span>{text} · {escape(location)}</span></div>
      </div>
      <div class="wx-stats">
        <span>최고 {_num(w['max'])}℃ / 최저 {_num(w['min'])}℃</span><span>습도 {_num(w['hum'])}%</span
        ><span>일조 {_fixed(w['sun'])}시간</span><span>강수확률 {rain}%</span>
      </div>
      <div class="wx-btns"><button type="button" data-geo>📍 내 위치로 보기</button><button type="button" data-wx-refresh>↻ 새로고침</button></div>
    </div>
    <div class="wx-ai">
      <h4>🤖 오늘의 배치 판단 <em>날씨 기반 · 규칙 판단</em></h4>
      <p class="wx-head">{head}</p>
      <ul>
        {items}
      </ul>
      <small>외부 날씨와 구역 예시 데이터로 추정한 값이며, 실제 실내 센서 값은 아니에요.</small>
    </div>"""


if __name__ == '__main__':
    print(json.dumps(fetch_weather(), ensure_ascii=False, indent=2))
