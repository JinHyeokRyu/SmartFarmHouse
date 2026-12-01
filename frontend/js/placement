"""상추 화분 배치 추천 - JavaScript 코드를 파이썬으로 변환한 버전.

사용법:
    python placement.py                 # 날씨 API 호출 후 placement.html 생성
    python placement.py --variety 적치마  # 품종 지정
    python placement.py --offline        # 샘플 날씨로 실행 (네트워크 불필요)
"""
import argparse
import json
import math
import urllib.request
from dataclasses import dataclass, field
from html import escape

VARIETIES = {
    "청치마": "잎이 넓고 부드러운 품종이에요. 잎이 겹치지 않도록 포기 사이를 넉넉히 두세요.",
    "적치마": "앞열 창가 배치를 우선 추천해요. 안쪽 구역으로 옮기면 광량이 부족해질 수 있어요.",
    "꽃상추": "잎 끝이 곱슬거려 서로 엉키기 쉬워요. 화분 간격을 지켜 통풍을 확보하세요.",
    "로메인": "잎맥이 도톰하고 곧게 자라요. 배치 간격을 넓게 두고 웃자람을 확인하세요.",
}

ZONES = [
    {"id": "A", "name": "남향 창가", "dli": 14.2, "temp": 18},
    {"id": "B", "name": "보조등 구역", "dli": 12.4, "temp": 19},
    {"id": "C", "name": "실내 안쪽", "dli": 5.8, "temp": 21.5},
]

DEFAULT_LOC = {"name": "서울", "lat": 37.5665, "lon": 126.978}


# ---------- 유틸 ----------
def js_round(x):
    """JS의 Math.round처럼 .5를 올림 (파이썬 round는 짝수 반올림)."""
    return math.floor(x + 0.5)


def fmt(n):
    """JS 템플릿 문자열처럼 정수형 실수는 소수점 없이 출력 (12.0 -> 12)."""
    if n is None:
        return "-"
    return str(int(n)) if float(n).is_integer() else str(n)


def zone_score(z):
    return max(0, js_round(100 - 5 * abs(z["dli"] - 15) - 4 * abs(z["temp"] - 17.5)))


def wx_code(c):
    if c == 0:
        return "☀️", "맑음"
    if c <= 1:
        return "🌤️", "대체로 맑음"
    if c == 2:
        return "⛅", "구름 조금"
    if c == 3:
        return "☁️", "흐림"
    if c <= 48:
        return "🌫️", "안개"
    if c <= 57:
        return "🌦️", "이슬비"
    if c <= 67:
        return "🌧️", "비"
    if c <= 77:
        return "🌨️", "눈"
    if c <= 82:
        return "🌧️", "소나기"
    if c <= 86:
        return "🌨️", "눈"
    return "⛈️", "뇌우"


# ---------- 날씨 ----------
def load_weather(loc=DEFAULT_LOC):
    """Open-Meteo에서 오늘 날씨를 가져와 dict로 반환. 실패하면 예외 발생."""
    url = (
        "https://api.open-meteo.com/v1/forecast"
        f"?latitude={loc['lat']}&longitude={loc['lon']}"
        "&current=temperature_2m,relative_humidity_2m,weather_code,cloud_cover"
        "&daily=temperature_2m_max,temperature_2m_min,shortwave_radiation_sum,"
        "sunshine_duration,precipitation_probability_max"
        "&timezone=auto&forecast_days=1"
    )
    with urllib.request.urlopen(url, timeout=10) as r:
        j = json.load(r)
    d = j["daily"]
    cur = j["current"]
    return {
        "temp": cur["temperature_2m"],
        "hum": cur["relative_humidity_2m"],
        "code": cur["weather_code"],
        "cloud": cur["cloud_cover"],
        "max": d["temperature_2m_max"][0],
        "min": d["temperature_2m_min"][0],
        "rad": d["shortwave_radiation_sum"][0],
        "sun": (d["sunshine_duration"][0] or 0) / 3600,
        "rain": d["precipitation_probability_max"][0],
    }


SAMPLE_WEATHER = {
    "temp": 8.4, "hum": 55, "code": 2, "cloud": 30,
    "max": 12.1, "min": 2.3, "rad": 11.0, "sun": 6.5, "rain": 10,
}


