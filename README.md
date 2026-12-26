# 반희설비 · 기계설비유지관리자 PWA

빌드 도구(Node.js) 없이 바로 실행하고 정적 호스팅(Netlify, GitHub Pages 등)에 그대로 올릴 수 있는 **표준 ES Modules 기반 오프라인 PWA**입니다.

## 주요 기능

- **오프라인 PWA (`manifest.webmanifest` + `sw.js`)**: 지하 기계실 등 통신이 끊긴 곳에서도 앱 실행, 장비 조회, 점검·수리 이력 입력, 명판 사진 저장이 정상 동작합니다.
- **IndexedDB 대용량 저장소 (`js/storage.js`)**: `localStorage` 5MB 제한 없이 명판 사진을 포함한 설비 DB를 기기에 저장하며, 기존 프로토타입 데이터가 있으면 자동 마이그레이션합니다.
- **Google Drive DB 2중 동기화 (`js/drive-sync.js`)**:
  1. **PC Google Drive 폴더 직접 연결**: `facility_db.json` 파일 핸들을 IndexedDB에 기억해 다음 접속 시 **원클릭 재연결** 및 자동 저장을 지원합니다.
  2. **Google Drive API v3 실시간 동기화**: OAuth 2.0(`drive.file` 최소 권한)으로 모바일·PC 어디서나 Push/Pull 및 자동 동기화합니다.
- **Gemini AI 명판 자동 인식 (`js/gemini-ocr.js`)**: `v1` Interactions API(`gemini-helium` 기본) + JSON Schema로 명판 사진에서 제조사·모델명·정격용량·전원·제조년월·추천 소모품을 자동 추출합니다. (API 키는 기기에만 보관, Drive DB에 미포함)
- **오프라인 QR 라벨 & 현장 QR 스캔 (`js/qr.js`)**: 장비별 QR 라벨 생성/SVG 다운로드, A4 전체 QR 스티커 시트 인쇄, 카메라 QR 스캔으로 해당 장비 상세 화면 즉시 이동.
- **법정 서식 A4 인쇄/PDF (`js/reports.js`)**: 설비 대상 현황표, 연도·상/하반기 필터링 및 설비 분류별 법정 점검항목이 자동 매칭되는 유지관리 점검표.

## PC에서 바로 실행하기

1. `facility-pwa/start-app.bat`을 더블클릭합니다.
   *(기존 프로토타입의 로컬 서버 창이 켜져 있다면 먼저 닫고 실행하세요.)*
2. 브라우저에서 `http://localhost:8765/`가 열립니다.
3. Chrome/Edge 주소창 우측 설치 아이콘 또는 사이드바의 **[앱으로 설치 (PWA)]** 버튼으로 PC 앱처럼 설치할 수 있습니다.

## 모바일에서 실제 PWA로 쓰기 (무료 HTTPS 배포)

스마트폰 홈 화면 설치, 카메라 QR 스캔, 모바일 Google Drive 로그인을 사용하려면 HTTPS 주소가 필요합니다.

- **Netlify Drop (가장 빠름)**: `facility-pwa` 폴더 통째로 Netlify에 드래그 앤 드롭하면 즉시 `https://...netlify.app` 주소가 생성됩니다.
- **GitHub Pages**: `facility-pwa` 폴더 내용을 저장소에 올리고 Pages를 활성화합니다.
- 배포된 HTTPS 주소를 스마트폰(Chrome / Safari)에서 열고 **"홈 화면에 추가"**를 누르면 앱 아이콘으로 설치됩니다.
- Google Drive API를 모바일에서도 쓰려면 Google Cloud Console의 OAuth 클라이언트 ID → **승인된 JavaScript 원본**에 배포된 `https://...` 주소를 추가해 주세요.
