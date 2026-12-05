import csv
import math
from pathlib import Path
from tempfile import TemporaryDirectory

import cv2
import numpy as np
from PIL import Image


# 픽셀을 면적으로 환산
CM2_PER_PX2 = 400 / (217.2 * 228)
RESULT_DIR = Path(__file__).resolve().parents[1] / 'results'
RESULT_FILE = 'leaf_areas.csv'


# CSV의 분석 결과를 촬영 시각별로 가져오기
def read_leaf_csv(result_dir):
    path = result_dir / RESULT_FILE
    if not path.is_file():
        return {}
    with path.open(encoding='utf-8-sig', newline='') as file:
        return {row['timestamp']: row for row in csv.DictReader(file)}


class LeafDetector:
    def __init__(self, settings=None):

        segmentation_settings = {
            'hsv_lower': [25, 65, 35],
            'hsv_upper': [95, 255, 255],
            'minimum_area_px': 150,
            'minimum_brightness': 30,
            'maximum_seed_distance_px': 90,
            'edge_margin_px': 3,
        }
        self.settings = settings if settings is not None else segmentation_settings


    # 이미지에서 잎 후보 영역 찾기
    def _find_candidate(self, rgb):

        height, width = rgb.shape[:2]
        image = rgb.copy()
        empty = np.zeros(image.shape[:2], dtype=np.uint8)

        # 어두운 이미지인지 확인
        if image.mean() < self.settings['minimum_brightness']:
            return image, empty, None, ['dark_image']

        # color space 변경
        hsv = cv2.cvtColor(image, cv2.COLOR_RGB2HSV)    # RGB -> HSV

        # 초록색 계열 후보 픽셀 탐지
        mask = cv2.inRange(hsv, np.array(self.settings['hsv_lower']), np.array(self.settings['hsv_upper']))
        
        # morphology filter로 후보 픽셀들이 하나의 segment로 연결되도록 만들기
        kernel = np.ones((3, 3), np.uint8)
        mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, kernel)
        mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, kernel)

        # segment들 중에서 후보 segment 추출
        count, labels, stats, centers = cv2.connectedComponentsWithStats(mask)
        candidates = []
        for label in range(1, count):
            # 일정 크기 이상
            if stats[label, cv2.CC_STAT_AREA] >= self.settings['minimum_area_px']:
                # 이미지 중앙과의 거리 계산
                distance = math.hypot(centers[label][0] - width / 2, centers[label][1] - height / 2)
                candidates.append((distance, label))

        # 후보 없을 때 -> 잎 못 찾음 (오류)
        if not candidates:
            return image, empty, None, ['leaf_not_found']

        # 이미지 중앙에 가장 가까운 잎 덩어리 선택
        distance, label = min(candidates)
        selected = np.uint8(labels == label) * 255
        flags = []

        # 설정 기준보다 멀리 떨어져 있음 -> 잎 segment가 아닐 수 있음
        if distance > self.settings['maximum_seed_distance_px']:
            flags.append('plant_position_uncertain')

        # 가장 자리에 닿는지 확인 -> 옆의 식물과 겹치거나 이미지에서 잘렸을 수 있음
        margin = self.settings['edge_margin_px']
        if (selected[:margin].any() or selected[-margin:].any()
                or selected[:, :margin].any() or selected[:, -margin:].any()):
            flags.append('crop_edge_or_overlap')

        area = int(np.count_nonzero(selected))
        return image, selected, area, flags


    # 이미지 저장
    def _save_preview(self, image, mask, save_path):
        overlay = image.copy()
        overlay[mask > 0] = (image[mask > 0] * 0.5 + np.array([255, 40, 80]) * 0.5).astype(np.uint8)

        # original image, masked image, overlay image 결과
        images = np.concatenate([image, np.repeat(mask[:, :, None], 3, axis=2), overlay], axis=1)
        Image.fromarray(images).save(save_path)


    def detect(self, image_path, save_path, *, result_dir=None):
        image_path = Path(image_path)
        with Image.open(image_path) as image:
            rgb = np.array(image.convert('RGB'))

        # 잎 영역 탐지 및 결과 저장
        rgb, mask, area, flags = self._find_candidate(rgb)
        area_px2 = area if not flags else None
        result = dict(timestamp=image_path.stem,
                    #   width=int(rgb.shape[1]),
                    #   height=int(rgb.shape[0]),
                    #   area_unit='px^2',
                    area_px2=area_px2,
                    area_cm2=area_px2 * CM2_PER_PX2 if area_px2 is not None else None,
                    candidate_area_px2=area,
                    quality_flags=flags)
        
        # 비교 이미지, 판정 결과 저장
        path = Path(save_path)
        path.parent.mkdir(parents=True, exist_ok=True)
        self._save_preview(rgb, mask, path)
        result_dir = Path(result_dir) if result_dir is not None else path.parent
        result_dir.mkdir(parents=True, exist_ok=True)
        rows = read_leaf_csv(result_dir)
        rows[image_path.stem] = {**result, 'quality_flags': '|'.join(flags)}
        with TemporaryDirectory(dir=result_dir) as folder:
            temp_path = Path(folder) / RESULT_FILE
            with temp_path.open('w', encoding='utf-8-sig', newline='') as file:
                writer = csv.DictWriter(file, fieldnames=result.keys())
                writer.writeheader()
                writer.writerows(rows.values())
            temp_path.replace(result_dir / RESULT_FILE)
    
        return result


# 종료 시각까지의 잎 면적 CSV와 검출 이미지 저장
def generate_past_results(image_dir, result_dir, end_time):
    leaf_detector = LeafDetector()
    for img_path in sorted(image_dir.glob('*.png')):
        if img_path.stem > end_time:
            break
        leaf_detector.detect(img_path, result_dir / 'img' / img_path.name, result_dir=result_dir)


if __name__ == '__main__':
    BASE = Path(__file__).resolve().parents[1]
    img_dir = BASE / 'data' / 'images'
    END_TIME = '2024-02-27_2200'
    generate_past_results(img_dir, RESULT_DIR, END_TIME)
