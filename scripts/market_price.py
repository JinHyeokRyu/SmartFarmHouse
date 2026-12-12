"""공공데이터포털 aT 최근일자 소매가격 조회. 설정 파일에는 서비스키 하나만 필요합니다."""
import json
import os
import re
from datetime import datetime, timedelta, timezone
from decimal import Decimal, InvalidOperation
from pathlib import Path
from time import monotonic
from urllib.error import HTTPError
from urllib.parse import unquote, urlencode
from urllib.request import urlopen


class PriceUnavailable(Exception):
    """시장가격을 사용할 수 없을 때 사용자에게 전달할 안내."""


class PublicDataPriceClient:
    URL = 'https://apis.data.go.kr/B552845/recent/price'
    FILTERS = {'se_cd': '01', 'ctgry_cd': '200', 'item_cd': '214', 'vrty_cd': '02', 'grd_cd': '04'}

    def __init__(self, config_path=None):
        self.config_path = Path(config_path) if config_path is not None else Path(__file__).resolve().parents[1] / 'market_config.json'
        self.cached = None

    def _service_key(self):
        key = os.environ.get('DATA_GO_KR_SERVICE_KEY', '').strip()
        if not key:
            try:
                config = json.loads(self.config_path.read_text(encoding='utf-8-sig'))
                if not isinstance(config, dict) or not isinstance(config.get('SERVICE_KEY', ''), str):
                    raise ValueError
                key = config.get('SERVICE_KEY', '').strip()
            except FileNotFoundError:
                key = ''
            except (OSError, ValueError):
                raise PriceUnavailable('시장가격 설정 파일 형식을 확인해 주세요.') from None
        if not key:
            raise PriceUnavailable('공공데이터포털 인증키가 설정되지 않아 금액을 계산할 수 없습니다.')
        # Encoding/Decoding 키 모두 지원. urlencode에서 정확히 한 번만 인코딩합니다.
        return unquote(key)

    @staticmethod
    def _number(value):
        try:
            number = Decimal(str(value).replace(',', '').strip())
            return number if number.is_finite() and number > 0 else None
        except InvalidOperation:
            return None

    @classmethod
    def _per_100g(cls, row):
        per_kg = cls._number(row.get('exmn_dd_cnvs_prc'))
        if per_kg is not None:
            return per_kg / 10
        price = cls._number(row.get('exmn_dd_prc'))
        unit = str(row.get('unit', '')).strip().lower()
        if unit in ('g', 'kg'):
            size = cls._number(row.get('unit_sz'))
        else:
            match = re.fullmatch(r'(\d+(?:\.\d+)?)\s*(kg|g)', unit)
            size, unit = (cls._number(match[1]), match[2]) if match else (None, '')
        if price is None or size is None or unit not in ('g', 'kg'):
            return None
        return price * 100 / (size * (1000 if unit == 'kg' else 1))

    def latest_price(self):
        key = self._service_key()
        today = datetime.now(timezone(timedelta(hours=9))).date()
        if self.cached and self.cached[0] == key and self.cached[1] == today and monotonic() - self.cached[2] < 300:
            return self.cached[3]
        params = {
            'serviceKey': key, 'returnType': 'JSON', 'pageNo': 1, 'numOfRows': 100,
            **{f'cond[{field}::EQ]': value for field, value in self.FILTERS.items()},
        }
        try:
            with urlopen(f'{self.URL}?{urlencode(params)}', timeout=10) as response:
                payload = json.load(response)
            root = payload.get('response', payload)
            header = root['header']
            code = str(header.get('resultCode', ''))
            if code not in ('00', '000', '0000', '0'):
                raise PriceUnavailable('시장가격 API가 오류를 반환했습니다. 활용신청 승인 상태와 인증키를 확인해 주세요.')
            body = root['body']
            items = body.get('items') or []
            if isinstance(items, dict):
                items = items.get('item') or []
            if isinstance(items, dict):
                items = [items]
            candidates = []
            for item in items:
                row = item.get('item', item)
                # 서버가 필터를 무시한 경우에도 다른 품목/도매가격은 사용하지 않습니다.
                if any(str(row.get(field, '')).zfill(len(value)) != value for field, value in self.FILTERS.items()):
                    continue
                stamp = str(row.get('exmn_ymd', '')).strip()
                try:
                    survey = datetime.strptime(stamp.replace('-', ''), '%Y%m%d').date()
                except ValueError:
                    continue
                price = self._per_100g(row)
                if survey <= today and price is not None:
                    candidates.append((survey, price))
            if not candidates:
                raise PriceUnavailable('청상추·상품의 유효한 최근 소매가격이 없습니다.')
            survey, price = max(candidates, key=lambda pair: pair[0])
            result = {
                'source': 'aT 공공데이터포털', 'variety': '청상추', 'grade': '상품',
                'region': '전국 평균', 'survey_date': survey.isoformat(),
                'won_per_100g': float(price), 'basis': 'latest',
            }
            self.cached = (key, today, monotonic(), result)
            return result
        except PriceUnavailable:
            raise
        except HTTPError as error:
            if error.code in (401, 403):
                raise PriceUnavailable('인증이 거부됐습니다. 공공데이터포털 서비스키와 해당 API의 활용신청 승인 상태를 확인해 주세요.') from None
            raise PriceUnavailable('시장가격 서버가 요청을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.') from None
        except Exception:
            # URL과 원격 예외 원문에 포함될 수 있는 인증키를 로그/화면에 노출하지 않습니다.
            raise PriceUnavailable('시장가격을 불러오지 못했습니다. 인터넷 연결과 인증키를 확인해 주세요.') from None
