# 지하수 정보 한눈에

[운영 서비스](https://gwcenter.vercel.app/) · Vercel `gwcenter/gwcenter`

이 사이트의 운영 소스는 `gwcenter-production` 브랜치에서 관리합니다. 한글 문서 작업용 `pilot/hwp-workflow`는 별도로 유지합니다. 배포할 때는 이 브랜치의 루트 전체를 사용하고 과거 배포 파일 목록을 재사용하지 않습니다. 인증 정보와 데이터베이스 연결 문자열은 Vercel 환경 변수에서 관리합니다.

## 변경 전후 확인

Python 3.12와 Node.js 24 환경에서 의존성을 설치하고 저장소 루트에서 실행합니다.

```sh
python -m pip install -r requirements.txt
npm ci
python -m unittest discover -s tests
node --test tests/*.cjs
```

배포 후에는 운영 주소의 관정 상세 링크와 반경, 비로그인 시료번호 중복 복원, 기상자료의 강수량 누락 표시, 토지이용의 도형과 출처, 사용 안내를 확인합니다. 테스트에는 개인 계정이나 실제 조사노트를 사용하지 않습니다.

토지이용은 OpenStreetMap 자료를 Overpass로 조회합니다. 장애 시 [OpenFreeMap](https://openfreemap.org/)과 [OpenMapTiles](https://openmaptiles.org/)의 일반화된 지도 자료를 사용합니다. [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright)
