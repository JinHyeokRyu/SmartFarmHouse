import webbrowser
from datetime import datetime, timedelta
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Event, Lock
from time import monotonic
from zipfile import ZipFile

from flask import Flask, Response, abort, jsonify, request, send_file, send_from_directory, url_for
from werkzeug.serving import make_server
from werkzeug.utils import safe_join

from scripts.environment_data import EnvironmentData
from scripts.growth_analysis import BASE, DATA_DIR, IMAGE_DIR, RESULT_DIR, GrowthAnalyzer, as_time
from scripts.leaf_area_detect import generate_past_results
from scripts.lettuce_value import LettuceValueCalculator
from scripts.market_price import PublicDataPriceClient
from scripts.placement import recommend_placement
from scripts.weather import SEOUL, fetch_weather, render_card


# 공공데이터포털 일반 인증키를 따옴표 안에 입력한 뒤 서버를 재실행하세요.
API_KEY = ''

HOST = '127.0.0.1'
PORT = 5050
TAB_CLOSE_DELAY = 3
CULTIVATION_START_TIME = datetime(2024, 2, 21, 18)
EXAMPLE_TIME = '2024-02-27 22:30'
app = Flask(__name__, static_folder=BASE / 'frontend', static_url_path='/frontend')
tab_lock = Lock()
analysis_lock = Lock()
shutdown_event = Event()
connected_tabs = 0
shutdown_at = None
value_calculator = LettuceValueCalculator(
    IMAGE_DIR, RESULT_DIR, CULTIVATION_START_TIME, EXAMPLE_TIME,
    price_client=PublicDataPriceClient(API_KEY)
)


@app.get('/api/lettuce-value/options')
def lettuce_value_options():
    return jsonify(value_calculator.options())


@app.get('/api/lettuce-value')
def lettuce_value():
    try:
        # 기존 CSV는 원자적으로 교체되며, 이 계산은 생육 결과 파일에 쓰지 않습니다.
        result = value_calculator.calculate(request.args.get('start'), request.args.get('end'))
        return jsonify(result)
    except ValueError as error:
        return jsonify({'message': str(error)}), 400
    except Exception:
        app.logger.error('상추 가치 계산 중 오류가 발생했습니다.')
        return jsonify({'message': '상추 가치를 계산하지 못했습니다. 이미지 데이터를 확인해 주세요.'}), 500


@app.get('/api/dashboard-connection')
def dashboard_connection():
    # 탭 연결 유지 및 연결 종료 시 열린 탭 수 갱신
    def stream():
        global connected_tabs, shutdown_at
        with tab_lock:
            connected_tabs += 1
            shutdown_at = None
        try:
            while not shutdown_event.is_set():
                yield ': connected\n\n'
                shutdown_event.wait(1)
        finally:
            with tab_lock:
                connected_tabs -= 1
                if not connected_tabs:
                    shutdown_at = monotonic() + TAB_CLOSE_DELAY

    return Response(stream(), mimetype='text/event-stream', headers={'Cache-Control': 'no-cache'})


# 마지막 탭 종료 후 새로고침 대기 시간 확인
def all_dashboard_tabs_closed():
    with tab_lock:
        return shutdown_at is not None and monotonic() >= shutdown_at


@app.get('/')
def dashboard():
    return send_from_directory(BASE, 'index.html')


# 시연 시각 기준 환경 기록 반환
@app.get('/api/environment')
def environment():
    analyzer = EnvironmentData(cultivation_start=CULTIVATION_START_TIME)
    result = analyzer.get_dashboard(as_time(EXAMPLE_TIME))
    return jsonify(result)


@app.get('/api/placement')
def placement():
    """품종별 화분 배치 추천 결과를 JSON으로 반환합니다."""
    variety = request.args.get('variety', '청치마').strip() or '청치마'
    try:
        # 날씨 값이 모두 전달된 경우 AI 판단과 동일한 보정값으로 계산합니다.
        weather = {}
        for key in ('rad', 'max', 'min'):
            raw = request.args.get(key)
            if raw is not None and raw != '':
                weather[key] = float(raw)
        result = recommend_placement(variety, weather if len(weather) == 3 else None)
        return jsonify(result)
    except Exception:
        app.logger.exception('화분 배치 추천 계산 중 오류가 발생했습니다.')
        return jsonify({
            'error': 'placement_calculation_failed',
            'message': '화분 배치 추천 결과를 계산하지 못했습니다.'
        }), 500


