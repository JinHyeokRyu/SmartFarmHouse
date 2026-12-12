"""상추 가치: 같은 시각의 잎 면적 → 가정 부피 → 가정 질량 → 소매 가치."""
import math
from datetime import date
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path
from tempfile import TemporaryDirectory

from .leaf_area_detect import LeafDetector, read_leaf_csv
from .growth_analysis import as_time
from .market_price import PublicDataPriceClient, PriceUnavailable


class LettuceValueCalculator:
    # 청상추 시연용 가정값. 실측·검증된 품종 상수가 아닙니다.
    THICKNESS_CM = 0.03
    DENSITY_G_CM3 = 1.0

    def __init__(self, image_dir, result_dir, start_time, end_time, price_client=None):
        self.image_dir = image_dir
        self.result_dir = result_dir
        self.start_time = as_time(start_time)
        self.end_time = as_time(end_time)
        self.price_client = price_client or PublicDataPriceClient()

    def _records(self):
        records = {}
        for stamp, row in read_leaf_csv(self.result_dir).items():
            try:
                time = as_time(stamp)
                area = float(row['area_cm2'])
                if self.start_time <= time <= self.end_time and math.isfinite(area) and area >= 0 and not row.get('quality_flags'):
                    records[stamp] = area
            except (ValueError, TypeError, KeyError):
                continue
        return records

    def _available(self, records):
        stamps = set(records)
        for path in self.image_dir.glob('*.png'):
            try:
                if self.start_time <= as_time(path.stem) <= self.end_time:
                    stamps.add(path.stem)
            except ValueError:
                continue
        return sorted(stamps)

    def options(self):
        days = sorted({stamp[:10] for stamp in self._available(self._records())})
        return {
            'dates': days, 'start_date': days[0] if days else None,
            'end_date': days[-1] if days else None, 'variety': '청상추',
        }

    def _area(self, stamp, records):
        if stamp in records:
            return records[stamp]
        # 기존 생육 결과는 건드리지 않고, 누락된 기록만 같은 검출기로 계산합니다.
        image = self.image_dir / f'{stamp}.png'
        with TemporaryDirectory(prefix='lettuce-value-') as folder:
            result = LeafDetector().detect(image, Path(folder) / 'preview.png', result_dir=folder)
        return result['area_cm2']

    def calculate(self, start_date, end_date):
        try:
            start = date.fromisoformat(start_date)
            end = date.fromisoformat(end_date)
            if start.isoformat() != start_date or end.isoformat() != end_date:
                raise ValueError
        except (ValueError, TypeError):
            raise ValueError('시작일과 종료일을 YYYY-MM-DD 형식으로 선택해 주세요.') from None
        if start >= end:
            raise ValueError('종료일은 시작일보다 뒤여야 합니다.')
        records = self._records()
        stamps = self._available(records)
        start_times = {stamp[11:] for stamp in stamps if stamp[:10] == start_date}
        end_times = {stamp[11:] for stamp in stamps if stamp[:10] == end_date}
        pair = None
        for clock in sorted(start_times & end_times, reverse=True):
            first_stamp, last_stamp = f'{start_date}_{clock}', f'{end_date}_{clock}'
            first_area = self._area(first_stamp, records)
            last_area = self._area(last_stamp, records)
            if first_area is not None and last_area is not None:
                pair = (first_stamp, first_area, last_stamp, last_area)
                break
        if pair is None:
            raise ValueError('선택한 두 날짜에 같은 시각의 유효한 잎 면적 기록이 없습니다.')

        def measurement(stamp, area):
            volume = area * self.THICKNESS_CM
            return {'timestamp': as_time(stamp).isoformat(), 'area_cm2': area,
                    'volume_cm3': volume, 'mass_g': volume * self.DENSITY_G_CM3}

        first = measurement(pair[0], pair[1])
        last = measurement(pair[2], pair[3])
        change = {key: last[key] - first[key] for key in ('area_cm2', 'volume_cm3', 'mass_g')}
        result = {
            'variety': '청상추', 'start': first, 'end': last, 'change': change,
            'assumptions': {'thickness_cm': self.THICKNESS_CM, 'density_g_cm3': self.DENSITY_G_CM3},
            'price': None, 'value_won': None, 'status': 'ok', 'message': '',
        }
        if change['area_cm2'] < 0:
            result.update(status='decreased', message='잎 면적이 감소했습니다. 수확·잎 겹침·측정 오차 가능성이 있어 증가 가치 산정을 보류합니다.')
            return result
        try:
            result['price'] = self.price_client.latest_price()
            value = Decimal(str(change['mass_g'])) / 100 * Decimal(str(result['price']['won_per_100g']))
            result['value_won'] = int(value.quantize(Decimal('1'), rounding=ROUND_HALF_UP))
        except PriceUnavailable as error:
            result.update(status='price_unavailable', message=str(error))
        return result
