# FunnyBuild 스타터 킷

예시/가상 데이터만 포함하는 비상업 지향 오픈소스 개발 환경입니다. 실제 지도, 항공기 파일, 운용 데이터, 인증키 또는 원본 게임 프로젝트는 제공되지 않습니다.

## 시작

1. 저장소를 복제하고 프로젝트 루트에서 `node scripts/validate_repo.mjs` 실행 (Node.js 22 이상 권장, npm 설치 불필요).
2. 파트별 템플릿을 별도 로컬 개발 폴더에 복사합니다. 기존 템플릿은 그대로 유지합니다.
3. 포털의 도시 설정 생성기를 쓰거나 `city_detail_config.sample.json`을 수정합니다. 예시 도시명은 실제 프로젝트의 설정 키와 무관합니다. 실제 프로그램에 무조건 덮어쓰지 마세요.
4. 공개 팩은 별도 배포 파일의 소유권과 재배포 권한을 먼저 검토하고, 릴리스의 SHA-256을 확인한 뒤 메타데이터와 고유 매니페스트만 PR로 제출합니다.

## 파트별 가이드

| 파트 | 시작 파일 | 원칙 |
| --- | --- | --- |
| 맵 델타 | [map manifest](map_pack_template/manifest.json) | 가상 지역과 외관 요소만; L0/L1 코어 변경 금지 |
| 항공기 팩 | [aircraft manifest](aircraft_pack_template/manifest.json) | 민간·정적 시각 에셋만; `role` 및 `hasCockpit`은 카탈로그 메타데이터 |
| 도장 분리 | 항공기 매니페스트 | 독립 도장 및 출처/라이선스; 중립·가상 기본 썸네일 |
| 설정 | [city detail config](city_detail_config.sample.json) | preset: low/balanced/high, detail: off/low/medium/high, includeLandmarks: boolean |
| PR 검증 | [validate_repo.mjs](../scripts/validate_repo.mjs) | 스키마·미러·해시 형식·바이너리 금지 확인 |

시각 요소의 일반 명칭은 `Sim_` 접두사(예: `Sim_Camera`, `Sim_Visual`)를 사용할 수 있습니다. 게임 실행 기능이나 동작 제어 규격이 아닙니다.

## 기준선 (로컬 사용자 제공 참고값, 포털 미검증)

- 기본 식별자: `Base_Korea_Low` / `L_Gimpo_Test_Local`.
- 변경 전후에 원래 로컬 프로젝트의 시각 정합과 `LogSimBridge` 상태를 사용자가 별도로 확인해야 합니다. 이 저장소는 실기·운용·기체 제어 데이터를 제공하지 않습니다.
- 참고 프레임 시간: 4.67~4.76ms (1280×720). 이 수치는 포털에서 측정하거나 보증한 것이 아닙니다.
- L0/L1 코어와 실제 로컬 프로젝트는 수정하지 않습니다.

## 공개 규칙

`wip`는 미배포 단계로 `REPLACE_WITH_CHECKSUM`과 `https://example.invalid/...`를 표시할 수 있습니다. placeholder는 다운로드가 아닙니다. `ready`는 64자리 실제 SHA-256, 양수 용량, 유효한 HTTPS 미러·릴리스 링크, 고유 매니페스트 및 재배포 권한 증거가 있어야 합니다.

릴리스 파일의 바이트 해시는 다운로드하여 직접 검증합니다. 저장소 검증은 선언된 값의 형식과 일치 여부만 확인하며 외부 바이너리를 다운로드하지 않습니다.

포털 코드·자체 예시 메타데이터는 MIT. 개별 에셋 라이선스는 별도입니다. 광고 코드·비밀정보·대용량 바이너리 커밋을 금지합니다.
