from datetime import datetime, timedelta
from pathlib import Path

if __package__:
    from .leaf_area_detect import RESULT_DIR, LeafDetector, read_leaf_csv
    from .lettuce_guide import LettuceGuide
else:
    from leaf_area_detect import RESULT_DIR, LeafDetector, read_leaf_csv
    from lettuce_guide import LettuceGuide


BASE = Path(__file__).resolve().parents[1]
DATA_DIR = BASE / 'data'
IMAGE_DIR = DATA_DIR / 'images'


def as_time(value):
    if isinstance(value, datetime):
        return value
    if '_' in value:
        return datetime.strptime(value, '%Y-%m-%d_%H%M')
    return datetime.fromisoformat(value)


class GrowthAnalyzer:
    COMPARE_DAYS = 3
    SLOW_RATIO = 0.6
    DROP_PCT = 25
    CONFIRM_COUNT = 2

    def __init__(self, cultivation_start):
        self.cultivation_start = as_time(cultivation_start)
        self.detector = LeafDetector()

    # 해당 시각의 잎 면적을 CSV에서 가져오기
    def _get_past_result(self, time, saved_rows):
        timestamp = f'{time:%Y-%m-%d_%H%M}'
        area = saved_rows.get(timestamp, {}).get('area_cm2')
        return {'area_cm2': float(area) if area else None}

    # 현 시점 이미지 찾아서 분석
    def _detect_current_image(self, time):
        filename = f'{time:%Y-%m-%d_%H%M}.png'
        image_path = IMAGE_DIR / filename
        if image_path.is_file():
            return self.detector.detect(image_path, RESULT_DIR / 'img' / filename, result_dir=RESULT_DIR)

        return {'area_cm2': None, 'quality_flags': ['missing_image']}

    # 재배 일차별 기준 면적 보간
    def reference_area_range(self, time):
        day = 1 + (time - self.cultivation_start) / timedelta(days=1)
        points = LettuceGuide.LEAF_AREA_RANGES_CM2
        if day < points[0][0] or day >= points[-1][0] + 1:
            return None, None

        for before, after in zip(points, points[1:]):
            start_day, start_lower, start_upper = before
            end_day, end_lower, end_upper = after
            if day <= end_day:
                fraction = (day - start_day) / (end_day - start_day)
                lower = start_lower + (end_lower - start_lower) * fraction
                upper = start_upper + (end_upper - start_upper) * fraction
                return lower, upper
        return points[-1][1:]

    # 작물 성장 현황 결과 정리
    def _evaluate(self, time, measurement, saved_rows):
        # 과거 면적과 비교하여 성장률 측정
        area = measurement.get('area_cm2')
        prior_time = time - timedelta(days=self.COMPARE_DAYS)
        prior_area = self._get_past_result(prior_time, saved_rows).get('area_cm2')
        rate = None
        if area is not None and prior_area is not None and prior_area > 0:
            rate = round((area - prior_area) / prior_area * 100, 10)

        day = LettuceGuide.cultivation_day(self.cultivation_start, time)
        stage = LettuceGuide.stage_for(day) if time >= self.cultivation_start else None
        reference = stage['growth_rate_pct'] if stage else None
        ratio = None
        status = '판단 보류'
        message = '3일 전 같은 시각의 유효 면적과 양수인 단계별 기준 성장률이 필요합니다.'

        # 잎 추정을 못했을 때
        if area is None:
            message = '현재 시각의 사진 또는 유효한 잎 면적을 확인해 주세요.'

        # 잎 면적이 줄었을 때
        elif rate is not None and rate <= -self.DROP_PCT:
            status = '면적 급감'
            message = '잎 면적이 급격히 줄었습니다. 수확·잎 제거 이력과 이미지 측정을 확인해 주세요.'

        # 기준 성장률과 비교
        elif rate is not None and reference is not None and reference > 0:
            ratio = rate / reference
            # 성장 속도가 느려졌을 때
            if ratio < self.SLOW_RATIO:
                status = '성장 둔화 의심'
                message = '3일 성장률이 기준보다 낮습니다. 생육 환경과 이후 변화를 확인해 주세요.'
            else:
                status = '정상 성장'
                message = '3일 성장률이 현재 생육 단계의 기준을 충족했습니다.'

        return {
            'timestamp': time.isoformat(),
            'stage': stage['name'] if stage else None,
            'area_cm2': area,
            'quality_flags': list(measurement.get('quality_flags', [])),
            'status': status,
            'previous_timestamp': prior_time.isoformat(),
            'previous_area_cm2': prior_area,
            'growth_rate_pct': rate,
            'reference_growth_pct': reference,
            'growth_ratio': ratio,
            'slow_ratio_threshold': self.SLOW_RATIO,
            'message': message,
        }

    # 현재 이미지 검출 결과로 생육 상태 판정
    def analyze(self, time):
        now = as_time(time)
        capture_time = now.replace(minute=0, second=0, microsecond=0)
        saved_rows = read_leaf_csv(RESULT_DIR)
        measurement = self._detect_current_image(capture_time)
        result = self._evaluate(capture_time, measurement, saved_rows)

        # 성장 둔화가 연속되는지 확인
        streak = 0
        if result['status'] == '성장 둔화 의심':
            streak = 1
            for days in range(1, self.CONFIRM_COUNT):
                past_time = capture_time - timedelta(days=days)
                past_measurement = self._get_past_result(past_time, saved_rows)
                past_result = self._evaluate(past_time, past_measurement, saved_rows)
                if past_result['status'] != '성장 둔화 의심':
                    break
                streak += 1

            # 성장 둔화가 연속될 때
            if streak >= self.CONFIRM_COUNT:
                result['status'] = '지속적 성장 둔화'
                result['message'] = '같은 시각의 사진에서 기준보다 낮은 3일 성장률이 연속으로 관찰됐습니다.'
        result['consecutive_slow_days'] = streak

        # 전날 같은 시각과 잎 면적 비교
        previous_day = capture_time - timedelta(days=1)
        previous_day_area = self._get_past_result(previous_day, saved_rows).get('area_cm2')
        area = result['area_cm2']
        result['daily_area_change_cm2'] = (
            area - previous_day_area if area is not None and previous_day_area is not None else None
        )
        return {'timestamp': now.isoformat(), 'overall_status': result['status'], 'image': result}

    # 그래프에 표시할 시간별 잎 면적과 기준 범위 정리
    def get_leaf_history(self, capture_time):
        capture_time = as_time(capture_time)
        saved_rows = read_leaf_csv(RESULT_DIR)

        history = []
        time = self.cultivation_start
        hour = timedelta(hours=1)
        while time <= capture_time:
            lower, upper = self.reference_area_range(time)
            area = self._get_past_result(time, saved_rows).get('area_cm2')
            history.append({
                'timestamp': time.isoformat(),
                'area_cm2': area,
                'normal_min_cm2': lower,
                'normal_max_cm2': upper,
            })
            time += hour
        return history
