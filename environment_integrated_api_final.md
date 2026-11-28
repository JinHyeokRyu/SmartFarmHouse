# 환경변수 통합조회 API 확정 명세

## 원본 검증

- `Environment_Data.xlsx`: `Sheet1`(데이터), `Data_notes`(단위·출처 설명).
- 헤더 포함 4,328행, 관측 4,327건, 5열. 기간: 2024-02-21 17:00–2024-03-22 18:00. 모든 인접 시각 차이는 10분, 중복·결측 셀 없음.
- 컬럼(순서 고정): `timestamp (YYYY-MM-DD HH:mm)`(Excel datetime), `humidity (%)`(숫자, %), `soil_ph (pH)`(숫자, pH), `soil_moisture (% VWC)`(숫자, 체적 수분 %), `ppfd (µmol/m²/s)`(숫자, µmol/m²/s).
- 타임존은 원본에 미지정. 원본 로컬 시각을 그대로 사용하며 UTC 변환·오프셋 부착을 하지 않는다.
- 기준일 2024-02-27 00:00–22:30의 관측은 136개로 요구 조건과 일치한다. 원본 첫날은 17:00 시작이므로 그날의 자정 이후 DLI 전체는 계산할 수 없다.
- `Data_notes`에 따르면 습도는 실측·선형 보간·151개 결측 보완(이전 값, 선두는 이후 값)이 혼합되어 있다. pH·수분·PPFD는 합성 시연 데이터이다. 완전한 실측 데이터로 해석하면 안 된다. 파일은 화분 1 시연 데이터로 사용하며 원본을 수정하지 않는다.

## 요청

- Host: `http://127.0.0.1:5000`
- Method: `GET`
- Endpoint: `/api/environment`
- 인증 없음. 응답 Content-Type: `application/json`.
- 기준 시각: `app.py`의 `EXAMPLE_TIME = '2024-02-27 22:30'`.
- `pot_id`: 선택적 integer, 기본값 1, 허용값 1·2.
- 정수 문법: 선택적 부호와 ASCII 숫자. 빈 값·공백·소수·문자열·중복 `pot_id`는 400. 그 밖의 query key는 무시한다.
- 파일: 1 → `data/Environment_Data.xlsx`, 2 → `data/pot_2_environment.xlsx`.

## 성공 (200)

최상위 키는 `pot_id`, `metrics`만 사용한다. 아래는 구조 예시이며 실제 series는 지표마다 136개이다.

```json
{"pot_id":1,"metrics":[{"metric":"dli","current_value":12.34,"series":[{"timestamp":"2024-02-27T00:00:00","value":0.0},{"timestamp":"2024-02-27T22:30:00","value":12.34}]}]}
```

- `metrics`: `dli`, `humidity`, `soil_ph`, `soil_moisture` 순서의 객체 정확히 4개.
- 각 객체 키는 `metric`, `current_value`, `series`.
- 각 series 항목은 `timestamp`(오프셋 없는 ISO 8601 초 단위), `value`(숫자 또는 null).
- 기준일 00:00부터 22:30까지 양끝 포함 10분 간격, 시간 오름차순 136개. 합계 544개.
- `current_value`는 마지막 series 값과 같다. 숫자는 표시용 반올림 없이 계산·원본 값을 반환한다. 프론트엔드 현재값 표시는 소수 둘째 자리까지 한다.
- 시각/측정값 누락, 비수치·비유한 측정값은 해당 지표에서 null. 시각을 제거하거나 0·이전 값으로 보완하지 않는다.
- 원본 컬럼 불일치·날짜 파싱 실패·기준일 중복/10분 격자 이탈 시 서버 오류로 처리한다.
- 이름·단위·색상·관리 범위는 프론트엔드 소유이며 응답에서 제외한다.

### DLI

원본 PPFD의 단위는 `µmol/m²/s`, DLI 단위는 `mol/m²/day`.

```
DLI[00:00] = 0 (00:00 PPFD가 유효할 때)
DLI[t] = DLI[t-10분] + (PPFD[t-10분] + PPFD[t]) / 2 × 600 / 1,000,000
```

자정 PPFD 또는 누적 구간에 필요한 관측값이 하나라도 누락되면 그 시각부터 당일 이후 DLI는 계속 null이다. 자정 PPFD가 없으면 자정 DLI도 null이다. 이후 유효값으로 누적을 재시작하지 않는다.

## 오류

오류 응답은 성공 스키마와 별도로 `{"error":{"code":"...","message":"..."}}` 형식이다. 내부 경로·스택은 노출하지 않는다.

| HTTP | code | 조건 |
|---|---|---|
| 400 | invalid_pot_id | 정수 문법 위반 또는 중복 파라미터 |
| 400 | unsupported_pot_id | 정수지만 1·2 이외 |
| 404 | data_file_not_found | 매핑된 엑셀 파일 누락 |
| 500 | internal_server_error | 파일 손상, 스키마 오류, 기타 서버 오류 |

## 화분 2 생성 및 데이터 준비

`python -m scripts.generate_environment_dummy`는 원본 구조·시트·기간·행 수를 유지하여 새 파일을 ZIP에 추가한다. 이미 존재하면 덮어쓰지 않고 중단한다. 시드 `20240227`, 원본에 지표별 오프셋·일주기·AR(1) 잡음을 적용하고 물리적 범위(습도/수분 0–100, pH 0–14, PPFD ≥0)로 제한한다. 원본 야간 PPFD 0은 유지한다. 생성값은 시연용이며 실측이 아니다. 생성 후 기존 ZIP 154개 멤버의 SHA-256과 개수를 검증한다.

`python app.py`는 최초 data 전체를 해제하고, 기존 data 폴더가 있으면 누락된 환경 파일만 ZIP에서 추가한다. 기존 파일·생육 데이터는 덮어쓰지 않는다.
