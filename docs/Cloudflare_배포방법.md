# NQ Signal Cloudflare 배포 방법

화면(index.html)에는 Gemini 키가 없습니다. 키는 Cloudflare에만 저장하고, 버튼을 누르면 `functions/api/ask.js`가 대신 Gemini를 부릅니다.

## 1. GitHub에 올리기
변경된 파일(index.html, functions/, .gitignore, docs/)을 커밋하고 push 합니다.

## 2. Cloudflare Pages 프로젝트 만들기
1. Cloudflare 대시보드 → **Workers & Pages** → **Create** → **Pages** → **Connect to Git**
2. GitHub 저장소 `MaxpiaICT/NQ-Futures-AI` 선택 (처음이면 GitHub 연결 허용)
3. 빌드 설정
   - Framework preset: **None**
   - Build command: 비워둠
   - Build output directory: `/`
4. **Save and Deploy**

## 3. Gemini 키 넣기
1. 만든 Pages 프로젝트 → **Settings** → **Variables and Secrets** → **Add**
2. Type: **Secret**, Name: `GEMINI_API_KEY`, Value: Google AI Studio에서 발급한 키
3. 저장 후 **Deployments** 탭에서 최신 배포를 **Retry deployment** (키는 다시 배포해야 적용)

(선택) 모델을 바꾸고 싶으면 `GEMINI_MODELS` 변수에 `gemini-2.5-flash` 처럼 쉼표로 적습니다.

## 4. 확인
`https://<프로젝트이름>.pages.dev` 를 열고 **지금 다시 묻기**를 누릅니다.

## 알아둘 점
- 1분 안에 여러 번 눌러도 Gemini는 한 번만 불러서 비용을 아낍니다.
- 가격은 구글 검색 결과 기반이라 실시간 호가와 차이가 있을 수 있습니다.
- 체결강도는 검색으로 못 찾으면 "데이터 없음"으로 나옵니다. 정확한 값은 시세 API 연결이 필요합니다.
- 이후 GitHub에 push 할 때마다 자동으로 다시 배포됩니다.
