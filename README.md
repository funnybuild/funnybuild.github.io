# FunnyBuild Flight Simulation Hub

가상 경관과 민간 항공기 시각 에셋을 위한 한국어 중심 오픈소스·비상업 지향 커뮤니티 포털입니다. 광고와 외부 추적 스크립트를 사용하지 않습니다.

> **예시/가상 데이터만 제공됩니다.** 다운로드 가능한 실제 에셋, 운용 자료, 로컬 게임 소스와 인증키는 포함하지 않습니다.

## 개발 도구

- 맵·항공기 카탈로그와 유형별 메타데이터 배지
- 도시 상세도 JSON 생성기
- 파트별 AI 프롬프트와 [스타터 킷](starter-kit/README.md)
- 표준 JSON Schema 및 로컬·CI 공통 검증

프로젝트 루트에서 Node.js 22 이상 권장:

```sh
node scripts/validate_repo.mjs
python -m http.server 8000
```

브라우저에서 http://localhost:8000/ 을 열어 확인합니다. 별도 npm 설치는 없습니다.

## 파일

- `index.html`, `packs.json`: 정적 포털과 카탈로그
- `starter-kit/`: 가이드, 생성기 샘플, 맵/항공기 템플릿
- `schemas/*.schema.json`: JSON Schema 정의
- `schemas/*.example.json`: 기존 MVP 호환 예시 (스키마 v1; 신규 등록은 v2 템플릿)
- `scripts/validate_repo.mjs`: 공통 검증
- `.github/workflows/validate.yml`: PR/푸시 검증
- `.github/workflows/deploy.yml`: 검증 후 GitHub Pages 배포
- `.github/pull_request_template.md`: 기여 체크리스트

## 데이터 및 배포 정책

L0/L1 코어, 게임 원본, 대용량 바이너리를 변경하거나 커밋하지 않습니다. 미배포 팩(`wip`)은 placeholder 체크섬/미러가 있으며 다운로드할 수 없습니다. 배포 완료(`ready`) 팩은 실제 체크섬·미러와 개별 매니페스트의 ID/버전/유형이 일치해야 합니다. 개별 파일의 재배포 권한과 SHA-256 실측은 기여자가 별도 증명합니다.

기준선 식별자와 로컬 참조는 [스타터 킷 가이드](starter-kit/README.md)에 기록되어 있으며 게임의 성능·정합을 포털에서 검증하지 않습니다.

Settings → Pages → Source를 GitHub Actions로 설정하고 main 브랜치에 변경을 반영하거나 deploy workflow를 수동 실행합니다. validate workflow와 deploy workflow의 검증 단계는 동일 스크립트를 사용합니다. PR 병합 차단을 원하면 저장소 보호 규칙에서 Validate 작업을 필수 상태 검사로 별도 지정합니다.

## 라이선스

포털 코드와 자체 예시 메타데이터에 MIT를 적용합니다. 프로젝트 목표는 비상업 지향이나 MIT 자체가 상업적 이용을 금지하지 않습니다. 에셋은 각각의 라이선스 및 재배포 권한에 따릅니다. `NOASSERTION`은 확정되지 않은 라이선스이며 배포 승인으로 해석하지 않습니다.
