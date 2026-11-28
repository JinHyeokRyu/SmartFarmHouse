"""Append reproducible pot 2 demo data, preserving every existing ZIP member.

Run once with: python -m scripts.generate_environment_dummy
"""
from io import BytesIO
import hashlib
import math
import random
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED

from openpyxl import load_workbook

BASE = Path(__file__).resolve().parents[1]

SEED = 20240227
MEMBER = 'data/pot_2_environment.xlsx'


def generate():
    archive_path = BASE / 'data.zip'
    with ZipFile(archive_path) as archive:
        before = {i.filename: hashlib.sha256(archive.read(i)).hexdigest()
                  for i in archive.infolist()}
        if MEMBER in before:
            raise ValueError('Pot 2 already exists; refusing to overwrite archive data.')
        source = archive.read('data/Environment_Data.xlsx')
    workbook = load_workbook(BytesIO(source))
    sheet = workbook['Sheet1']
    rng = random.Random(SEED)
    noise = [0.0] * 4
    for row in sheet.iter_rows(min_row=2):
        time = row[0].value
        phase = 2 * math.pi * (time.hour + time.minute / 60) / 24
        for i in range(4):
            noise[i] = 0.9 * noise[i] + rng.gauss(0, [0.3, 0.003, 0.08, 1.5][i])
        humidity, ph, moisture, ppfd = [c.value for c in row[1:]]
        values = [
            round(min(100, max(0, humidity + 4 + 1.5 * math.cos(phase) + noise[0])), 2),
            round(min(14, max(0, ph - 0.18 + 0.025 * math.sin(phase) + noise[1])), 2),
            round(min(100, max(0, moisture - 3 + 0.6 * math.cos(phase) + noise[2])), 2),
            round(max(0, ppfd * (0.87 + 0.025 * math.sin(phase)) + noise[3]), 1)
            if ppfd > 0 else 0,
        ]
        for cell, value in zip(row[1:], values):
            cell.value = value
    notes = workbook['Data_notes']
    notes.append(['Pot 2', 'SYNTHETIC demo',
                  f'Seed {SEED}; source-aligned timestamps; bounded offsets, daily cycles and AR(1) noise.'])
    output = BytesIO()
    workbook.save(output)
    with ZipFile(archive_path, 'a', compression=ZIP_DEFLATED) as archive:
        archive.writestr(MEMBER, output.getvalue())
    with ZipFile(archive_path) as archive:
        assert len(archive.namelist()) == len(before) + 1
        assert all(hashlib.sha256(archive.read(name)).hexdigest() == digest
                   for name, digest in before.items())
    print(f'Added {MEMBER}; preserved all {len(before)} existing ZIP members.')


if __name__ == '__main__':
    generate()
