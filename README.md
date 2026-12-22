# Class Planner

## GA4 배포 전 확인

공개 배포 승인 후 `https://serhankeem.github.io/Class_Planner/`에서 동의한 방문에만 측정 ID `G-7D5H1G0X6P`를 사용합니다. 로컬 개발 및 미리보기에서는 분석을 전송하지 않습니다.

1. 관리 → 데이터 스트림 → 해당 웹 스트림에서 측정 ID를 확인하고 **향상된 측정**을 끕니다. SPA 페이지뷰와 파일 내보내기는 앱에서 직접 전송합니다. 중복 Google Tag, GTM 컨테이너, 자동 이벤트 규칙도 적용하지 마세요.
2. 관리 → 데이터 수집에서 **Google Signals**, 광고 개인화 및 **사용자 제공 데이터 수집**을 끄고, Google Ads나 교차 도메인 측정을 연결하지 마세요. 이벤트 수준 보관 기간은 필요한 최소 기간으로 설정합니다.
3. 관리 → 맞춤 정의에서 이벤트 범위 측정기준 `workspace_type`, `workspace_variant`, `planner_screen`을 만들면 작업 공간과 화면을 구분할 수 있습니다.
4. 승인된 배포 후 동의한 QA 방문을 만들어 실시간 보고서에서 페이지뷰, 이벤트 및 작업 공간 구분값을 확인합니다. 동의 거부 및 철회 시에는 브라우저 Network 탭에서 분석 요청이 없는지도 확인합니다.

## 보고서와 유입 링크

- 사용자 수는 보고서에서 1일·7일·30일 범위로 조회하고, 유입은 획득 보고서의 **세션 소스/매체 및 캠페인**으로 비교합니다.
- 최초 설정은 유입경로 탐색에서 `onboarding_start → inventory_create → class_create → session_create → onboarding_complete`를 `workspace_type=personal`로 필터링합니다. 예시 체험은 `onboarding_start → demo_open → onboarding_complete`로 따로 봅니다. 직접 시작의 완료는 재료 또는 도구가 연결된 클래스의 1명 이상 수업을 저장했을 때 집계합니다.
- 클래스 등록, 준비 계획 및 CSV 이용률은 `class_create`, `prep_plan_view`, `csv_export`의 고유 사용자 수를 같은 기간의 사용자 수와 비교합니다. 실제 작업 공간 기능은 `workspace_type=personal`로 필터링합니다. 재방문은 유지 보고서, 재사용은 별도 세션에서 핵심 이벤트가 다시 발생한 사용자를 탐색하여 확인합니다. 동의하지 않은 방문과 동의 이전 행동은 분모·분자 모두에서 제외됩니다.

아래 링크의 캠페인은 사전 정의한 값만 인식합니다.

- [네이버 카페](https://serhankeem.github.io/Class_Planner/?utm_source=naver_cafe&utm_medium=community&utm_campaign=class_planner)
- [카카오 오픈채팅](https://serhankeem.github.io/Class_Planner/?utm_source=kakao_openchat&utm_medium=community&utm_campaign=class_planner)
- [인스타그램](https://serhankeem.github.io/Class_Planner/?utm_source=instagram&utm_medium=community&utm_campaign=class_planner)
