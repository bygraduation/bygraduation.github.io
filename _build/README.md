# AI 수준 트래커 웹사이트

Claude 아티팩트로 만든 트래커를 검색엔진이 읽을 수 있는 정적 사이트로 만든 것이에요.

## 파일

- `_build/src/index.html`: 트래커 화면 원본(아티팩트와 같은 파일)
- `app.js`, `data.js`: 트래커 프로그램과 숫자·소식 자료(아티팩트와 같은 파일)
- `_build/build.py`: 나머지 페이지를 전부 만드는 프로그램
- `_build/config.json`: 사이트 주소, 애드센스 번호, 검색엔진 인증 코드

## 새 소식을 올릴 때

1. `data.js`의 `updates` 맨 앞에 소식을 넣는다.
2. `python3 -I _build/build.py`
3. 바뀐 파일을 모두 커밋하고 올린다.

## 설정

- `site_url`: 사이트 주소. 예: `https://아이디.github.io`
- `adsense_client`: 애드센스 승인 뒤 받은 번호(`ca-pub-...`). 넣고 빌드하면 광고 코드, `ads.txt`, 개인정보 처리방침의 광고 문단이 같이 바뀐다.
- `google_site_verification`, `naver_site_verification`: Search Console, 네이버 서치어드바이저에서 받은 HTML 태그의 content 값
