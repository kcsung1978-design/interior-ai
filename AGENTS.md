# AGENTS.md — 성현건설 · 박목수의 열린견적서 AI 작업 및 자가 복구 지침

## 1. 프로젝트 개요
- 서비스명: 성현건설 · 박목수의 열린견적서 AI
- 라이브 URL: https://interior-ai-peach.vercel.app
- GitHub 저장소: https://github.com/kcsung1978-design/interior-ai
- 주요 파일:
  - `public/index.html`: 프론트엔드 UI, 15개 공정 실시간 견적 엔진, 자연어 대화형 상담, 평면도·물량, 예상 이미지, 성현건설 시공 실적 포트폴리오, 관리자 승인형 학습 큐
  - `api/chat.js`: Gemini 상담 API 프록시
  - `api/admin-agent.js`: 관리자 설정 및 단가 패치 API (Supabase 연동)
  - `api/db.js`: Supabase `qa_knowledge` 및 `admin_config` 조회
  - `api/preview-image.js`, `api/analyze-floorplan.js`: AI 실사 이미지 생성 및 평면도 분석

## 2. 코드 수정 시 필수 원칙
1. **기존 견적 엔진 무결성 유지**: `computeComparison()`, `setRoomsCount()`, `setBathsCount()`, `applyBudgetTarget()`, `renderQuote()`의 단가·수량 계산 로직이 깨지지 않도록 항상 검증한다.
2. **고객 영업 정보 준수**:
   - 브랜드: 성현건설 (`SEONGHYEON`) · 박목수의 열린견적서
   - 직통 전화: `010-4090-3204` (`tel:01040903204`)
   - 네이버 블로그 링크는 노출하지 않는다.
3. **대화형 상담 UX 원칙**:
   - 딱딱한 단계 번호나 설문지 느낌을 피하고, 이전 답변을 받아 자연스럽게 다음 공간/공정으로 이어가는 대화체("그럼 여기는 어떻게 공사하시고 싶은가요?")를 유지한다.
   - 고객이 한 문장에 평형·예산·제외 공정을 함께 말하면 중복 질문을 건너뛰고 바로 반영한다.
4. **승인형 학습(Human-in-the-Loop)**:
   - 외부 공개 단가·트렌드·상담 로그 기반 개선안은 자동 덮어쓰기하지 않고, 관리자 에이전트 제안함에서 대표님 승인 후 DB/로컬 설정에 반영한다.

## 3. 배포 전·후 자가 검증 체크리스트
1. `node --check`로 `public/index.html` 내 `<script>` 문법 오류 0건 확인.
2. Node VM 환경에서 `resetAll()`, `renderQuote()`, `switchRightTab('portfolio')`, `openPortfolioDetail()`, `openSurveyModal()` 런타임 오류 0건 확인.
3. GitHub 반영 후 `https://interior-ai-peach.vercel.app` 접속하여 초기 `0원` 견적, 샘플 평형 버튼(`24평·32평·42평·50평`), 시공 실적 탭, 무료 실측 모달 정상 동작 확인.