# 요청 위치(기본 서울)의 오늘 날씨와 날씨 카드 반환
@app.get('/api/weather')
def weather():
    try:
        lat = float(request.args.get('lat', SEOUL[0]))
        lon = float(request.args.get('lon', SEOUL[1]))
    except ValueError:
        abort(400)
    if not (-90 <= lat <= 90 and -180 <= lon <= 180):
        abort(400)
    try:
        data = fetch_weather(lat, lon)
        data['html'] = render_card(data, request.args.get('name', '서울'))
        return jsonify(data)
    except Exception:
        app.logger.exception('날씨 조회 중 오류가 발생했습니다.')
        return jsonify({'error': 'weather_fetch_failed'}), 502


# 잎 면적 분석 결과와 과거 기록 반환
@app.get('/api/growth')
def growth():
    with analysis_lock:
        if shutdown_event.is_set():
            abort(503)
        analyzer = GrowthAnalyzer(CULTIVATION_START_TIME)
        result = analyzer.analyze(EXAMPLE_TIME)
        image = result['image']
        capture_time = as_time(image['timestamp'])
        filename = f'{capture_time:%Y-%m-%d_%H%M}.png'
        result['preview_url'] = None
        if 'missing_image' not in image['quality_flags']:
            result['preview_url'] = url_for('growth_preview', filename=filename)
        result['history'] = analyzer.get_leaf_history(capture_time)
    return jsonify(result)


@app.get('/growth-images/<filename>')
def growth_preview(filename):
    image_path = safe_join(RESULT_DIR / 'img', filename)
    if image_path is None or not filename.endswith('.png'):
        abort(404)
    # 분석 이미지 저장이 끝난 뒤 미리보기 읽기
    with analysis_lock:
        if not Path(image_path).is_file():
            abort(404)
        image = BytesIO(Path(image_path).read_bytes())
    return send_file(image, mimetype='image/png', download_name=filename)


# 데이터와 과거 잎 면적 결과를 임시 폴더에서 준비
def initialize_data():
    if not DATA_DIR.is_dir():
        print('data.zip 압축을 풉니다.')
        with TemporaryDirectory(dir=BASE) as folder:
            with ZipFile(BASE / 'data.zip') as archive:
                archive.extractall(folder)
            (Path(folder) / DATA_DIR.name).rename(DATA_DIR)

    if not RESULT_DIR.is_dir():
        capture_time = as_time(EXAMPLE_TIME).replace(minute=0, second=0, microsecond=0)
        end_time = capture_time - timedelta(hours=1)
        print(f'{end_time:%Y-%m-%d %H:%M}까지 과거 잎 면적을 생성합니다.')
        with TemporaryDirectory(dir=BASE) as folder:
            staged_results = Path(folder) / RESULT_DIR.name
            staged_results.mkdir()
            generate_past_results(IMAGE_DIR, staged_results, f'{end_time:%Y-%m-%d_%H%M}')
            staged_results.rename(RESULT_DIR)


if __name__ == '__main__':
    with make_server(HOST, PORT, app, threaded=True) as server:
        initialize_data()
        url = f'http://{HOST}:{server.server_port}/'
        print(f'대시보드 주소 {url}')
        try:
            opened = webbrowser.open(url, new=2)
        except (OSError, webbrowser.Error):
            opened = False
        if not opened:
            print('브라우저에서 위 주소를 열어 주세요.')
        server.timeout = 1
        try:
            while not all_dashboard_tabs_closed():
                server.handle_request()
        except KeyboardInterrupt:
            pass
        finally:
            shutdown_event.set()
            # 진행 중인 생육 결과 저장을 기다린 뒤 서버 종료
            with analysis_lock:
                print('대시보드 서버를 종료합니다.')
