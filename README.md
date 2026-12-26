# 테니스 스윙 분석 (폰 브라우저 앱)

폰에서 연습·경기 영상을 골라 그 자리에서 분석하고 리포트를 보여 줍니다. 영상은 폰 밖으로 나가지 않습니다.

- 여는 주소: 이 저장소의 GitHub Pages 주소 (HTTPS 필요)
- 처음 열 때 자세 인식 모델과 계산 프로그램(약 16MB)을 내려받습니다.
- 랠리 영상 여러 개 → 종합 리포트, 경기 전체 영상 → 타구음으로 랠리를 찾아 나눠 분석.
- 개인 시험용입니다. 측정 기준은 검증 중입니다.
- 자세 인식: MediaPipe Pose Landmarker 모델과 LiteRT.js 2.6.0 (Google, Apache License 2.0, litert_LICENSE.txt). litert.js는 불러오는 부분을, pose_detector_dense.tflite.gz는 가중치의 저장 방식(희소 → 일반)을 바꾼 것입니다.
