"""오늘 날씨 조회 모듈 (Open-Meteo API).

dashboard.js의 loadWeather()가 하던 API 호출을 Python으로 옮겼습니다.
단독 실행: python scripts/weather.py
"""
import json
from urllib.parse import urlencode
from urllib.request import urlopen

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


if __name__ == '__main__':
    print(json.dumps(fetch_weather(), ensure_ascii=False, indent=2))
