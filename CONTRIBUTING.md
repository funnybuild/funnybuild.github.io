# 첫 기여
1. 포크를 전체 이력으로 복제하고 main에서 feat/map-bridge, fix/shader-cloud 또는 docs/audio 같은 브랜치를 만든다.
2. Node 22 이상에서 합성 예제로 재현한다. 실제 게임이 없어도 테스트와 문서 PR이 가능하다.
3. 변경 경로만 git add 한 뒤 node scripts/sanitize_public_check.mjs 를 실행한다. 커밋 뒤 푸시 전에도 반복한다. CI는 이미 전송된 자료를 회수할 수 없다.
4. node --test tests/*.test.mjs 및 node scripts/validate_repo.mjs 결과를 기록한다. 실제 비행 기록은 로컬에서만 아래처럼 검사한다.

    node scripts/verify_sortie_log.mjs --log LOCAL_FILE --max-drift-ms 0.35

5. 포크에서 main으로 PR을 열고 [행동 규칙](CODE_OF_CONDUCT.md)을 지킨다. 담당자는 파일 출처와 변경 이력을 검토한 뒤 병합한다.

## 처음 맡기 좋은 일
- `starter-kit/public/world.mjs`: 가상 공항 overlay의 경계값 테스트 추가
- `starter-kit/public/controls.mjs`: 단추를 누르고 있는 동안 표적이 사라질 때의 테스트, 색을 구분하기 어려운 사람도 알아볼 거부 표시 제안
- `scripts/check_seoul_gis.mjs`: 활주로 접근면 검사를 합성 좌표로 추가
- `docs/`: 영어 번역, 용어 설명

이슈를 열어 맡는다고 적은 뒤 시작하면 겹치지 않습니다. 게임이나 지도 자료가 없어도 모두 할 수 있습니다.

## 기여 서약
직접 만든 자료 또는 재배포 권한을 증명할 수 있는 자료만 제안하며 비공개 지도, 파생물, 화면, 개인 정보, 인증키, 상용 원본을 커밋·이슈·릴리스 어디에도 넣지 않습니다. 코드 기여는 저장소 MIT 조건에 동의합니다.

- 맵·재질은 [에셋 절차](docs/assets-pipeline.md)에 따라 출처, LOD, 슬롯, 경계 비용을 기록한다.
- 오디오는 직접 합성한 이벤트 정의와 우선순위, 중단·중복 재생 정책을 명시한다. 녹음 파일을 올리지 않는다.
- 진동은 좌우 모터 강도를 0~1로 제한하고 끄기, 이륙 시 정지, 실제 패드 확인 여부를 기록한다.
- 검사 실패 시 새 커밋에서 삭제만 해서는 해결되지 않는다. 전송을 중단하고 깨끗한 main에서 허용 파일만 다시 적용한다.
