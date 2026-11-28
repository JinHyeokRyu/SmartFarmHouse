"""Read the environment workbook and build the integrated daily response."""
from datetime import timedelta
import math
from numbers import Real

from openpyxl import load_workbook

from .growth_analysis import DATA_DIR, as_time

FILES = {1: 'Environment_Data.xlsx', 2: 'pot_2_environment.xlsx'}
HEADERS = ('timestamp (YYYY-MM-DD HH:mm)', 'humidity (%)', 'soil_ph (pH)',
           'soil_moisture (% VWC)', 'ppfd (µmol/m²/s)')


def number(value):
    return float(value) if isinstance(value, Real) and not isinstance(value, bool) and math.isfinite(value) else None


def analyze_environment(pot_id, time):
    end = as_time(time)
    start = end.replace(hour=0, minute=0, second=0, microsecond=0)
    if end.second or end.microsecond or end.minute % 10:
        raise ValueError('Reference time must be on the 10-minute grid.')
    workbook = load_workbook(DATA_DIR / FILES[pot_id], read_only=True, data_only=True)
    try:
        rows = workbook['Sheet1'].iter_rows(values_only=True)
        if tuple(next(rows)) != HEADERS:
            raise ValueError('Unexpected environment columns.')
        observations = {}
        for row in rows:
            stamp = as_time(row[0])
            if start <= stamp <= end:
                if stamp in observations or stamp.second or stamp.microsecond or stamp.minute % 10:
                    raise ValueError('Duplicate or off-grid environment timestamp.')
                observations[stamp] = [number(v) for v in row[1:5]]
    finally:
        workbook.close()

    series = {key: [] for key in ('dli', 'humidity', 'soil_ph', 'soil_moisture')}
    stamp = start
    previous_ppfd = None
    cumulative = 0.0
    while stamp <= end:
        humidity, ph, moisture, ppfd = observations.get(stamp, [None] * 4)
        if ppfd is None or (stamp != start and previous_ppfd is None):
            cumulative = None
        elif stamp != start and cumulative is not None:
            cumulative += (previous_ppfd + ppfd) / 2 * 600 / 1_000_000
        for key, value in zip(series, (cumulative, humidity, ph, moisture)):
            series[key].append({'timestamp': stamp.isoformat(), 'value': value})
        previous_ppfd = ppfd
        stamp += timedelta(minutes=10)
    return {'pot_id': pot_id, 'metrics': [
        {'metric': key, 'current_value': points[-1]['value'], 'series': points}
        for key, points in series.items()
    ]}
