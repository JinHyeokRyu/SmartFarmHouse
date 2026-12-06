# 상추 스마트팜

## 환경 설정

실행에 필요한 라이브러리를 설치합니다. (Python 3.9 기준)

```powershell
python -m pip install -r requirements.txt
```

## 실행 방법

```powershell
python app.py
```

첫 실행 시, 필요한 데이터와 과거 분석 결과를 준비합니다.<br>
기본적으로 실행 시 서버가 실행되며 기본 브라우저에서 대시보드가 열립니다.<br>
창 종료 시 서버는 자동으로 종료되며, 터미널에서 직접 Ctrl+C를 통해 종료할 수도 있습니다.

## Python 화분 배치 추천 기능

화분 배치 추천 계산은 `scripts/placement.py`에서 Python으로 처리합니다.
Flask의 `/api/placement?variety=청치마` API가 계산 결과를 JSON으로 전달하고,
`frontend/js/dashboard.js`가 그 결과를 기존 대시보드 화면에 표시합니다.

실행은 기존과 동일하게 프로젝트 폴더에서 진행합니다.

```powershell
python -m pip install -r requirements.txt
python app.py
```

브라우저에서 `index.html` 파일을 직접 더블 클릭하는 방식이 아니라,
`python app.py`로 Flask 서버를 실행한 뒤 표시되는 주소(기본 `http://127.0.0.1:5000/`)로 접속해야
Python 화분 배치 추천 API를 사용할 수 있습니다.
