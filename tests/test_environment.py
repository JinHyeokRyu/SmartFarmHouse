"""Run with python -m unittest discover -s tests -v."""
from datetime import datetime, timedelta
from io import BytesIO
import hashlib
import math
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
from zipfile import ZipFile

from openpyxl import Workbook, load_workbook
import app as server
from scripts import environment_analysis as env


class EnvironmentTests(unittest.TestCase):
    def setUp(self):
        self.client = server.app.test_client()

    def test_both_pots_match_every_excel_value_and_independent_dli(self):
        for pot in (1, 2):
            with self.subTest(pot=pot):
                response = self.client.get(f'/api/environment?pot_id={pot}')
                self.assertEqual(response.status_code, 200)
                self.assertEqual(response.mimetype, 'application/json')
                data = response.get_json()
                self.assertEqual(set(data), {'pot_id', 'metrics'})
                self.assertEqual(data['pot_id'], pot)
                self.assertEqual([m['metric'] for m in data['metrics']],
                                 ['dli', 'humidity', 'soil_ph', 'soil_moisture'])
                with ZipFile(server.BASE / 'data.zip') as archive:
                    workbook = load_workbook(BytesIO(archive.read('data/' + env.FILES[pot])), data_only=True)
                rows = [row for row in list(workbook['Sheet1'].values)[1:]
                        if datetime(2024, 2, 27) <= row[0] <= datetime(2024, 2, 27, 22, 30)]
                workbook.close()
                self.assertEqual(len(rows), 136)
                for m in data['metrics']:
                    self.assertEqual(set(m), {'metric', 'current_value', 'series'})
                    self.assertEqual(len(m['series']), 136)
                    self.assertEqual(m['current_value'], m['series'][-1]['value'])
                self.assertEqual(sum(len(m['series']) for m in data['metrics']), 544)
                for i, row in enumerate(rows):
                    for m in data['metrics']:
                        self.assertEqual(m['series'][i]['timestamp'], row[0].isoformat())
                    for m, value in zip(data['metrics'][1:], row[1:4]):
                        self.assertEqual(m['series'][i]['value'], value)
                    expected = math.fsum((rows[j-1][4] + rows[j][4]) * 0.0003 for j in range(1, i+1))
                    self.assertAlmostEqual(data['metrics'][0]['series'][i]['value'], expected, places=10)
                print('pot', pot, 'current values:', [m['current_value'] for m in data['metrics']])
        self.assertEqual(self.client.get('/api/environment').get_json(),
                         self.client.get('/api/environment?pot_id=1').get_json())

    def test_invalid_parameters(self):
        for value in ('', 'abc', '1.0', '1.5', ' ', '1&pot_id=2', '1e0'):
            response = self.client.get('/api/environment?pot_id=' + value)
            self.assertEqual(response.status_code, 400, value)
            self.assertEqual(response.json['error']['code'], 'invalid_pot_id')
        for value in ('0', '3', '-1', '999'):
            response = self.client.get('/api/environment?pot_id=' + value)
            self.assertEqual(response.status_code, 400)
            self.assertEqual(response.json['error']['code'], 'unsupported_pot_id')

    def test_missing_and_corrupt_files(self):
        with TemporaryDirectory() as folder, patch.object(env, 'DATA_DIR', Path(folder)):
            response = self.client.get('/api/environment')
            self.assertEqual(response.status_code, 404)
            self.assertEqual(response.json['error']['code'], 'data_file_not_found')
            (Path(folder) / env.FILES[1]).write_bytes(b'corrupt')
            with self.assertLogs(server.app.logger, level='ERROR'):
                response = self.client.get('/api/environment')
            self.assertEqual(response.status_code, 500)
            self.assertEqual(response.json['error']['code'], 'internal_server_error')

    def test_missing_observations_and_midnight_do_not_restart_dli(self):
        for missing in (0, 2):
            with TemporaryDirectory() as folder, patch.object(env, 'DATA_DIR', Path(folder)):
                workbook = Workbook()
                sheet = workbook.active
                sheet.title = 'Sheet1'
                sheet.append(env.HEADERS)
                start = datetime(2024, 2, 27)
                for i in range(136):
                    if i != missing:
                        sheet.append([start + timedelta(minutes=10*i), None if i == 3 else 50, 6, 40, 100])
                workbook.save(Path(folder) / env.FILES[1])
                result = env.analyze_environment(1, server.EXAMPLE_TIME)['metrics']
                self.assertEqual(len(result[0]['series']), 136)
                self.assertTrue(all(p['value'] is None for p in result[0]['series'][missing:]))
                self.assertIsNone(result[1]['series'][missing]['value'])
                self.assertIsNone(result[1]['series'][3]['value'])
                self.assertEqual(result[1]['series'][4]['value'], 50)
                if missing:
                    self.assertEqual(result[0]['series'][0]['value'], 0)
                    self.assertAlmostEqual(result[0]['series'][1]['value'], .06)

    def test_data_initialization_new_and_existing_directory(self):
        with TemporaryDirectory() as folder:
            base = Path(folder)
            data = base / 'data'
            results = base / 'results'
            results.mkdir()  # Skip unrelated image preparation in this focused test.
            (base / 'data.zip').symlink_to(server.BASE / 'data.zip')
            with patch.multiple(server, BASE=base, DATA_DIR=data, RESULT_DIR=results):
                server.initialize_data()
                before = {p.relative_to(data): hashlib.sha256(p.read_bytes()).hexdigest()
                          for p in data.rglob('*') if p.is_file()}
                (data / env.FILES[2]).unlink()
                server.initialize_data()
                after = {p.relative_to(data): hashlib.sha256(p.read_bytes()).hexdigest()
                         for p in data.rglob('*') if p.is_file()}
                self.assertEqual(before, after)

    def test_growth_and_static_routes(self):
        response = self.client.get('/api/growth')
        self.assertEqual(response.status_code, 200)
        self.assertIn('history', response.json)
        self.assertTrue(response.json['history'])
        if response.json['preview_url']:
            with self.client.get(response.json['preview_url']) as preview:
                self.assertEqual(preview.status_code, 200)
        for url in ('/', '/frontend/js/dashboard.js', '/frontend/js/growth.js'):
            with self.client.get(url) as response:
                self.assertEqual(response.status_code, 200)


if __name__ == '__main__':
    unittest.main()
