"""화분 배치 추천 계산 모듈.

날씨 카드와 배치도에서 동일한 구역 데이터 및 적합도 공식을 사용합니다.
"""
from copy import deepcopy

VARIETIES = {
    "청치마": "잎이 넓고 부드러운 품종이에요. 잎이 겹치지 않도록 포기 사이를 넉넉히 두세요.",
    "적치마": "앞열 창가 배치를 우선 추천해요. 안쪽 구역으로 옮기면 광량이 부족해질 수 있어요.",
    "꽃상추": "잎 끝이 곱슬거려 서로 엉키기 쉬워요. 화분 간격을 지켜 통풍을 확보하세요.",
    "로메인": "잎맥이 도톰하고 곧게 자라요. 배치 간격을 넓게 두고 웃자람을 확인하세요.",
}

ZONES = [
    {"id": "A", "name": "남향 창가", "dli": 14.2, "temp": 18.0},
    {"id": "B", "name": "보조등 구역", "dli": 12.4, "temp": 19.0},
    {"id": "C", "name": "실내 안쪽", "dli": 5.8, "temp": 21.5},
]


def zone_score(zone):
    """프런트엔드 judge()와 동일한 적합도 공식."""
    score = 100 - 5 * abs(zone["dli"] - 15) - 4 * abs(zone["temp"] - 17.5)
    return max(0, min(100, int(score + 0.5)))


def recommend_placement(variety="청치마", weather=None):
    """품종 및 선택적 실외 날씨를 반영해 구역별 배치 순위를 계산합니다."""
    if variety not in VARIETIES:
        variety = "청치마"

    weather = weather or {}
    has_weather = all(key in weather and weather[key] is not None for key in ("rad", "max", "min"))

    # dashboard.js의 judge(w)와 동일한 날씨 보정식
    if has_weather:
        rad = float(weather["rad"])
        max_temp = float(weather["max"])
        min_temp = float(weather["min"])
        factor = min(1.15, max(0.25, rad / 14))
        temp_delta = max(-3, min(4, ((max_temp + min_temp) / 2 - 18) * 0.2))
    else:
        factor = 1.0
        temp_delta = 0.0

    zones = []
    for original in ZONES:
        zone = deepcopy(original)
        if has_weather:
            if zone["id"] == "A":
                zone["dli"] *= factor
                zone["temp"] += temp_delta
            elif zone["id"] == "B":
                zone["dli"] *= 0.85 + 0.15 * factor
                zone["temp"] += temp_delta * 0.5
            else:
                zone["temp"] += temp_delta * 0.3
        zone["score"] = zone_score(zone)
        zones.append(zone)

    ranked = sorted(zones, key=lambda item: item["score"], reverse=True)
    best = ranked[0]
    rank_by_id = {zone["id"]: index for index, zone in enumerate(ranked)}

    for zone in zones:
        index = rank_by_id[zone["id"]]
        if zone["score"] < 60:
            zone["rank"] = "bad"
            zone["rank_label"] = "비추천"
        elif index == 0:
            zone["rank"] = "first"
            zone["rank_label"] = "1순위"
        elif index == 1:
            zone["rank"] = "second"
            zone["rank_label"] = "2순위"
        else:
            zone["rank"] = "bad"
            zone["rank_label"] = "비추천"

    return {
        "variety": variety,
        "variety_tip": VARIETIES[variety],
        "zones": zones,
        "best": best,
        "weather_adjusted": has_weather,
        "recommendation": (
            f"✔ 1순위 추천 · {best['name']} 1열 (적합도 {best['score']}%)"
            if best["score"] >= 60
            else "권장 구역 없음 · 보조등 설치를 고려해 보세요"
        ),
        " 기준": "권장 기준: 14~16 DLI / 15~20℃",
    }
