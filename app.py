import re
import webbrowser
from datetime import timedelta
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Event, Lock
from time import monotonic
from zipfile import ZipFile

from flask import Flask, Response, abort, jsonify, request, send_file, send_from_directory, url_for
from werkzeug.serving import make_server
from werkzeug.utils import safe_join

from scripts.growth_analysis import BASE, DATA_DIR, IMAGE_DIR, RESULT_DIR, GrowthAnalyzer, as_time
from scripts.leaf_area_detect import generate_past_results
from scripts.environment_analysis import analyze_environment, FILES


HOST = '127.0.0.1'
PORT = 5000
TAB_CLOSE_DELAY = 3
EXAMPLE_TIME = '2024-02-27 22:30'
app = Flask(__name__, static_folder=BASE / 'frontend', static_url_path='/frontend')
tab_lock = Lock()
analysis_lock = Lock()
shutdown_event = Event()
connected_tabs = 0
shutdown_at = None


@app.get('/api/dashboard-connection')
def dashboard_connection():
    # 브라우저가 닫히면 연결이 끊어지고 finally가 실행됩니다.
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


# 마지막 탭이 닫힌 뒤 새로고침할 시간을 잠깐 둡니다.
def all_dashboard_tabs_closed():
    with tab_lock:
        return shutdown_at is not None and monotonic() >= shutdown_at


@app.get('/')
def dashboard():
    return send_from_directory(BASE, 'index.html')


@app.get('/api/growth')
def growth():
    with analysis_lock:
        if shutdown_event.is_set():
            abort(503)
        analyzer = GrowthAnalyzer()
        result = analyzer.analyze(EXAMPLE_TIME)
        image = result['image']
        capture_time = as_time(image['timestamp'])
        filename = f'{capture_time:%Y-%m-%d_%H%M}.png'
        result['preview_url'] = None
        if 'missing_image' not in image['quality_flags']:
            result['preview_url'] = url_for('growth_preview', filename=filename)
        result['history'] = analyzer.get_leaf_history(capture_time)
    return jsonify(result)


@app.get('/api/environment')
def environment():
    values = request.args.getlist('pot_id')
    if len(values) > 1 or (values and not re.fullmatch(r'[+-]?[0-9]+', values[0])):
        return jsonify(error={'code': 'invalid_pot_id', 'message': 'pot_id must be an integer.'}), 400
    try:
        pot_id = int(values[0]) if values else 1
    except ValueError:
        return jsonify(error={'code': 'invalid_pot_id', 'message': 'pot_id must be an integer.'}), 400
    if pot_id not in FILES:
        return jsonify(error={'code': 'unsupported_pot_id', 'message': 'Supported pot IDs are 1 and 2.'}), 400
    try:
        return jsonify(analyze_environment(pot_id, EXAMPLE_TIME))
    except FileNotFoundError:
        return jsonify(error={'code': 'data_file_not_found', 'message': 'Environment data file is missing.'}), 404
    except Exception:
        app.logger.exception('Environment analysis failed')
        return jsonify(error={'code': 'internal_server_error', 'message': 'Unable to read environment data.'}), 500


@app.get('/growth-images/<filename>')
def growth_preview(filename):
    image_path = safe_join(RESULT_DIR, filename)
    if image_path is None or not filename.endswith('.png'):
        abort(404)
    # 분석이 같은 PNG를 저장하는 동안 미리보기를 읽지 않습니다.
    with analysis_lock:
        if not Path(image_path).is_file():
            abort(404)
        image = BytesIO(Path(image_path).read_bytes())
    return send_file(image, mimetype='image/png', download_name=filename)


# 필요한 폴더를 준비한 뒤 임시 위치에서 옮깁니다.
def initialize_data():
    if not DATA_DIR.is_dir():
        print('data.zip 압축을 풉니다.')
        with TemporaryDirectory(dir=BASE) as folder:
            with ZipFile(BASE / 'data.zip') as archive:
                archive.extractall(folder)
            (Path(folder) / DATA_DIR.name).rename(DATA_DIR)

    # 기존 data 폴더도 신규 환경 파일만 보완하며 기존 파일은 덮어쓰지 않습니다.
    missing = [name for name in FILES.values() if not (DATA_DIR / name).is_file()]
    if missing:
        with ZipFile(BASE / 'data.zip') as archive:
            for name in missing:
                with TemporaryDirectory(dir=BASE) as folder:
                    staged = Path(folder) / name
                    staged.write_bytes(archive.read(f'data/{name}'))
                    staged.rename(DATA_DIR / name)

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
            # 진행 중인 생육 결과 저장이 끝나면 서버를 종료합니다.
            with analysis_lock:
                print('대시보드 서버를 종료합니다.')
