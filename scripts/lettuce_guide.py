class LettuceGuide:
    # 단계별 재배 목표와 기준 3일 성장률입니다.
    STAGES = (
        {
            'name': '초기', 'last_day': 10,
            'dli_target': 10, 'humidity_range': (55, 70), 'growth_rate_pct': 50,
        },
        {
            'name': '중기', 'last_day': 20,
            'dli_target': 14, 'humidity_range': (50, 70), 'growth_rate_pct': 35,
        },
        {
            'name': '말기', 'last_day': 30,
            'dli_target': 15, 'humidity_range': (50, 65), 'growth_rate_pct': 15,
        },
    )
    # 재배 일차별 잎 투영 면적의 기준 하한과 상한입니다.
    LEAF_AREA_RANGES_CM2 = (
        (1, 25, 60),
        (7, 65, 170),
        (14, 170, 330),
        (21, 260, 470),
        (30, 300, 500),
    )
    SOIL_RANGES = {'soil_ph': (5.5, 6.5), 'soil_moisture': (35, 55)}

    # 시작 날짜를 재배 1일차로 셉니다.
    @staticmethod
    def cultivation_day(start, timestamp):
        return (timestamp.date() - start.date()).days + 1

    @classmethod
    def stage_for(cls, day):
        if day < 1:
            return None
        for stage in cls.STAGES:
            if day <= stage['last_day']:
                return stage.copy()
        return None