# ---------- 판단 ----------
def judge(w):
    rad = w["rad"] if w.get("rad") is not None else 14
    f = min(1.15, max(0.25, rad / 14))
    dt = max(-3, min(4, ((w["max"] + w["min"]) / 2 - 18) * 0.2))

    adj = []
    for z in ZONES:
        dli, t = z["dli"], z["temp"]
        if z["id"] == "A":
            dli *= f
            t += dt
        elif z["id"] == "B":
            dli *= 0.85 + 0.15 * f
            t += dt * 0.5
        else:
            t += dt * 0.3
        adj.append({**z, "dli": dli, "temp": t, "score": zone_score({"dli": dli, "temp": t})})

    best = sorted(adj, key=lambda z: -z["score"])[0]  # 파이썬 sort도 안정 정렬
    A = adj[0]
    r = []

    if f < 0.6 or w["sun"] < 3:
        r.append(("☁️", f"일조가 적어 창가 예상 광량이 약 {A['dli']:.1f} DLI로 권장(14~16)보다 낮아요. 보조등을 켜거나 보조등 구역(B)을 활용하세요."))
    elif f > 1.05 and w["max"] >= 28:
        r.append(("🔆", "햇빛이 강해요. 한낮 직사광에 잎끝이 마를 수 있어 얇은 커튼으로 빛을 걸러주세요."))
    else:
        r.append(("🌤️", f"창가 예상 광량이 약 {A['dli']:.1f} DLI로 권장 범위에 가까워요."))

    if w["max"] >= 30:
        r.append(("🥵", f"최고 {fmt(w['max'])}℃의 더위예요. 25℃를 넘으면 추대 우려가 있으니 환기하고 유리창에서 조금 떨어뜨리세요."))
    elif w["max"] >= 25:
        r.append(("🌡️", f"낮 기온이 {fmt(w['max'])}℃까지 올라요. 오후에 창가 온도가 25℃를 넘지 않는지 확인하세요."))
    elif w["min"] <= 3:
        r.append(("🥶", f"최저 {fmt(w['min'])}℃로 추워요. 밤에는 찬 유리에서 10~20cm 안쪽으로 옮기세요."))
    else:
        r.append(("🌿", f"기온({fmt(w['min'])}~{fmt(w['max'])}℃)이 적온 15~20℃ 관리에 무리 없는 수준이에요."))

    if w["hum"] >= 85:
        r.append(("💧", f"습도가 {fmt(w['hum'])}%로 높아요. 화분 간격 15~20cm를 지키고 통풍을 확보하세요."))
    elif w["hum"] <= 35:
        r.append(("🏜️", f"습도가 {fmt(w['hum'])}%로 건조해요. 흙 마름을 자주 확인하세요."))

    if (w.get("rain") or 0) >= 60:
        r.append(("☔", f"강수확률 {fmt(w['rain'])}%예요. 환기할 때 빗물이 들어오지 않게 주의하세요."))

    return {"adj": adj, "best": best, "A": A, "reasons": r}


