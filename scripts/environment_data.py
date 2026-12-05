from collections import defaultdict
from datetime import datetime, time, timedelta
from pathlib import Path
from statistics import mean

from openpyxl import load_workbook

if __package__:
    from .growth_analysis import ImageAnalyzer
else:
    from growth_analysis import ImageAnalyzer

SENSOR_FILE = Path(__file__).resolve().parents[1] / 'data' / 'Environment_Data.xlsx'


class EnvironmentData:
    FIELDS = ('humidity', 'soil_ph', 'soil_moisture', 'ppfd')
    INTERVAL = timedelta(minutes=10)
    LIGHT_END = 20
    # 단계별 하루 누적광량과 상대습도의 시연용 목표입니다.
    STAGE_TARGETS = {
        '초기': {'dli_target': 10, 'humidity': (55, 70)},
        '중기': {'dli_target': 14, 'humidity': (50, 70)},
        '말기': {'dli_target': 15, 'humidity': (50, 65)},
    }
    SOIL_TARGETS = {'soil_ph': (5.5, 6.5), 'soil_moisture': (35, 55)}
    # 목표 미달량이나 범위 이탈량이 이 폭 이내면 주의로 표시합니다.
    CAUTION_MARGIN = {'dli': 2, 'humidity': 10, 'soil_ph': 0.5, 'soil_moisture': 5}

    def __init__(self, sensor_path=SENSOR_FILE):
        self.sensor_path = sensor_path

    # 카드와 그래프에 같은 생육 단계의 기준을 사용합니다.
    def _reference_at(self, stamp, daily=False):
        stage, _ = ImageAnalyzer.stage_at(stamp)
        if not stage or (not daily and stamp < ImageAnalyzer.CULTIVATION_START_TIME):
            return None
        targets = self.STAGE_TARGETS[stage]
        return {
            'stage': stage,
            'dli_target': targets['dli_target'],
            'ranges': {'humidity': targets['humidity'], **self.SOIL_TARGETS},
        }

    # 생육 단계가 바뀌는 시각에서 그래프의 기준 구간을 나눕니다.
    def _reference_bands(self, start, end, daily):
        if daily:
            end += timedelta(days=1)
        boundaries = {start, end}
        day = start.replace(hour=0, minute=0, second=0, microsecond=0) + timedelta(days=1)
        while day < end:
            boundaries.add(day)
            day += timedelta(days=1)
        if not daily and start < ImageAnalyzer.CULTIVATION_START_TIME < end:
            boundaries.add(ImageAnalyzer.CULTIVATION_START_TIME)
        cuts = sorted(boundaries)
        bands = []
        for left, right in zip(cuts, cuts[1:]):
            ref = self._reference_at(left, daily)
            if ref is None:
                continue
            if bands and bands[-1]['reference'] == ref:
                bands[-1]['end'] = right.isoformat()
            else:
                bands.append({'start': left.isoformat(), 'end': right.isoformat(), 'reference': ref})
        return bands

    # 현재 기록이 적정 범위에서 얼마나 벗어났는지 센서별로 판정합니다.
    def _card_statuses(self, end, latest, reference):
        statuses = {}
        for key, margin in self.CAUTION_MARGIN.items():
            value = latest.get(key) if latest else None
            if not reference or value is None or end - latest['timestamp'] >= self.INTERVAL:
                reason = '해당 시각의 생육 단계가 없습니다.' if not reference else '최근 10분 이내의 유효한 기록이 없습니다.'
                statuses[key] = {'label': '판정 보류', 'reason': reason}
                continue
            if key == 'dli':
                goal = reference['dli_target']
                if value >= goal:
                    label = '적정'
                    reason = f'하루 목표 {goal} mol/m²/day에 도달했습니다.'
                elif latest['timestamp'].hour < self.LIGHT_END:
                    label = '집계 중'
                    reason = f'{self.LIGHT_END}시까지 하루 광량이 더 쌓일 수 있습니다.'
                else:
                    label = '주의' if value >= goal - margin else '위험'
                    reason = f'하루 목표 {goal} mol/m²/day까지 {goal - value:.2f} mol/m²가 부족합니다.'
                statuses[key] = {'label': label, 'reason': reason}
                continue
            low, high = reference['ranges'][key]
            if low <= value <= high:
                label = '적정'
                reason = '측정값이 적정 범위 안에 있습니다.'
            else:
                label = '주의' if low - margin <= value <= high + margin else '위험'
                if value < low:
                    reason = f'측정값이 하한 {low}보다 낮습니다. {low - margin:g} 미만이면 위험으로 표시합니다.'
                else:
                    reason = f'측정값이 상한 {high}보다 높습니다. {high + margin:g} 초과이면 위험으로 표시합니다.'
            statuses[key] = {'label': label, 'reason': reason}
        return statuses

    # 요청 기간에 해당하는 센서 기록만 시간순으로 읽습니다.
    def get_readings(self, start, end):
        book = load_workbook(self.sensor_path, read_only=True, data_only=True)
        try:
            rows = iter(book['Sheet1'].values)
            headers = [str(cell).split(' (')[0] for cell in next(rows)]
            columns = {key: headers.index(key) for key in ('timestamp', *self.FIELDS)}
            records = []
            for row in rows:
                stamp = row[columns['timestamp']]
                if isinstance(stamp, datetime) and start <= stamp <= end:
                    record = {key: row[index] for key, index in columns.items()}
                    records.append(record)
            return sorted(records, key=lambda record: record['timestamp'])
        finally:
            book.close()

    # 연속된 두 PPFD 기록의 평균에 경과 초를 곱해 mol/m²로 환산합니다.
    def _accumulate_light(self, total, first, second):
        interval = second['timestamp'] - first['timestamp']
        if interval != self.INTERVAL or None in (total, first['ppfd'], second['ppfd']):
            return None
        average_ppfd = (first['ppfd'] + second['ppfd']) / 2
        return total + average_ppfd * interval.total_seconds() / 1_000_000

    # 자정부터 각 기록까지의 누적광량과 날짜별 요약을 구합니다.
    def _summarize_days(self, records, current_day):
        by_day = defaultdict(list)
        for record in records:
            by_day[record['timestamp'].date()].append(record)

        daily = []
        for day, rows in by_day.items():
            midnight = datetime.combine(day, time.min)
            first = rows[0]
            total = 0.0 if first['timestamp'] == midnight and first['ppfd'] is not None else None
            first['dli'] = total
            for previous, row in zip(rows, rows[1:]):
                total = self._accumulate_light(total, previous, row)
                row['dli'] = total

            # 지난 날짜의 마지막 10분은 다음 날 00:00 기록으로 마무리합니다.
            if day < current_day:
                tomorrow = by_day.get(day + timedelta(days=1))
                total = self._accumulate_light(total, rows[-1], tomorrow[0]) if tomorrow else None

            summary = {'timestamp': midnight, 'dli': total}
            for key in self.FIELDS:
                values = [row[key] for row in rows if row[key] is not None]
                summary[key] = mean(values) if values else None
            daily.append(summary)
        return daily

    # 네 조회 기간에 같은 시연 시각을 적용합니다.
    def get_dashboard(self, end):
        if isinstance(end, str):
            end = datetime.fromisoformat(end)
        midnight = end.replace(hour=0, minute=0, second=0, microsecond=0)
        month_start = midnight - timedelta(days=29)
        records = self.get_readings(month_start, end)
        daily = self._summarize_days(records, end.date())

        def period(start, stop, source, by_day=False):
            return {
                'start': start.isoformat(),
                'end': stop.isoformat(),
                'bands': self._reference_bands(start, stop, by_day),
                'records': [
                    {**row, 'timestamp': row['timestamp'].isoformat()}
                    for row in source if start <= row['timestamp'] <= stop
                ],
            }

        latest = records[-1] if records and records[-1]['timestamp'] >= midnight else None
        current_reference = self._reference_at(end)
        reading_reference = self._reference_at(latest['timestamp']) if latest else current_reference
        return {
            'as_of': end.isoformat(),
            'stage': current_reference['stage'] if current_reference else None,
            'cultivation_day': (end.date() - ImageAnalyzer.CULTIVATION_START_TIME.date()).days + 1 if current_reference else None,
            'reference': reading_reference,
            'statuses': self._card_statuses(end, latest, reading_reference),
            'day': period(midnight, end, records),
            'last_12h': period(end - timedelta(hours=12), end, records),
            'week': period(midnight - timedelta(days=6), midnight, daily, by_day=True),
            'month': period(month_start, midnight, daily, by_day=True),
        }
