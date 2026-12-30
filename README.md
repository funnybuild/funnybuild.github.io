# FunnyBuild Flight Simulation Hub

가상 경관과 민간 항공기 팩을 위한 한국어 중심의 오픈소스·비상업 지향 커뮤니티 포털 MVP입니다.

> **현재 예시 데이터만 제공됩니다.** 다운로드 가능한 맵, 항공기, 바이너리 및 실제 운용 자료는 포함하지 않습니다.

## 기능

- 지도 및 항공기 예시 항목의 유형 필터와 텍스트 검색
- JSON 매니페스트 예시 및 출처·라이선스·호환성 필드
- 반응형 정적 UI, 외부 분석·추적 스크립트 없음
- GitHub Actions 기반 Pages 배포

## 파일

- `index.html`: 포털 UI
- `packs.json`: 버전이 있는 예시 카탈로그
- `schemas/map_manifest.example.json`: 지도 매니페스트 인스턴스 예시
- `schemas/aircraft_manifest.example.json`: 민간 항공기 매니페스트 인스턴스 예시
- `.github/workflows/deploy.yml`: 공식 GitHub Pages Actions로 배포
- `LICENSE`: 포털 소스 및 예시 메타데이터 MIT 라이선스

매니페스트 파일들은 완전한 JSON Schema 정의가 아니라 작성용 예시입니다.

## 개발·배포

로컬 미리보기: 프로젝트 루트에서 `python -m http.server 8000` 실행 후 `http://localhost:8000/` 접속. 브라우저가 JSON을 불러올 수 있도록 로컬 HTTP 서버에서 확인합니다.

저장소의 기본 브랜치를 `main`으로 두고 Settings → Pages → Source를 GitHub Actions로 설정합니다. `main`에 push하거나 Actions → Deploy static portal to GitHub Pages에서 수동 실행하여 배포할 수 있습니다. Pages URL은 배포 단계의 환경 출력에서 확인합니다.

GitHub 공식 문서: https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages

## 기여·라이선스

카탈로그 추가 시 `packs.json`에 고유 ID, 제목, 유형, 버전, 설명, 상태, 매니페스트 참조, 파일 라이선스와 출처를 기록하고 Pull Request로 검토를 요청합니다. 파일이 실제로 배포되기 전까지 다운로드는 비워 둡니다. 실제 제3자 에셋은 별도의 라이선스와 배포 권한 검증이 필요합니다.

프로젝트 운영 목표는 비상업 커뮤니티이지만 소프트웨어의 MIT 라이선스는 상업적 이용을 금지하지 않습니다. 포털 코드와 이 저장소의 자체 예시 메타데이터에 MIT 라이선스를 적용합니다. 외부 에셋은 각자의 라이선스를 따르며, 이 MVP는 외부 에셋의 라이선스나 재배포 권한을 부여하지 않습니다. `NOASSERTION`은 라이선스를 확정하지 않았다는 뜻입니다.

포털에는 계정, 비밀키, 토큰 또는 비공개 프로젝트 자료를 커밋하지 않습니다.