# ---------- HTML 렌더링 ----------
@dataclass
class PlacementApp:
    farm_variety: str = ""          # JS의 db.farm.variety
    place_variety: str = ""
    weather_state: str = "idle"     # idle | loading | ok | error
    wx: dict = None
    wx_loc: dict = field(default_factory=lambda: dict(DEFAULT_LOC))

    def load_weather(self, offline=False):
        self.weather_state = "loading"
        try:
            self.wx = dict(SAMPLE_WEATHER) if offline else load_weather(self.wx_loc)
            self.weather_state = "ok"
        except Exception:
            self.weather_state = "error"

    def weather_card(self):
        btn = ('<div class="wx-btns"><button type="button" data-geo>📍 내 위치로 보기</button>'
               '<button type="button" data-wx-refresh>↻ 새로고침</button></div>')
        if self.weather_state in ("loading", "idle"):
            return '<p class="wx-msg">오늘 날씨를 불러오는 중이에요…</p>'
        if self.weather_state == "error":
            return ('<p class="wx-msg">날씨를 불러오지 못했어요. '
                    f'인터넷 연결을 확인하고 다시 시도해 주세요.</p>{btn}')

        wx = self.wx
        e, d = wx_code(wx["code"])
        j = judge(wx)
        if j["best"]["id"] == "A":
            head = f"오늘도 남향 창가(A) 추천 · 오늘 적합도 {j['A']['score']}%"
        else:
            head = (f"오늘은 {j['best']['name']}({j['best']['id']}) 임시 추천 · "
                    f"창가 적합도 {j['A']['score']}%로 낮아요")
        lis = "".join(f"<li><span>{i}</span>{t}</li>" for i, t in j["reasons"])
        return f"""<div class="wx-left">
      <div class="wx-now">
        <div class="wx-ico">{e}</div>
        <div><b class="wx-temp">{fmt(wx['temp'])}℃</b><span>{d} · {escape(self.wx_loc['name'])}</span></div>
      </div>
      <div class="wx-stats">
        <span>최고 {fmt(wx['max'])}℃ / 최저 {fmt(wx['min'])}℃</span><span>습도 {fmt(wx['hum'])}%</span><span>일조 {wx['sun']:.1f}시간</span><span>강수확률 {fmt(wx.get('rain'))}%</span>
      </div>
      {btn}
    </div>
    <div class="wx-ai">
      <h4>🤖 오늘의 배치 판단 <em>날씨 기반 · 규칙 판단</em></h4>
      <p class="wx-head">{head}</p>
      <ul>{lis}</ul>
      <small>외부 날씨와 구역 예시 데이터로 추정한 값이며, 실제 실내 센서 값은 아니에요.</small>
    </div>"""

    def placement(self):
        if not self.place_variety:
            self.place_variety = next(
                (v for v in VARIETIES if v in str(self.farm_variety)), "청치마"
            )

        sc = [{**z, "score": zone_score(z)} for z in ZONES]
        order = sorted(sc, key=lambda z: -z["score"])
        best = order[0]
        lab = {"first": "1순위", "second": "2순위", "bad": "비추천"}

        def rank(z):
            i = next(k for k, o in enumerate(order) if o["id"] == z["id"])
            if z["score"] < 60:
                return "bad"
            return "first" if i == 0 else "second" if i == 1 else "bad"

        pots = '<div class="pl-pots">' + "<i></i>" * 7 + "<span>화분</span></div>"

        def svg(p):
            return f'<svg viewBox="0 0 24 24" aria-hidden="true">{p}</svg>'

        tips = [
            (svg('<circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"/>'),
             "채광 14~16 DLI"),
            (svg('<path d="M10 4a2 2 0 014 0v9.5a4 4 0 11-4 0z"/><path d="M12 9v7"/>'),
             "적온 15~20℃ (웃자람·추대 예방)"),
            (svg('<rect x="2" y="8" width="20" height="8" rx="1" transform="rotate(-30 12 12)"/><path d="M8 11l1.5 1M11 9.5l1 1.7M14 8l1.5 1.3"/>'),
             "화분 간격 15~20cm"),
        ]

        pill = (f"✔ 1순위 추천 · {best['name']} 1열 (적합도 {best['score']}%)"
                if best["score"] >= 60 else "권장 구역 없음 · 보조등 설치를 고려해 보세요")

        zones_html = ""
        for z in sc:
            r = rank(z)
            zones_html += f"""<div class="pl-zone {r}">
                <div class="pl-head">
                  <span class="pl-id">{z['id']}</span>
                  <div class="pl-txt">
                    <b><em>{lab[r]}</em> {z['name']} · 적합도 {z['score']}%</b><small>DLI {z['dli']:.1f} · {z['temp']:.1f}℃</small>
                  </div>
                </div>
                {pots if r == 'first' else ''}
              </div>"""

        tips_html = "".join(f'<div class="pl-tip">{i}<span>{t}</span></div>' for i, t in tips)
        chips = "".join(
            f'<button data-variety="{v}" aria-pressed="{str(v == self.place_variety).lower()}">{v}</button>'
            for v in VARIETIES
        )

        return f"""<div class="pl-wrap">
    <div class="pl-top"><span class="pl-pill">{pill}</span></div>
    <div class="pl-weather" id="pl-weather">{self.weather_card()}</div>
    <div class="pl-grid">
      <div class="pl-card">
        <h3>실내 구역별 화분 배치도</h3>
        <div class="room">
          <div class="window">남향 창문</div>
          {zones_html}
        </div>
      </div>
      <div class="pl-card">
        <h3>배치 사유 및 관리 팁</h3>
        {tips_html}
        <p class="pl-guide"><b>{self.place_variety}</b> · {VARIETIES[self.place_variety]}</p>
        <div class="pl-chips" role="group" aria-label="상추 품종 선택">{chips}</div>
        <p class="pl-note" style="margin-top:12px">
          구역별 광량·온도는 시연용 가상 데이터이며, 적합도는 권장 기준(14~16 DLI / 15~20℃)
          중앙값과의 차이로 계산합니다.
        </p>
      </div>
    </div>
  </div>"""


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--variety", default="", help="청치마/적치마/꽃상추/로메인")
    ap.add_argument("--offline", action="store_true", help="샘플 날씨 사용")
    ap.add_argument("--out", default="placement.html")
    args = ap.parse_args()

    app = PlacementApp(farm_variety=args.variety)
    app.load_weather(offline=args.offline)
    body = app.placement()
    with open(args.out, "w", encoding="utf-8") as f:
        f.write(f'<!doctype html><html lang="ko"><meta charset="utf-8"><body>{body}</body></html>')
    print(f"{args.out} 생성 완료 (날씨 상태: {app.weather_state})")
